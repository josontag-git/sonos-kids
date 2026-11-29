const express = require("express");
const crypto = require("crypto");
const sonos = require("./sonos");

const DEFAULT_SETTINGS = {
  maxVolume: 40,
  allowedPlayerIds: [], // leer = alle Räume
  hiddenFavoriteIds: [],
  showPlaylists: false,
  hiddenPlaylistIds: [],
  roomEmojis: {}, // playerId -> Emoji
  folders: {}, // favoriteId -> Ordnername ("" = automatisch, "-" = kein Ordner)
};

// Ordner automatisch aus gemeinsamen Namensanfängen bilden,
// z. B. "Conni – Folge 1" und "Conni – Folge 2" → Ordner "Conni".
function namePrefix(name) {
  const m = String(name || "").split(/\s[-–—|:]\s|:\s/);
  return m.length > 1 ? m[0].trim() : null;
}

function assignFolders(items, manual = {}) {
  const counts = {};
  for (const it of items) {
    const p = namePrefix(it.name);
    if (p) counts[p.toLowerCase()] = (counts[p.toLowerCase()] || 0) + 1;
  }
  return items.map((it) => {
    const m = (manual[it.id] || "").trim();
    if (m === "-") return { ...it, folder: null };
    if (m) return { ...it, folder: m };
    const p = namePrefix(it.name);
    return { ...it, folder: p && counts[p.toLowerCase()] >= 2 ? p : null };
  });
}

// Bestes Bild aus den Sonos-Metadaten; http wird auf https gehoben,
// damit der Browser es auf der https-Seite anzeigt.
function pickImage(...candidates) {
  const urls = [];
  for (const c of candidates) {
    if (!c) continue;
    if (typeof c === "string") urls.push(c);
    else if (Array.isArray(c)) c.forEach((i) => i && i.url && urls.push(i.url));
  }
  const https = urls.find((u) => u.startsWith("https://"));
  if (https) return https;
  const http = urls.find((u) => u.startsWith("http://") && !/^http:\/\/(\d+\.){3}\d+/.test(u));
  return http ? http.replace(/^http:/, "https:") : null;
}

const SESSION_TTL_MS = 30 * 60 * 1000;
const STATE_TTL_MS = 10 * 60 * 1000;
const PIN_MAX_FAILS = 5;
const PIN_LOCK_MS = 10 * 60 * 1000;

const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const randomToken = () => crypto.randomBytes(32).toString("base64url");

function safeEqual(a, b) {
  const ha = Buffer.from(sha256(a), "hex");
  const hb = Buffer.from(sha256(b), "hex");
  return crypto.timingSafeEqual(ha, hb);
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

/**
 * Baut die Express-App.
 * deps: { db, getConfig: () => ({clientId, clientSecret, parentPin, appUrl}), fetchImpl, now }
 */
function createApp(deps) {
  const { db } = deps;
  const fetchImpl = deps.fetchImpl || fetch;
  const now = deps.now || (() => Date.now());
  const app = express();
  app.use(express.json());

  const appDoc = (id) => db.collection("app").doc(id);

  async function getSettings() {
    const snap = await appDoc("settings").get();
    return { ...DEFAULT_SETTINGS, ...(snap.exists ? snap.data() : {}) };
  }

  function redirectUri(req) {
    const { appUrl } = deps.getConfig();
    const base = appUrl || `https://${req.get("x-forwarded-host") || req.get("host")}`;
    return `${base.replace(/\/$/, "")}/api/sonos/callback`;
  }

  // ---- Sonos-Token-Verwaltung -------------------------------------------

  async function getAccessToken() {
    const snap = await appDoc("sonos").get();
    if (!snap.exists || !snap.data().refreshToken) {
      const e = new Error("Sonos ist noch nicht verbunden");
      e.status = 409;
      e.code = "NOT_CONNECTED";
      throw e;
    }
    const data = snap.data();
    if (data.accessToken && data.expiresAt - 60_000 > now()) return data.accessToken;
    const { clientId, clientSecret } = deps.getConfig();
    const t = await sonos.refreshTokens(fetchImpl, { clientId, clientSecret }, data.refreshToken);
    await appDoc("sonos").set(
      {
        accessToken: t.accessToken,
        refreshToken: t.refreshToken || data.refreshToken,
        expiresAt: t.expiresAt,
      },
      { merge: true }
    );
    return t.accessToken;
  }

  async function api(method, path, body) {
    const token = await getAccessToken();
    return sonos.control(fetchImpl, token, method, path, body);
  }

  async function getHouseholdId() {
    const snap = await appDoc("sonos").get();
    const stored = snap.exists ? snap.data().householdId : null;
    if (stored) return stored;
    const { households = [] } = await api("GET", "/households");
    if (!households.length) {
      const e = new Error("Kein Sonos-Haushalt gefunden");
      e.status = 404;
      throw e;
    }
    await appDoc("sonos").set({ householdId: households[0].id }, { merge: true });
    return households[0].id;
  }

  async function getGroups(hh) {
    return api("GET", `/households/${encodeURIComponent(hh)}/groups`);
  }

  // Findet die Gruppe, in der ein Raum (Player) gerade spielt.
  async function groupForPlayer(playerId) {
    const settings = await getSettings();
    if (settings.allowedPlayerIds.length && !settings.allowedPlayerIds.includes(playerId)) {
      const e = new Error("Dieser Raum ist nicht freigegeben");
      e.status = 403;
      throw e;
    }
    const hh = await getHouseholdId();
    const { groups = [] } = await getGroups(hh);
    const group = groups.find((g) => (g.playerIds || []).includes(playerId));
    if (!group) {
      const e = new Error("Raum nicht gefunden (ist der Lautsprecher an?)");
      e.status = 404;
      throw e;
    }
    return { group, hh, settings };
  }

  // ---- Auth-Middleware ---------------------------------------------------

  function bearer(req) {
    const h = req.get("authorization") || "";
    return h.startsWith("Bearer ") ? h.slice(7) : null;
  }

  async function isParentSession(token) {
    if (!token) return false;
    const snap = await db.collection("sessions").doc(sha256(token)).get();
    return snap.exists && snap.data().expiresAt > now();
  }

  async function isDevice(token) {
    if (!token) return false;
    const snap = await db.collection("devices").doc(sha256(token)).get();
    return snap.exists;
  }

  const requireParent = wrap(async (req, res, next) => {
    if (await isParentSession(bearer(req))) return next();
    res.status(401).json({ error: "Eltern-PIN erforderlich", code: "PARENT_REQUIRED" });
  });

  const requireDevice = wrap(async (req, res, next) => {
    const t = bearer(req);
    if ((await isDevice(t)) || (await isParentSession(t))) return next();
    res.status(401).json({ error: "Gerät nicht freigeschaltet", code: "DEVICE_REQUIRED" });
  });

  // ---- Eltern-Bereich ----------------------------------------------------

  app.post("/api/parent/login", wrap(async (req, res) => {
    const guardRef = appDoc("pinGuard");
    const guard = (await guardRef.get()).data() || { fails: 0, lockedUntil: 0 };
    if (guard.lockedUntil > now()) {
      const minutes = Math.ceil((guard.lockedUntil - now()) / 60000);
      return res.status(429).json({ error: `Zu viele Versuche. Bitte ${minutes} Min. warten.` });
    }
    const { parentPin } = deps.getConfig();
    const pin = String((req.body && req.body.pin) || "");
    if (!parentPin || !safeEqual(pin, parentPin)) {
      const fails = (guard.fails || 0) + 1;
      await guardRef.set({
        fails: fails >= PIN_MAX_FAILS ? 0 : fails,
        lockedUntil: fails >= PIN_MAX_FAILS ? now() + PIN_LOCK_MS : 0,
      });
      return res.status(401).json({ error: "Falsche PIN" });
    }
    await guardRef.set({ fails: 0, lockedUntil: 0 });
    const token = randomToken();
    await db.collection("sessions").doc(sha256(token)).set({ expiresAt: now() + SESSION_TTL_MS });
    res.json({ sessionToken: token, expiresInMs: SESSION_TTL_MS });
  }));

  app.get("/api/parent/status", requireParent, wrap(async (req, res) => {
    const settings = await getSettings();
    const sonosSnap = await appDoc("sonos").get();
    const connected = sonosSnap.exists && !!sonosSnap.data().refreshToken;
    const devicesSnap = await db.collection("devices").get();
    const devices = devicesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const out = { connected, settings, devices, redirectUri: redirectUri(req) };
    if (connected) {
      try {
        const { households = [] } = await api("GET", "/households");
        const hh = await getHouseholdId();
        const [groups, favs, lists] = await Promise.all([
          getGroups(hh),
          api("GET", `/households/${encodeURIComponent(hh)}/favorites`),
          api("GET", `/households/${encodeURIComponent(hh)}/playlists`),
        ]);
        Object.assign(out, {
          households: households.map((h) => ({ id: h.id, name: h.name || h.id })),
          householdId: hh,
          players: (groups.players || []).map((p) => ({ id: p.id, name: p.name })),
          favorites: assignFolders((favs.items || []).map((f) => ({
            id: f.id, name: f.name, imageUrl: pickImage(f.imageUrl, f.images),
            service: f.service ? f.service.name : null,
          })), {}),
          playlists: (lists.playlists || []).map((p) => ({ id: p.id, name: p.name })),
        });
      } catch (e) {
        out.sonosError = e.message;
      }
    }
    res.json(out);
  }));

  app.put("/api/parent/settings", requireParent, wrap(async (req, res) => {
    const b = req.body || {};
    const update = {};
    if (b.maxVolume !== undefined) update.maxVolume = clamp(Number(b.maxVolume) || 0, 0, 100);
    for (const k of ["allowedPlayerIds", "hiddenFavoriteIds", "hiddenPlaylistIds"]) {
      if (Array.isArray(b[k])) update[k] = b[k].map(String).slice(0, 500);
    }
    if (b.showPlaylists !== undefined) update.showPlaylists = !!b.showPlaylists;
    if (b.roomEmojis && typeof b.roomEmojis === "object") {
      update.roomEmojis = Object.fromEntries(
        Object.entries(b.roomEmojis).slice(0, 50).map(([k, v]) => [String(k), String(v).slice(0, 8)])
      );
    }
    if (b.folders && typeof b.folders === "object") {
      update.folders = Object.fromEntries(
        Object.entries(b.folders).slice(0, 500)
          .map(([k, v]) => [String(k), String(v).trim().slice(0, 40)])
          .filter(([, v]) => v)
      );
    }
    if (b.householdId) {
      await appDoc("sonos").set({ householdId: String(b.householdId) }, { merge: true });
    }
    // Komplett schreiben statt mergen, damit entfernte Ordner/Emojis wirklich verschwinden
    // (Firestore würde verschachtelte Maps sonst zusammenführen).
    const current = await getSettings();
    await appDoc("settings").set({ ...current, ...update });
    res.json({ settings: await getSettings() });
  }));

  app.post("/api/parent/sonos/connect", requireParent, wrap(async (req, res) => {
    const { clientId } = deps.getConfig();
    const state = randomToken();
    await db.collection("oauthStates").doc(state).set({ expiresAt: now() + STATE_TTL_MS });
    res.json({ url: sonos.buildAuthorizeUrl({ clientId, redirectUri: redirectUri(req), state }) });
  }));

  app.post("/api/parent/sonos/disconnect", requireParent, wrap(async (req, res) => {
    await appDoc("sonos").delete();
    res.json({ ok: true });
  }));

  // Sonos leitet nach dem Login hierher zurück (kein Bearer-Token möglich,
  // abgesichert über den einmaligen "state").
  app.get("/api/sonos/callback", wrap(async (req, res) => {
    const { code, state, error } = req.query;
    if (error) return res.redirect(`/#eltern?sonos=abgebrochen`);
    if (!code || !state) return res.status(400).send("Ungültiger Aufruf");
    const stateRef = db.collection("oauthStates").doc(String(state));
    const stateSnap = await stateRef.get();
    if (!stateSnap.exists || stateSnap.data().expiresAt < now()) {
      return res.status(400).send("Login abgelaufen. Bitte im Eltern-Bereich erneut verbinden.");
    }
    await stateRef.delete();
    const { clientId, clientSecret } = deps.getConfig();
    const t = await sonos.exchangeCode(fetchImpl, { clientId, clientSecret }, {
      code: String(code),
      redirectUri: redirectUri(req),
    });
    await appDoc("sonos").set({
      accessToken: t.accessToken,
      refreshToken: t.refreshToken,
      expiresAt: t.expiresAt,
      householdId: null,
      connectedAt: now(),
    });
    res.redirect(`/#eltern?sonos=verbunden`);
  }));

  app.post("/api/parent/devices", requireParent, wrap(async (req, res) => {
    const name = String((req.body && req.body.name) || "Kinder-Gerät").slice(0, 60);
    const token = randomToken();
    await db.collection("devices").doc(sha256(token)).set({ name, createdAt: now() });
    res.json({ deviceToken: token });
  }));

  app.delete("/api/parent/devices/:id", requireParent, wrap(async (req, res) => {
    await db.collection("devices").doc(req.params.id).delete();
    res.json({ ok: true });
  }));

  // ---- Kinder-Bereich ----------------------------------------------------

  app.get("/api/kid/library", requireDevice, wrap(async (req, res) => {
    const settings = await getSettings();
    const hh = await getHouseholdId();
    const [groups, favs, lists] = await Promise.all([
      getGroups(hh),
      api("GET", `/households/${encodeURIComponent(hh)}/favorites`),
      settings.showPlaylists
        ? api("GET", `/households/${encodeURIComponent(hh)}/playlists`)
        : Promise.resolve({ playlists: [] }),
    ]);
    const rooms = (groups.players || [])
      .filter((p) => !settings.allowedPlayerIds.length || settings.allowedPlayerIds.includes(p.id))
      .map((p) => ({ id: p.id, name: p.name, emoji: settings.roomEmojis[p.id] || null }));
    const items = [
      ...(favs.items || [])
        .filter((f) => !settings.hiddenFavoriteIds.includes(f.id))
        .map((f) => ({
          type: "favorite", id: f.id, name: f.name,
          imageUrl: pickImage(f.imageUrl, f.images),
        })),
      ...(lists.playlists || [])
        .filter((p) => !settings.hiddenPlaylistIds.includes(p.id))
        .map((p) => ({ type: "playlist", id: p.id, name: p.name, imageUrl: null })),
    ];
    res.json({ rooms, items: assignFolders(items, settings.folders), maxVolume: settings.maxVolume });
  }));

  app.get("/api/kid/state", requireDevice, wrap(async (req, res) => {
    const { group, settings } = await groupForPlayer(String(req.query.room || ""));
    const g = encodeURIComponent(group.id);
    const [playback, meta, vol] = await Promise.all([
      api("GET", `/groups/${g}/playback`),
      api("GET", `/groups/${g}/playbackMetadata`).catch(() => ({})),
      api("GET", `/groups/${g}/groupVolume`),
    ]);
    let volume = vol.volume;
    // Wurde am Lautsprecher lauter gedreht als erlaubt? Dann wieder runter.
    if (typeof volume === "number" && volume > settings.maxVolume) {
      await api("POST", `/groups/${g}/groupVolume`, { volume: settings.maxVolume });
      volume = settings.maxVolume;
    }
    const track = (meta.currentItem && meta.currentItem.track) || {};
    const container = meta.container || {};
    res.json({
      playing: playback.playbackState === "PLAYBACK_STATE_PLAYING" ||
        playback.playbackState === "PLAYBACK_STATE_BUFFERING",
      title: track.name || container.name || null,
      artist: (track.artist && track.artist.name) || null,
      album: (track.album && track.album.name) || container.name || null,
      imageUrl: pickImage(
        track.imageUrl, track.images, track.album && track.album.imageUrl,
        container.imageUrl, container.images
      ),
      canSkip: !!(playback.availablePlaybackActions && playback.availablePlaybackActions.canSkip),
      volume,
      maxVolume: settings.maxVolume,
    });
  }));

  app.post("/api/kid/play", requireDevice, wrap(async (req, res) => {
    const { room, type, id } = req.body || {};
    const { group, settings } = await groupForPlayer(String(room || ""));
    const g = encodeURIComponent(group.id);
    if (type === "playlist") {
      if (!settings.showPlaylists || settings.hiddenPlaylistIds.includes(id)) {
        return res.status(403).json({ error: "Nicht freigegeben" });
      }
      await api("POST", `/groups/${g}/playlists`, {
        playlistId: String(id), playOnCompletion: true, action: "REPLACE",
      });
    } else {
      if (settings.hiddenFavoriteIds.includes(id)) {
        return res.status(403).json({ error: "Nicht freigegeben" });
      }
      await api("POST", `/groups/${g}/favorites`, {
        favoriteId: String(id), playOnCompletion: true, action: "REPLACE",
      });
    }
    // Sicherheitshalber Lautstärke ans Limit anpassen.
    const vol = await api("GET", `/groups/${g}/groupVolume`);
    if (vol.volume > settings.maxVolume) {
      await api("POST", `/groups/${g}/groupVolume`, { volume: settings.maxVolume });
    }
    res.json({ ok: true });
  }));

  const ACTIONS = {
    play: "play",
    pause: "pause",
    toggle: "togglePlayPause",
    next: "skipToNextTrack",
    prev: "skipToPreviousTrack",
  };

  app.post("/api/kid/control", requireDevice, wrap(async (req, res) => {
    const { room, action } = req.body || {};
    const sonosAction = ACTIONS[action];
    if (!sonosAction) return res.status(400).json({ error: "Unbekannte Aktion" });
    const { group } = await groupForPlayer(String(room || ""));
    await api("POST", `/groups/${encodeURIComponent(group.id)}/playback/${sonosAction}`);
    res.json({ ok: true });
  }));

  app.post("/api/kid/volume", requireDevice, wrap(async (req, res) => {
    const { room, volume } = req.body || {};
    const { group, settings } = await groupForPlayer(String(room || ""));
    const v = clamp(Math.round(Number(volume) || 0), 0, settings.maxVolume);
    await api("POST", `/groups/${encodeURIComponent(group.id)}/groupVolume`, { volume: v });
    res.json({ volume: v, maxVolume: settings.maxVolume });
  }));

  app.use("/api", (req, res) => res.status(404).json({ error: "Nicht gefunden" }));

  // Fehlerbehandlung
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status && err.status < 600 ? err.status : 500;
    if (status >= 500) console.error(err, err.body || "");
    const body = { error: err.message || "Fehler" };
    if (err.code) body.code = err.code;
    if (err instanceof sonos.SonosError && err.status === 401) {
      body.error = "Sonos-Verbindung abgelaufen. Bitte im Eltern-Bereich neu verbinden.";
      body.code = "NOT_CONNECTED";
    }
    res.status(status).json(body);
  });

  return app;
}

function wrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

module.exports = { createApp, DEFAULT_SETTINGS, sha256, assignFolders, pickImage };
