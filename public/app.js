// Lottas Musik: einfache Kinder-Oberfläche für Sonos (Vanilla JS, kein Build nötig).

const $app = document.getElementById("app");
const $toast = document.getElementById("toast");

const store = {
  get(k, session) {
    try { return (session ? sessionStorage : localStorage).getItem(k); } catch { return null; }
  },
  set(k, v, session) {
    try {
      const s = session ? sessionStorage : localStorage;
      v == null ? s.removeItem(k) : s.setItem(k, v);
    } catch { /* privater Modus */ }
  },
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const ICONS = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><rect x="6" y="5" width="4.5" height="14" rx="1.5"/><rect x="13.5" y="5" width="4.5" height="14" rx="1.5"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M5 6.2v11.6a1 1 0 0 0 1.55.83L15 13v4.5a1 1 0 0 0 1 1h1.5a1 1 0 0 0 1-1v-11a1 1 0 0 0-1-1H16a1 1 0 0 0-1 1V11L6.55 5.37A1 1 0 0 0 5 6.2z"/></svg>',
  prev: '<svg viewBox="0 0 24 24"><path d="M19 6.2v11.6a1 1 0 0 1-1.55.83L9 13v4.5a1 1 0 0 1-1 1H6.5a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1H8a1 1 0 0 1 1 1V11l8.45-5.63A1 1 0 0 1 19 6.2z"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="7.5" cy="7.5" r="2.6"/><circle cx="16.5" cy="7.5" r="2.6"/><circle cx="7.5" cy="16.5" r="2.6"/><circle cx="16.5" cy="16.5" r="2.6"/></svg>',
  spark: '<svg class="spark" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0c.9 6.3 5.7 11.1 12 12-6.3.9-11.1 5.7-12 12-.9-6.3-5.7-11.1-12-12C6.3 11.1 11.1 6.3 12 0z"/></svg>',
  volLow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5"/></svg>',
  volHigh: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9.5h3.5L11 5.5v13l-4.5-4H3z"/><path d="M14.5 9.5a3.5 3.5 0 0 1 0 5"/><path d="M17.5 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
};

const FALLBACK_EMOJIS = ["🎵", "🦄", "🐻", "🚀", "🌈", "🐳", "🦊", "🐞", "🎈", "⭐"];

function toast(msg, ms = 2600) {
  $toast.textContent = msg;
  $toast.classList.add("show");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => $toast.classList.remove("show"), ms);
}

async function api(method, path, body, token) {
  const res = await fetch(path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch { /* leer */ }
  if (!res.ok) {
    const e = new Error(data.error || `Fehler ${res.status}`);
    e.status = res.status;
    e.code = data.code;
    throw e;
  }
  return data;
}

const deviceToken = () => store.get("deviceToken");
const parentToken = () => store.get("parentToken", true);
const kidToken = () => deviceToken() || parentToken();

// ---------------------------------------------------------------- Routing

let stopKids = null;

function route() {
  if (stopKids) { stopKids(); stopKids = null; }
  const hash = location.hash || "";
  if (hash.startsWith("#eltern")) {
    const params = new URLSearchParams(hash.split("?")[1] || "");
    if (params.get("sonos") === "verbunden") toast("Sonos ist verbunden 🎉");
    if (params.get("sonos") === "abgebrochen") toast("Sonos-Login abgebrochen");
    if (params.has("sonos")) history.replaceState(null, "", "#eltern");
    parentToken() ? renderParent() : renderPin();
  } else {
    stopKids = renderKids();
  }
}
window.addEventListener("hashchange", route);

// ----------------------------------------------------------- Kopfzeile

function lockButton() {
  const b = document.createElement("button");
  b.className = "roundbtn lock";
  b.setAttribute("aria-label", "Eltern-Bereich (2 Sekunden gedrückt halten)");
  b.innerHTML = `${ICONS.dots}<span class="ring"></span>`;
  let t;
  const start = (e) => {
    e.preventDefault();
    b.classList.add("holding");
    t = setTimeout(() => { location.hash = "#eltern"; }, 1600);
  };
  const end = () => { b.classList.remove("holding"); clearTimeout(t); };
  b.addEventListener("pointerdown", start);
  b.addEventListener("pointerup", end);
  b.addEventListener("pointerleave", end);
  b.addEventListener("pointercancel", end);
  b.addEventListener("contextmenu", (e) => e.preventDefault());
  return b;
}

function topbar() {
  const top = document.createElement("header");
  top.className = "topbar";
  const h = document.createElement("h1");
  h.textContent = "Musik";
  const spacer = document.createElement("span");
  top.append(lockButton(), h, spacer);
  return top;
}

// Wellenlinie links/rechts vom großen Play-Knopf
function waveSvg(side) {
  const pts = side === "left"
    ? "M0 22 C 6 22, 8 10, 14 12 S 20 34, 26 30 S 32 6, 38 8 S 44 38, 50 34 S 56 14, 62 18 S 68 28, 74 24 S 80 20, 86 22"
    : "M0 22 C 6 20, 10 28, 16 26 S 22 6, 28 10 S 34 40, 40 34 S 46 4, 52 8 S 58 36, 64 30 S 70 16, 76 20 S 82 24, 86 22";
  return `<svg class="wave ${side}" viewBox="0 0 86 44" preserveAspectRatio="none" aria-hidden="true"><path d="${pts}"/></svg>`;
}

// Pastellfarben für die Kacheln (wie im Vorbild)
const TILE_COLORS = ["#f3a98a", "#f0a3cb", "#a9b6f5", "#9ad7c4", "#f6c97f", "#c3a6ef", "#8fc4f2", "#f2b3a1"];

// --------------------------------------------------------- Kinder-Ansicht

function renderKids() {
  let alive = true;
  let pollTimer = null;
  let lib = null;
  let room = store.get("room");
  let state = null;
  let draggingVol = false;
  let lastTapped = store.get("lastTapped");

  $app.innerHTML = "";
  const root = document.createElement("div");
  root.className = "kids";
  $app.append(root);

  const showEmpty = (emoji, text) => {
    root.innerHTML = "";
    const e = document.createElement("div");
    e.className = "empty";
    e.innerHTML = `<div><div class="big">${emoji}</div><p>${text}</p></div>`;
    root.append(topbar(), e);
  };

  if (!kidToken()) {
    showEmpty("🔒", "Dieses Gerät ist noch nicht freigeschaltet.<br><small>Eltern: Knopf oben links 2 Sekunden gedrückt halten.</small>");
    return () => { alive = false; };
  }

  showEmpty("🎶", "Einen Moment …");

  const handleErr = (e) => {
    if (e.code === "DEVICE_REQUIRED") {
      store.set("deviceToken", null);
      showEmpty("🔒", "Dieses Gerät ist nicht mehr freigeschaltet.<br><small>Eltern: Knopf oben links 2 Sekunden gedrückt halten.</small>");
      return true;
    }
    if (e.code === "NOT_CONNECTED") {
      showEmpty("🔌", "Sonos ist noch nicht verbunden.<br><small>Eltern: Knopf oben links 2 Sekunden gedrückt halten.</small>");
      return true;
    }
    return false;
  };

  async function load() {
    try {
      lib = await api("GET", "/api/kid/library", null, kidToken());
    } catch (e) {
      if (!handleErr(e)) showEmpty("😕", "Musik gerade nicht erreichbar.<br><small>Gleich nochmal probieren.</small>");
      setTimeout(() => alive && !lib && load(), 8000);
      return;
    }
    if (!alive) return;
    if (!lib.rooms.length) return showEmpty("🔈", "Kein Lautsprecher freigegeben.");
    if (!lib.rooms.some((r) => r.id === room)) room = lib.rooms[0].id;
    store.set("room", room);
    draw();
    poll();
  }

  function draw() {
    root.innerHTML = "";
    const scroll = document.createElement("main");
    scroll.className = "scroll";

    // Überschrift + "Läuft gerade"-Karte
    scroll.insertAdjacentHTML("beforeend", `
      <h2 class="section-title">Läuft gerade ${ICONS.spark}</h2>
      <div class="hero-wrap">
        <button class="hero" data-hero aria-label="Abspielen oder Pause">
          <div class="bgimg"></div>
          <div class="title">Bereit</div>
          <div class="artist">Tippe auf eine Kachel</div>
        </button>
      </div>`);
    scroll.querySelector("[data-hero]").onclick = () => control("toggle");

    // Räume als Pills
    const rooms = document.createElement("div");
    rooms.className = "rooms";
    lib.rooms.forEach((r) => {
      const b = document.createElement("button");
      b.className = "room";
      b.setAttribute("aria-pressed", String(r.id === room));
      b.innerHTML = `${r.emoji ? `<span class="emoji">${esc(r.emoji)}</span>` : ""}${esc(r.name)}`;
      b.onclick = () => {
        room = r.id;
        store.set("room", room);
        state = null;
        draw();
        poll();
      };
      rooms.append(b);
    });
    scroll.append(rooms);

    // Kacheln
    scroll.insertAdjacentHTML("beforeend", `<h2 class="section-title">Für dich ${ICONS.spark}</h2>`);
    const tiles = document.createElement("div");
    tiles.className = "tiles";
    if (!lib.items.length) {
      tiles.innerHTML = '<div class="empty" style="grid-column:1/-1"><div><div class="big">⭐</div><p>Noch keine Musik freigegeben.</p></div></div>';
    }
    lib.items.forEach((it, i) => {
      const b = document.createElement("button");
      const key = `${it.type}:${it.id}`;
      b.className = "tile" + (key === lastTapped ? " active" : "");
      b.style.background = TILE_COLORS[i % TILE_COLORS.length];
      const fallback = `<div class="placeholder">${FALLBACK_EMOJIS[i % FALLBACK_EMOJIS.length]}</div>`;
      b.innerHTML = (it.imageUrl
        ? `<img class="cover" src="${esc(it.imageUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
        : fallback) + `<div class="name"><span>${esc(it.name)}</span></div>`;
      const img = b.querySelector("img");
      if (img) img.onerror = () => { img.outerHTML = fallback; };
      b.onclick = async () => {
        lastTapped = key;
        store.set("lastTapped", key);
        tiles.querySelectorAll(".tile.active").forEach((t) => t.classList.remove("active"));
        b.classList.add("active");
        try {
          await api("POST", "/api/kid/play", { room, type: it.type, id: it.id }, kidToken());
          setTimeout(poll, 800);
        } catch (e) {
          if (!handleErr(e)) toast("Das hat nicht geklappt 😕");
        }
      };
      tiles.append(b);
    });
    scroll.append(tiles);

    // Player
    const player = document.createElement("footer");
    player.className = "player";
    player.innerHTML = `
      <div class="transport">
        <button class="ctl" data-a="prev" aria-label="Zurück">${ICONS.prev}</button>
        ${waveSvg("left")}
        <button class="ctl big" data-a="toggle" aria-label="Abspielen oder Pause">${ICONS.play}</button>
        ${waveSvg("right")}
        <button class="ctl" data-a="next" aria-label="Weiter">${ICONS.next}</button>
      </div>
      <div class="vol">${ICONS.volLow}<input type="range" min="0" max="${lib.maxVolume}" step="1" value="0" aria-label="Lautstärke">${ICONS.volHigh}</div>`;
    player.querySelectorAll(".ctl").forEach((b) => { b.onclick = () => control(b.dataset.a); });
    const slider = player.querySelector("input");
    let volTimer;
    const setPct = () => slider.style.setProperty("--pct", `${(slider.value / (slider.max || 1)) * 100}%`);
    slider.addEventListener("pointerdown", () => { draggingVol = true; });
    const release = () => { setTimeout(() => { draggingVol = false; }, 1500); };
    slider.addEventListener("pointerup", release);
    slider.addEventListener("pointercancel", release);
    slider.addEventListener("input", () => {
      setPct();
      clearTimeout(volTimer);
      volTimer = setTimeout(() => {
        api("POST", "/api/kid/volume", { room, volume: Number(slider.value) }, kidToken()).catch(() => {});
      }, 200);
    });
    setPct();

    root.append(topbar(), scroll, player);
    paintPlayer();
  }

  async function control(action) {
    if (action === "toggle" && state) { state.playing = !state.playing; paintPlayer(); }
    try {
      await api("POST", "/api/kid/control", { room, action }, kidToken());
      setTimeout(poll, 700);
    } catch (e) {
      if (!handleErr(e)) toast("Das hat nicht geklappt 😕");
      poll();
    }
  }

  function paintPlayer() {
    const p = root.querySelector(".player");
    const hero = root.querySelector("[data-hero]");
    if (!p || !hero) return;
    const playing = !!(state && state.playing);
    p.classList.toggle("playing", playing);
    hero.querySelector(".title").textContent = (state && state.title) || "Bereit";
    hero.querySelector(".artist").textContent = state && state.title ? state.artist || "" : "Tippe auf eine Kachel";
    hero.querySelector(".bgimg").style.backgroundImage = state && state.imageUrl ? `url("${state.imageUrl.replace(/"/g, "%22")}")` : "";
    p.querySelector('[data-a="toggle"]').innerHTML = playing ? ICONS.pause : ICONS.play;
    const canSkip = !state || state.canSkip;
    p.querySelector('[data-a="next"]').disabled = !canSkip;
    p.querySelector('[data-a="prev"]').disabled = !canSkip;
    const slider = p.querySelector("input");
    if (state && !draggingVol && typeof state.volume === "number") {
      slider.max = state.maxVolume;
      slider.value = state.volume;
      slider.style.setProperty("--pct", `${(state.volume / (state.maxVolume || 1)) * 100}%`);
    }
  }

  async function poll() {
    clearTimeout(pollTimer);
    if (!alive) return;
    if (document.visibilityState === "visible") {
      try {
        const forRoom = room;
        const s = await api("GET", `/api/kid/state?room=${encodeURIComponent(room)}`, null, kidToken());
        if (alive && forRoom === room) { state = s; paintPlayer(); }
      } catch (e) {
        if (handleErr(e)) return;
      }
    }
    pollTimer = setTimeout(poll, 4000);
  }

  const onVis = () => { if (document.visibilityState === "visible" && lib) poll(); };
  document.addEventListener("visibilitychange", onVis);

  load();
  return () => {
    alive = false;
    clearTimeout(pollTimer);
    document.removeEventListener("visibilitychange", onVis);
  };
}

// ------------------------------------------------------------------- PIN

function renderPin() {
  let pin = "";
  $app.innerHTML = `
    <div class="pin">
      <h1>Eltern-Bereich</h1>
      <div class="dots" aria-hidden="true"></div>
      <div class="pad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-n="${n}">${n}</button>`).join("")}
        <button data-k="del" aria-label="Löschen">⌫</button>
        <button data-n="0">0</button>
        <button data-k="ok" aria-label="Bestätigen">✓</button>
      </div>
      <div class="err"></div>
      <button class="linkbtn" data-k="back">Zurück zur Musik</button>
    </div>`;
  const dots = $app.querySelector(".dots");
  const err = $app.querySelector(".err");
  const paint = () => { dots.innerHTML = [...pin].map(() => '<span class="on"></span>').join("") || "<span></span>"; };
  paint();
  const submit = async () => {
    if (!pin) return;
    try {
      const r = await api("POST", "/api/parent/login", { pin });
      store.set("parentToken", r.sessionToken, true);
      renderParent();
    } catch (e) {
      err.textContent = e.message;
      pin = "";
      paint();
    }
  };
  $app.querySelector(".pin").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    err.textContent = "";
    if (b.dataset.n && pin.length < 12) pin += b.dataset.n;
    if (b.dataset.k === "del") pin = pin.slice(0, -1);
    if (b.dataset.k === "ok") return submit();
    if (b.dataset.k === "back") { location.hash = ""; return; }
    paint();
  });
}

// --------------------------------------------------------- Eltern-Bereich

async function renderParent() {
  $app.innerHTML = '<div class="parent"><p>Lade …</p></div>';
  let st;
  try {
    st = await api("GET", "/api/parent/status", null, parentToken());
  } catch (e) {
    if (e.status === 401) { store.set("parentToken", null, true); return renderPin(); }
    $app.innerHTML = `<div class="parent"><p>Fehler: ${esc(e.message)}</p></div>`;
    return;
  }
  const s = structuredClone(st.settings);
  const thisDeviceLinked = !!deviceToken();

  const el = document.createElement("div");
  el.className = "parent";
  el.innerHTML = `
    <header>
      <h1>⚙️ Eltern-Bereich</h1>
      <button class="btn secondary" data-act="kids">Zur Musik 🎵</button>
    </header>

    <section class="card">
      <h2>Sonos</h2>
      ${st.connected
        ? `<p><span class="badge ok">verbunden</span></p>
           ${st.sonosError ? `<p class="muted">Hinweis: ${esc(st.sonosError)}</p>` : ""}
           ${(st.households || []).length > 1 ? `<p>Haushalt: <select data-act="hh">${st.households.map((h) => `<option value="${esc(h.id)}" ${h.id === st.householdId ? "selected" : ""}>${esc(h.name)}</option>`).join("")}</select></p>` : ""}
           <div class="row"><button class="btn secondary" data-act="connect">Neu verbinden</button><button class="btn danger" data-act="disconnect">Trennen</button></div>`
        : `<p><span class="badge no">nicht verbunden</span></p>
           <p>Melde dich einmal mit deinem Sonos-Konto an. Danach kann die App deine Lautsprecher steuern.</p>
           <button class="btn" data-act="connect">Mit Sonos verbinden</button>`}
    </section>

    ${st.connected && st.players ? `
    <section class="card">
      <h2>Lauter geht's nicht 🔊</h2>
      <p class="muted">Höchste Lautstärke, die die Kinder einstellen können.</p>
      <div class="volrow"><input type="range" min="5" max="100" step="1" value="${s.maxVolume}" data-act="max"><output>${s.maxVolume}</output></div>
    </section>

    <section class="card">
      <h2>Räume</h2>
      <p class="muted">Nur angehakte Räume sind für die Kinder sichtbar (keiner angehakt = alle). Das Emoji erscheint auf dem Raum-Knopf.</p>
      ${st.players.map((p) => `
        <label class="check">
          <input type="checkbox" data-room="${esc(p.id)}" ${s.allowedPlayerIds.includes(p.id) ? "checked" : ""}>
          <span class="grow">${esc(p.name)}</span>
          <input class="emoji-input" data-emoji="${esc(p.id)}" value="${esc(s.roomEmojis[p.id] || "")}" placeholder="🎵" maxlength="8">
        </label>`).join("")}
    </section>

    <section class="card">
      <h2>Kacheln (Sonos-Favoriten)</h2>
      <p class="muted">Angehakte Favoriten erscheinen als Kachel. Neue Hörspiele oder Playlists aus Amazon Music fügst du in der normalen Sonos-App über „Zu Sonos-Favoriten hinzufügen“ hinzu.</p>
      ${st.favorites.length ? st.favorites.map((f) => `
        <label class="check">
          <input type="checkbox" data-fav="${esc(f.id)}" ${s.hiddenFavoriteIds.includes(f.id) ? "" : "checked"}>
          ${f.imageUrl ? `<img src="${esc(f.imageUrl)}" alt="" referrerpolicy="no-referrer">` : '<span class="noimg">🎵</span>'}
          <span class="grow">${esc(f.name)}${f.service ? `<br><span class="muted">${esc(f.service)}</span>` : ""}</span>
        </label>`).join("") : '<p class="muted">Noch keine Sonos-Favoriten vorhanden.</p>'}
      <label class="check" style="margin-top:8px">
        <input type="checkbox" data-act="showlists" ${s.showPlaylists ? "checked" : ""}>
        <span class="grow"><b>Sonos-Playlists auch anzeigen</b></span>
      </label>
      <div data-lists ${s.showPlaylists ? "" : "hidden"}>
        ${st.playlists.map((p) => `
          <label class="check">
            <input type="checkbox" data-list="${esc(p.id)}" ${s.hiddenPlaylistIds.includes(p.id) ? "" : "checked"}>
            <span class="noimg">📃</span><span class="grow">${esc(p.name)}</span>
          </label>`).join("")}
      </div>
    </section>

    <div class="row"><button class="btn" data-act="save">Speichern</button></div>
    ` : ""}

    <section class="card">
      <h2>Dieses Gerät</h2>
      ${thisDeviceLinked
        ? `<p><span class="badge ok">für Kinder freigeschaltet</span></p>
           <p class="muted">Die Musik-Ansicht funktioniert hier ohne PIN.</p>`
        : `<p>Schalte dieses Tablet/Handy frei, damit die Kinder ohne PIN Musik hören können.</p>
           <div class="row"><input data-devname placeholder="Name, z. B. Lottas Tablet" style="flex:1;padding:10px;border-radius:10px;border:1px solid var(--line);font:inherit">
           <button class="btn" data-act="pair">Freischalten</button></div>`}
      ${st.devices.length ? `<h2 style="margin-top:16px">Freigeschaltete Geräte</h2>
        ${st.devices.map((d) => `<div class="check"><span class="grow">${esc(d.name)}<br><span class="muted">seit ${new Date(d.createdAt).toLocaleDateString("de-DE")}</span></span><button class="btn danger" data-unpair="${esc(d.id)}">Entfernen</button></div>`).join("")}` : ""}
    </section>

    <section class="card">
      <h2>Technik</h2>
      <p class="muted">Redirect-URI für das Sonos-Developer-Portal:</p>
      <p><code>${esc(st.redirectUri)}</code></p>
      <button class="btn secondary" data-act="logout">Eltern-Bereich sperren</button>
    </section>`;
  $app.innerHTML = "";
  $app.append(el);

  const q = (sel) => el.querySelector(sel);
  const max = q('[data-act="max"]');
  if (max) {
    const paint = () => {
      max.style.setProperty("--pct", `${((max.value - 5) / 95) * 100}%`);
      q("output").textContent = max.value;
    };
    paint();
    max.addEventListener("input", () => { s.maxVolume = Number(max.value); paint(); });
  }
  const lists = q("[data-lists]");
  const showLists = q('[data-act="showlists"]');
  if (showLists) showLists.onchange = () => { s.showPlaylists = showLists.checked; lists.hidden = !showLists.checked; };

  const guard = async (fn) => {
    try { await fn(); } catch (e) {
      if (e.status === 401) { store.set("parentToken", null, true); toast("Bitte PIN erneut eingeben"); renderPin(); return; }
      toast(e.message);
    }
  };

  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act], [data-unpair]");
    if (!b || b.tagName === "INPUT" || b.tagName === "SELECT") return;
    const act = b.dataset.act;
    if (b.dataset.unpair) {
      return guard(async () => {
        await api("DELETE", `/api/parent/devices/${encodeURIComponent(b.dataset.unpair)}`, null, parentToken());
        toast("Gerät entfernt");
        renderParent();
      });
    }
    if (act === "kids") location.hash = "";
    if (act === "logout") { store.set("parentToken", null, true); location.hash = ""; }
    if (act === "connect") {
      guard(async () => {
        const r = await api("POST", "/api/parent/sonos/connect", null, parentToken());
        location.href = r.url;
      });
    }
    if (act === "disconnect" && confirmTwice(b)) {
      guard(async () => {
        await api("POST", "/api/parent/sonos/disconnect", null, parentToken());
        renderParent();
      });
    }
    if (act === "pair") {
      guard(async () => {
        const name = (q("[data-devname]").value || "").trim() || "Kinder-Gerät";
        const r = await api("POST", "/api/parent/devices", { name }, parentToken());
        store.set("deviceToken", r.deviceToken);
        toast("Gerät freigeschaltet ✅");
        renderParent();
      });
    }
    if (act === "save") {
      s.allowedPlayerIds = [...el.querySelectorAll("[data-room]")].filter((c) => c.checked).map((c) => c.dataset.room);
      s.roomEmojis = Object.fromEntries([...el.querySelectorAll("[data-emoji]")].filter((i) => i.value.trim()).map((i) => [i.dataset.emoji, i.value.trim()]));
      s.hiddenFavoriteIds = [...el.querySelectorAll("[data-fav]")].filter((c) => !c.checked).map((c) => c.dataset.fav);
      s.hiddenPlaylistIds = [...el.querySelectorAll("[data-list]")].filter((c) => !c.checked).map((c) => c.dataset.list);
      const hh = q('[data-act="hh"]');
      guard(async () => {
        await api("PUT", "/api/parent/settings", { ...s, householdId: hh ? hh.value : undefined }, parentToken());
        toast("Gespeichert ✅");
        if (hh && hh.value !== st.householdId) renderParent();
      });
    }
  });
}

// Statt eines Browser-Dialogs: zweimal tippen zum Bestätigen.
function confirmTwice(btn) {
  if (btn.dataset.armed) return true;
  const label = btn.textContent;
  btn.dataset.armed = "1";
  btn.textContent = "Wirklich? Nochmal tippen";
  setTimeout(() => { delete btn.dataset.armed; btn.textContent = label; }, 3000);
  return false;
}

// ---------------------------------------------------------------- Start

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
route();
