// Tests mit Fake-Firestore und Fake-Sonos-API (kein Netzwerk nötig).
const { test } = require("node:test");
const assert = require("node:assert");
const { createApp } = require("../app");

function fakeDb() {
  const store = new Map(); // "coll/id" -> data
  const doc = (coll, id) => ({
    id,
    async get() {
      const d = store.get(`${coll}/${id}`);
      return { exists: d !== undefined, id, data: () => (d ? { ...d } : undefined) };
    },
    async set(data, opts) {
      const key = `${coll}/${id}`;
      store.set(key, opts && opts.merge ? { ...(store.get(key) || {}), ...data } : { ...data });
    },
    async delete() { store.delete(`${coll}/${id}`); },
  });
  return {
    store,
    collection: (coll) => ({
      doc: (id) => doc(coll, id),
      async get() {
        const docs = [...store.entries()]
          .filter(([k]) => k.startsWith(`${coll}/`))
          .map(([k, v]) => ({ id: k.slice(coll.length + 1), data: () => ({ ...v }) }));
        return { docs };
      },
    }),
  };
}

function fakeSonos() {
  const calls = [];
  let volume = 80;
  const fetchImpl = async (url, opts = {}) => {
    const method = opts.method || "GET";
    const path = url.replace("https://api.ws.sonos.com/control/api/v1", "");
    calls.push({ method, path, body: opts.body });
    const json = (o, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(o) });
    if (url.endsWith("/oauth/access")) {
      return json({ access_token: "AT", refresh_token: "RT", expires_in: 86400 });
    }
    if (path === "/households") return json({ households: [{ id: "HH1" }] });
    if (path === "/households/HH1/groups") {
      return json({
        groups: [{ id: "G1", playerIds: ["P1", "P2"] }, { id: "G2", playerIds: ["P3"] }],
        players: [{ id: "P1", name: "Kinderzimmer" }, { id: "P2", name: "Bad" }, { id: "P3", name: "Wohnzimmer" }],
      });
    }
    if (path === "/households/HH1/favorites") {
      return json({ items: [{ id: "F1", name: "Bibi", imageUrl: "https://x/1.jpg" }, { id: "F2", name: "Krimi" }] });
    }
    if (path === "/households/HH1/playlists") return json({ playlists: [{ id: "L1", name: "Mix" }] });
    if (path.endsWith("/groupVolume")) {
      if (method === "POST") volume = JSON.parse(opts.body).volume;
      return json({ volume });
    }
    if (path.endsWith("/playback")) return json({ playbackState: "PLAYBACK_STATE_PLAYING", availablePlaybackActions: { canSkip: true } });
    if (path.endsWith("/playbackMetadata")) return json({ currentItem: { track: { name: "Lied", artist: { name: "Bibi" } } } });
    return json({});
  };
  return { fetchImpl, calls, getVolume: () => volume };
}

async function setup() {
  const db = fakeDb();
  const s = fakeSonos();
  const app = createApp({
    db,
    fetchImpl: s.fetchImpl,
    getConfig: () => ({ clientId: "cid", clientSecret: "sec", parentPin: "4711", appUrl: "https://kids.web.app" }),
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, token) => {
    const res = await fetch(base + path, {
      method,
      redirect: "manual",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };
  return { db, s, call, close: () => server.close() };
}

test("kompletter Ablauf: PIN, Sonos verbinden, Gerät, Abspielen, Lautstärke-Limit", async () => {
  const { db, s, call, close } = await setup();
  try {
    assert.equal((await call("GET", "/api/kid/library")).status, 401);
    assert.equal((await call("POST", "/api/parent/login", { pin: "0000" })).status, 401);

    const login = await call("POST", "/api/parent/login", { pin: "4711" });
    assert.equal(login.status, 200);
    const parent = login.data.sessionToken;

    let st = await call("GET", "/api/parent/status", null, parent);
    assert.equal(st.data.connected, false);
    assert.equal(st.data.redirectUri, "https://kids.web.app/api/sonos/callback");

    const conn = await call("POST", "/api/parent/sonos/connect", null, parent);
    const state = new URL(conn.data.url).searchParams.get("state");
    assert.match(conn.data.url, /redirect_uri=https%3A%2F%2Fkids.web.app%2Fapi%2Fsonos%2Fcallback/);

    assert.equal((await call("GET", "/api/sonos/callback?code=c&state=falsch")).status, 400);
    const cb = await call("GET", `/api/sonos/callback?code=c&state=${state}`);
    assert.equal(cb.status, 302);
    // state ist nur einmal gültig
    assert.equal((await call("GET", `/api/sonos/callback?code=c&state=${state}`)).status, 400);

    st = await call("GET", "/api/parent/status", null, parent);
    assert.equal(st.data.connected, true);
    assert.equal(st.data.players.length, 3);
    assert.equal(st.data.favorites.length, 2);

    await call("PUT", "/api/parent/settings", {
      maxVolume: 30, allowedPlayerIds: ["P1"], hiddenFavoriteIds: ["F2"], roomEmojis: { P1: "🦄" },
    }, parent);

    const dev = await call("POST", "/api/parent/devices", { name: "Tablet" }, parent);
    const kid = dev.data.deviceToken;

    const lib = await call("GET", "/api/kid/library", null, kid);
    assert.equal(lib.status, 200);
    assert.deepEqual(lib.data.rooms, [{ id: "P1", name: "Kinderzimmer", emoji: "🦄" }]);
    assert.deepEqual(lib.data.items.map((i) => i.id), ["F1"]);

    // Personen speichern; ausgeblendete Favoriten bleiben auch dort unsichtbar
    const people = [{ id: "a", name: "Person A", emoji: "🐻", items: ["favorite:F1", "favorite:F2"] }];
    const saved = await call("PUT", "/api/parent/settings", { people }, parent);
    assert.deepEqual(saved.data.settings.people, people);
    assert.equal(saved.data.settings.maxVolume, 30, "übrige Einstellungen bleiben erhalten");
    const lib2 = await call("GET", "/api/kid/library", null, kid);
    assert.deepEqual(lib2.data.people, [{ id: "a", name: "Person A", emoji: "🐻" }]);
    assert.deepEqual(lib2.data.items.map((i) => [i.id, i.people]), [["F1", ["a"]]]);

    // Nicht freigegebener Raum / Favorit
    assert.equal((await call("POST", "/api/kid/play", { room: "P3", type: "favorite", id: "F1" }, kid)).status, 403);
    assert.equal((await call("POST", "/api/kid/play", { room: "P1", type: "favorite", id: "F2" }, kid)).status, 403);

    const play = await call("POST", "/api/kid/play", { room: "P1", type: "favorite", id: "F1" }, kid);
    assert.equal(play.status, 200);
    const fav = s.calls.find((c) => c.path === "/groups/G1/favorites");
    assert.deepEqual(JSON.parse(fav.body), { favoriteId: "F1", playOnCompletion: true, action: "REPLACE" });
    assert.equal(s.getVolume(), 30, "Lautstärke wird nach dem Abspielen aufs Limit gesenkt");

    const vol = await call("POST", "/api/kid/volume", { room: "P1", volume: 99 }, kid);
    assert.equal(vol.data.volume, 30);

    const ctl = await call("POST", "/api/kid/control", { room: "P1", action: "next" }, kid);
    assert.equal(ctl.status, 200);
    assert.ok(s.calls.some((c) => c.path === "/groups/G1/playback/skipToNextTrack"));

    const state2 = await call("GET", "/api/kid/state?room=P1", null, kid);
    assert.equal(state2.data.playing, true);
    assert.equal(state2.data.title, "Lied");
    assert.equal(state2.data.maxVolume, 30);
    assert.deepEqual(db.store.get("app/learned"), { F1: "Bibi" }, "Interpret wird beim Abspielen gelernt");

    // Kinder-Token darf nicht in den Eltern-Bereich
    assert.equal((await call("GET", "/api/parent/status", null, kid)).status, 401);
  } finally {
    close();
  }
});

test("PIN-Sperre nach 5 Fehlversuchen", async () => {
  const { call, close } = await setup();
  try {
    for (let i = 0; i < 5; i++) await call("POST", "/api/parent/login", { pin: "1" });
    const r = await call("POST", "/api/parent/login", { pin: "4711" });
    assert.equal(r.status, 429);
  } finally {
    close();
  }
});

test("ohne Sonos-Verbindung kommt NOT_CONNECTED", async () => {
  const { call, close } = await setup();
  try {
    const parent = (await call("POST", "/api/parent/login", { pin: "4711" })).data.sessionToken;
    const r = await call("GET", "/api/kid/library", null, parent);
    assert.equal(r.status, 409);
    assert.equal(r.data.code, "NOT_CONNECTED");
  } finally {
    close();
  }
});
