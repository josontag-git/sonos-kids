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
  people: [], // [{ id, name, emoji, items: ["favorite:<id>", "playlist:<id>"] }]
};

const itemKey = (it) => `${it.type}:${it.id}`;

// Eingaben aus dem Eltern-Bereich prüfen; Personen ohne Namen entfallen.
function cleanPeople(list) {
  const seen = new Set();
  const out = [];
  for (const p of list) {
    if (!p || typeof p !== "object") continue;
    const id = String(p.id || "").slice(0, 40);
    const name = String(p.name || "").trim().slice(0, 30);
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const items = (Array.isArray(p.items) ? p.items : [])
      .map(String).filter((k) => /^(favorite|playlist):./.test(k));
    out.push({
      id, name,
      emoji: String(p.emoji || "").trim().slice(0, 16),
      items: [...new Set(items)].slice(0, 200),
    });
    if (out.length >= 20) break;
  }
  return out;
}

// Einträge einer Person stehen nur in deren Bereich. Automatische
// Serien-Ordner gelten deshalb nur für die übrigen Einträge.
function buildLibrary(items, settings, learned) {
  const owners = (it) => settings.people.filter((p) => p.items.includes(itemKey(it))).map((p) => p.id);
  const all = items.map((it) => ({ ...it, people: owners(it) }));
  const shared = new Map(
    assignFolders(all.filter((it) => !it.people.length), settings.folders, learned).map((it) => [itemKey(it), it])
  );
  return {
    items: all.map((it) => shared.get(itemKey(it)) || { ...it, folder: null }),
    // Personen ohne sichtbare Musik bekommen keine (leere) Kachel
    people: settings.people
      .filter((p) => all.some((it) => it.people.includes(p.id)))
      .map((p) => ({ id: p.id, name: p.name, emoji: p.emoji || null })),
  };
}

// ---- Serien automatisch erkennen ------------------------------------------
// Reihenfolge: eigener Ordner der Eltern > gemeinsames Stichwort im Namen
// (z. B. "Conni") > Interpret (beim Abspielen gelernt oder aus der
// Sonos-Beschreibung) > gemeinsamer Namensanfang ("Bibi: …").

const STOPWORDS = new Set((
  "der die das den dem des ein eine einer eines und oder mit im in am an auf aus bei für fur von vom zum zur " +
  "ist sind wird the and of a an to for on with my your best beste besten " +
  "folge folgen teil teile episode episoden kapitel staffel band vol volume cd hörspiel hörspiele hoerspiel " +
  "hörbuch original orginal serie tv kinder kids lieder songs musik music mix playlist radio station sender " +
  "live hits neue neuen new edition special spezial weihnachten advent sommer winter"
).split(/\s+/));

// Generische Sonos-Beschreibungen, die keinen Interpreten enthalten.
const GENERIC_DESC = /^(album|alben|playlist|playliste|wiedergabeliste|interpret|artist|sender|station|radio|podcast|song|titel|track|hörbuch|audiobook|sammlung|collection|mix|stream|live radio|sonos radio|tunein.*|spotify.*|amazon.*|apple.*|deezer.*)$/i;

function normKey(s) {
  return String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

function artistFromDescription(desc) {
  let d = String(desc || "").trim();
  if (!d) return null;
  d = d.replace(/^(album|alben|playlist|playliste|hörbuch|audiobook|song|titel|single|ep)\s+(von|by)\s+/i, "");
  d = d.split(/\s[·•|]\s|,\s/)[0].trim();
  if (!d || GENERIC_DESC.test(d) || d.length > 40) return null;
  // "Aus Amazon Music", "From Spotify", "Über TuneIn" usw. nennen nur den Dienst
  if (/^(aus|from|von|via|über|on|in|bei)\s/i.test(d)) return null;
  if (/amazon|spotify|tunein|apple music|deezer|sonos|youtube|tidal|soundcloud|audible|napster|qobuz|radio/i.test(d)) return null;
  return d;
}

function namePrefix(name) {
  const m = String(name || "").split(/\s[-–—|:]\s|:\s/);
  if (m.length < 2) return null;
  const p = m[0].trim();
  // "Folge 12", "10" usw. sind keine Seriennamen
  if (/^(folge|teil|episode|kapitel)?\s*\d+$/i.test(p)) return null;
  return p;
}

function nameWords(name) {
  const cleaned = String(name || "")
    .replace(/^\s*(folge|teil|episode|kapitel)?\s*\d+\s*[:.\-–]?\s*/i, "")
    .replace(/\(.*?\)|\[.*?\]/g, " ");
  const out = [];
  for (const raw of cleaned.split(/[^\p{L}\p{N}?!']+/u)) {
    const w = raw.replace(/^'+|'+$/g, "");
    if (w.length < 4 || /^\d+$/.test(w)) continue;
    if (STOPWORDS.has(w.toLowerCase())) continue;
    if (w[0] !== w[0].toUpperCase()) continue; // nur Namen/Substantive
    if (!out.some((x) => x.toLowerCase() === w.toLowerCase())) out.push(w);
  }
  return out;
}

function assignFolders(items, manual = {}, learned = {}) {
  const count = (keys) => {
    const c = {};
    keys.forEach((k) => { if (k) c[normKey(k)] = (c[normKey(k)] || 0) + 1; });
    return c;
  };
  const artistOf = (it) => learned[it.id] || artistFromDescription(it.description);
  const artistCounts = count(items.map(artistOf));
  const wordCounts = {};
  items.forEach((it) => nameWords(it.name).forEach((w) => {
    const k = normKey(w);
    wordCounts[k] = (wordCounts[k] || 0) + 1;
  }));
  const prefixCounts = count(items.map((it) => namePrefix(it.name)));

  return items.map((it) => {
    const m = String(manual[it.id] || "").trim();
    if (m === "-") return { ...it, folder: null };
    if (m) return { ...it, folder: m };
    // 1. gemeinsames Stichwort im Titel (z. B. "Conni")
    let best = null;
    for (const w of nameWords(it.name)) {
      const c = wordCounts[normKey(w)];
      if (c >= 2 && (!best || c > best.c)) best = { w, c };
    }
    if (best) return { ...it, folder: best.w };
    // 2. gleicher Interpret (gelernt oder aus der Beschreibung), z. B. "Barbie"
    const artist = artistOf(it);
    if (artist && artistCounts[normKey(artist)] >= 2) return { ...it, folder: artist };
    const p = namePrefix(it.name);
    return { ...it, folder: p && prefixCounts[normKey(p)] >= 2 ? p : null };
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

  // Beim Abspielen gelernte Interpreten je Favorit (für automatische Serien-Ordner).
  async function getLearned() {
    const snap = await appDoc("learned").get();
    return snap.exists ? snap.data() : {};
  }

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

  // Merkt sich, welcher Interpret zu einem gerade gestarteten Favoriten gehört.
  async function learnArtist(groupId, track, container) {
    const artist = (track.artist && track.artist.name) || (track.album && track.album.artist && track.album.artist.name) || null;
    if (!artist || artist.length > 60) return;
    const snap = await appDoc("lastPlayed").get();
    const lp = snap.exists ? snap.data()[groupId] : null;
    if (!lp || now() - lp.at > 3 * 60 * 1000) return;
    const learned = await getLearned();
    if (learned[lp.favoriteId] === artist) return;
    await appDoc("learned").set({ [lp.favoriteId]: artist }, { merge: true });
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
        const learned = await getLearned();
        Object.assign(out, {
          households: households.map((h) => ({ id: h.id, name: h.name || h.id })),
          householdId: hh,
          players: (groups.players || []).map((p) => ({ id: p.id, name: p.name })),
          favorites: assignFolders((favs.items || []).map((f) => ({
            id: f.id, name: f.name, imageUrl: pickImage(f.imageUrl, f.images),
            description: f.description || null,
            service: f.service ? f.service.name : null,
            learnedArtist: learned[f.id] || null,
          })), {}, learned),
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
    if (Array.isArray(b.people)) update.people = cleanPeople(b.people);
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
          type: "favorite", id: f.id, name: f.name, description: f.description || null,
          imageUrl: pickImage(f.imageUrl, f.images),
        })),
      ...(lists.playlists || [])
        .filter((p) => !settings.hiddenPlaylistIds.includes(p.id))
        .map((p) => ({ type: "playlist", id: p.id, name: p.name, imageUrl: null })),
    ];
    const learned = await getLearned();
    res.json({ rooms, ...buildLibrary(items, settings, learned), maxVolume: settings.maxVolume });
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
    await learnArtist(group.id, track, container).catch((e) => console.warn("learnArtist", e.message));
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
    if (type !== "playlist") {
      await appDoc("lastPlayed").set({ [group.id]: { favoriteId: String(id), at: now() } }, { merge: true });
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

module.exports = { createApp, DEFAULT_SETTINGS, sha256, assignFolders, cleanPeople, buildLibrary, pickImage, nameWords, artistFromDescription };
