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

const APP_VERSION = "1.3.0";
const APP_BUILD = "__BUILD__"; // wird beim Deploy durch Commit und Datum ersetzt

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
  try {
    if (sessionStorage.getItem("justUpdated")) {
      sessionStorage.removeItem("justUpdated");
      setTimeout(() => toast(`App aktualisiert ✅ Version ${APP_VERSION}`), 300);
    }
  } catch { /* egal */ }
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

// ------------------------------------------------------------- Farbwelten

const THEMES = [
  { id: "lavendel", name: "Lavendel", emoji: "💜", tiles: ["#f3a98a", "#f0a3cb", "#a9b6f5", "#9ad7c4", "#f6c97f", "#c3a6ef", "#8fc4f2", "#f2b3a1"], vars: {} },
  { id: "einhorn", name: "Einhorn", emoji: "🦄", tiles: ["#ffb3de", "#d7b8ff", "#ffd1f0", "#b8c9ff", "#ffe0a8", "#f5a8d8", "#c8f0ff", "#e6c2ff"], vars: {
    "--bg-top": "#ffe8f6", "--bg-mid": "#f9c9ec", "--bg-low": "#dcb9ff", "--bg-end": "#b7a3ff",
    "--hero-a": "#f78fd0", "--hero-b": "#a77bff", "--hero-title-a": "#fff6a8", "--hero-title-b": "#ffffff",
    "--ink": "#3a1035", "--pill": "rgba(190, 80, 170, 0.35)", "--btn": "#b8338f" } },
  { id: "party", name: "Party", emoji: "🎉", dark: true, tiles: ["#ff3d9a", "#7a2cff", "#00d1ff", "#ffe600", "#00ff9c", "#ff7a00", "#c03dff", "#ff4d4d"], vars: {
    "--bg-top": "#2b0a4a", "--bg-mid": "#4b0f7a", "--bg-low": "#7a1aa8", "--bg-end": "#ff3d9a",
    "--hero-a": "#ff3d9a", "--hero-b": "#7a2cff", "--hero-title-a": "#fff36b", "--hero-title-b": "#6bfff3",
    "--ink": "#ffffff", "--ink-soft": "rgba(255,255,255,0.72)", "--pill": "rgba(255,255,255,0.16)",
    "--btn": "#fff36b", "--btn-ink": "#2b0a4a", "--player-bg": "rgba(30, 0, 55, 0.6)", "--round-bg": "rgba(255,255,255,0.16)" } },
  { id: "roboter", name: "Roboter", emoji: "🤖", tiles: ["#8fd3e8", "#c0c8d0", "#ffb066", "#a3b8c8", "#7fe0d0", "#d6dde3", "#9fb0ff", "#ffcf70"], vars: {
    "--bg-top": "#e8eef2", "--bg-mid": "#c7d3dc", "--bg-low": "#9fb3c2", "--bg-end": "#6f879a",
    "--hero-a": "#3a4b5c", "--hero-b": "#1f2b36", "--hero-title-a": "#5ff2ff", "--hero-title-b": "#c8fbff",
    "--ink": "#121a22", "--pill": "rgba(40, 60, 80, 0.35)", "--btn": "#ff7a1a" } },
  { id: "himmel", name: "Himmel", emoji: "☁️", tiles: ["#9fd3ff", "#ffe08a", "#c4e6ff", "#ffc2d1", "#b8f0e0", "#d9d2ff", "#ffd9a8", "#a8e0ff"], vars: {
    "--bg-top": "#f0f9ff", "--bg-mid": "#cfeaff", "--bg-low": "#9fd3ff", "--bg-end": "#5fb0f0",
    "--hero-a": "#6fb8f5", "--hero-b": "#3f8fe0", "--hero-title-a": "#ffffff", "--hero-title-b": "#fff3b0",
    "--ink": "#0d2a45", "--pill": "rgba(40, 110, 180, 0.35)" } },
  { id: "kunterbunt", name: "Kunterbunt", emoji: "🌈", tiles: ["#ff6b6b", "#ffb84d", "#ffe14d", "#6bd66b", "#4dc3ff", "#8a7bff", "#ff7bd5", "#3fe0c5"], vars: {
    "--bg-top": "#ffd9d9", "--bg-mid": "#fff2b3", "--bg-low": "#c9f2c9", "--bg-end": "#b5dcff",
    "--hero-a": "#ff6b6b", "--hero-b": "#8a5bff", "--hero-title-a": "#fffbe0", "--hero-title-b": "#ffffff",
    "--ink": "#2a1a1a", "--pill": "rgba(140, 70, 160, 0.38)", "--btn": "#ff3d6e" } },
  { id: "schwarzweiss", name: "Schwarz-Weiß", emoji: "🐼", mono: true, tiles: ["#1a1a1a", "#4a4a4a", "#7a7a7a", "#2e2e2e", "#5c5c5c", "#8c8c8c", "#3c3c3c", "#6a6a6a"], vars: {
    "--bg-top": "#ffffff", "--bg-mid": "#efefef", "--bg-low": "#d4d4d4", "--bg-end": "#b0b0b0",
    "--hero-a": "#111111", "--hero-b": "#3a3a3a", "--hero-title-a": "#ffffff", "--hero-title-b": "#bdbdbd",
    "--ink": "#000000", "--pill": "rgba(0, 0, 0, 0.45)", "--btn": "#000000" } },
  { id: "ozean", name: "Ozean", emoji: "🐳", tiles: ["#4fd1c5", "#2b9bd1", "#8fe8e0", "#3a7bd5", "#ffd27f", "#6fc3ff", "#2ec4a6", "#ff9f80"], vars: {
    "--bg-top": "#dcfaf7", "--bg-mid": "#9fe5e0", "--bg-low": "#4fb7c9", "--bg-end": "#1f6f9a",
    "--hero-a": "#1fa3bd", "--hero-b": "#145f8a", "--hero-title-a": "#c6fff7", "--hero-title-b": "#ffffff",
    "--ink": "#062b3a", "--pill": "rgba(10, 80, 110, 0.38)" } },
  { id: "dschungel", name: "Dschungel", emoji: "🦁", tiles: ["#7fc96a", "#f2c14e", "#4f9a3f", "#e8894a", "#a8d86a", "#c9a46a", "#5fb88a", "#f5d76e"], vars: {
    "--bg-top": "#eef8de", "--bg-mid": "#c4e6a6", "--bg-low": "#82c26c", "--bg-end": "#3f7f4a",
    "--hero-a": "#4f9a3f", "--hero-b": "#2a5f2a", "--hero-title-a": "#fff3a0", "--hero-title-b": "#ffffff",
    "--ink": "#13260f", "--pill": "rgba(30, 80, 30, 0.38)", "--btn": "#2a5f2a" } },
  { id: "weltraum", name: "Weltraum", emoji: "🚀", dark: true, tiles: ["#3b2f8f", "#5a3fc0", "#1f6fb8", "#8a3fb8", "#24306e", "#6a5acd", "#2f8fb8", "#4b2a7a"], vars: {
    "--bg-top": "#0b1030", "--bg-mid": "#1a1f55", "--bg-low": "#2b2a7a", "--bg-end": "#4a2f8f",
    "--hero-a": "#3b2f8f", "--hero-b": "#141a48", "--hero-title-a": "#ffd36b", "--hero-title-b": "#ffffff",
    "--ink": "#ffffff", "--ink-soft": "rgba(255,255,255,0.72)", "--pill": "rgba(255,255,255,0.14)",
    "--btn": "#ffd36b", "--btn-ink": "#0b1030", "--player-bg": "rgba(10, 12, 40, 0.62)", "--round-bg": "rgba(255,255,255,0.14)" } },
];

const themeIndex = () => {
  const i = THEMES.findIndex((t) => t.id === store.get("theme"));
  return i < 0 ? 0 : i;
};
const currentTheme = () => THEMES[themeIndex()];

// Farbwelt nur in der Kinder-Ansicht; Eltern-Bereich bleibt neutral.
function applyTheme(theme) {
  const el = document.documentElement;
  const all = new Set(THEMES.flatMap((t) => Object.keys(t.vars)));
  all.forEach((k) => el.style.removeProperty(k));
  el.classList.remove("theme-dark", "theme-mono");
  if (!theme) return;
  Object.entries(theme.vars).forEach(([k, v]) => el.style.setProperty(k, v));
  if (theme.dark) el.classList.add("theme-dark");
  if (theme.mono) el.classList.add("theme-mono");
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme.vars["--bg-top"] || "#e9dcfb";
}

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

function themeButton(onChange) {
  const b = document.createElement("button");
  b.className = "roundbtn theme";
  b.setAttribute("aria-label", "Farbwelt wechseln");
  b.textContent = currentTheme().emoji;
  b.onclick = () => {
    const next = THEMES[(themeIndex() + 1) % THEMES.length];
    store.set("theme", next.id);
    applyTheme(next);
    b.textContent = next.emoji;
    b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop");
    toast(`${next.emoji} ${next.name}`, 1400);
    if (onChange) onChange(next);
  };
  return b;
}

function topbar(onTheme) {
  const top = document.createElement("header");
  top.className = "topbar";
  const left = document.createElement("div");
  left.className = "topbtns";
  left.append(lockButton(), themeButton(onTheme));
  const h = document.createElement("h1");
  h.textContent = "Musik";
  const spacer = document.createElement("span");
  top.append(left, h, spacer);
  return top;
}

function versionFooter() {
  const f = document.createElement("div");
  f.className = "version";
  f.textContent = `Lottas Musik · Version ${APP_VERSION}${APP_BUILD.startsWith("__") ? "" : ` (${APP_BUILD})`}`;
  return f;
}

// Bewegte Audio-Welle links/rechts vom großen Play-Knopf.
// Zwei Sinuslinien laufen gegeneinander und "pumpen" in der Höhe.
function sinePath(periods, amp, width = 172, mid = 22) {
  const per = 86 / periods;
  let d = `M0 ${mid}`;
  for (let x = 0; x <= width; x += 1) {
    d += ` L${x} ${(mid - amp * Math.sin((2 * Math.PI * x) / per)).toFixed(2)}`;
  }
  return d;
}
const WAVE_A = sinePath(2, 16);
const WAVE_B = sinePath(1, 11);

function waveSvg(side) {
  return `<svg class="wave ${side}" viewBox="0 0 86 44" preserveAspectRatio="none" aria-hidden="true">
    <g class="amp"><g class="flow a"><path d="${WAVE_A}"/></g><g class="flow b"><path d="${WAVE_B}"/></g></g>
  </svg>`;
}

// Kacheln nach Ordnern zusammenfassen (Reihenfolge bleibt erhalten).
function groupItems(items) {
  const out = [];
  const folders = new Map();
  items.forEach((it) => {
    if (!it.folder) return out.push({ kind: "item", item: it });
    let f = folders.get(it.folder);
    if (!f) {
      f = { kind: "folder", name: it.folder, items: [] };
      folders.set(it.folder, f);
      out.push(f);
    }
    f.items.push(it);
  });
  // Ordner mit nur einem Eintrag als normale Kachel zeigen
  return out.map((e) => (e.kind === "folder" && e.items.length === 1 ? { kind: "item", item: e.items[0] } : e));
}

// --------------------------------------------------------- Kinder-Ansicht

function renderKids() {
  let alive = true;
  let pollTimer = null;
  let libTimer = null;
  let lib = null;
  let room = store.get("room");
  let state = null;
  let draggingVol = false;
  let lastTapped = store.get("lastTapped");
  let openFolder = null;
  let openPerson = null; // id der aufgeklappten Person

  applyTheme(currentTheme());
  $app.innerHTML = "";
  const root = document.createElement("div");
  root.className = "kids";
  $app.append(root);

  const showEmpty = (emoji, text) => {
    root.innerHTML = "";
    const e = document.createElement("div");
    e.className = "empty";
    e.innerHTML = `<div><div class="big">${emoji}</div><p>${text}</p></div>`;
    root.append(topbar(), e, versionFooter());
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

  const findItem = (key) => lib && lib.items.find((it) => `${it.type}:${it.id}` === key);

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
    scheduleLibRefresh();
  }

  // Neue Sonos-Favoriten regelmäßig nachladen (alle 2 Minuten und beim Zurückkehren).
  function scheduleLibRefresh() {
    clearTimeout(libTimer);
    libTimer = setTimeout(refreshLib, 120000);
  }
  async function refreshLib() {
    if (!alive || !lib) return;
    try {
      const fresh = await api("GET", "/api/kid/library", null, kidToken());
      if (alive && JSON.stringify(fresh) !== JSON.stringify(lib)) {
        const scrollTop = root.querySelector(".scroll")?.scrollTop || 0;
        lib = fresh;
        if (openFolder && !lib.items.some((it) => it.folder === openFolder)) openFolder = null;
        if (openPerson && !(lib.people || []).some((p) => p.id === openPerson)) openPerson = null;
        draw();
        const sc = root.querySelector(".scroll");
        if (sc) sc.scrollTop = scrollTop;
      }
    } catch { /* nächster Versuch später */ }
    scheduleLibRefresh();
  }

  function coverHtml(url, cls, fallbackEmoji) {
    return url
      ? `<img class="${cls}" src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fallback="${fallbackEmoji}">`
      : `<div class="placeholder">${fallbackEmoji}</div>`;
  }
  function wireFallbacks(el) {
    el.querySelectorAll("img[data-fallback]").forEach((img) => {
      img.onerror = () => { img.outerHTML = `<div class="placeholder">${img.dataset.fallback}</div>`; };
    });
  }

  function playItem(it, tileEl) {
    const key = `${it.type}:${it.id}`;
    lastTapped = key;
    store.set("lastTapped", key);
    root.querySelectorAll(".tile.active").forEach((t) => t.classList.remove("active"));
    if (tileEl) tileEl.classList.add("active");
    api("POST", "/api/kid/play", { room, type: it.type, id: it.id }, kidToken())
      .then(() => setTimeout(poll, 800))
      .catch((e) => { if (!handleErr(e)) toast("Das hat nicht geklappt 😕"); });
  }

  function itemTile(it, i, colors) {
    const b = document.createElement("button");
    const key = `${it.type}:${it.id}`;
    b.className = "tile" + (key === lastTapped ? " active" : "");
    b.style.background = colors[i % colors.length];
    b.innerHTML = coverHtml(it.imageUrl, "cover", FALLBACK_EMOJIS[i % FALLBACK_EMOJIS.length]) +
      `<div class="name"><span>${esc(it.name)}</span></div>`;
    b.onclick = () => playItem(it, b);
    return b;
  }

  function folderTile(f, i, colors) {
    const b = document.createElement("button");
    b.className = "tile folder" + (f.items.some((it) => `${it.type}:${it.id}` === lastTapped) ? " active" : "");
    b.style.background = colors[i % colors.length];
    // Collage aus bis zu 4 Covern der Serie
    const imgs = f.items.map((it) => it.imageUrl).filter(Boolean).slice(0, 4);
    const cells = imgs.length ? Array.from({ length: 4 }, (_, k) => imgs[k % imgs.length]) : [];
    const collage = cells.length
      ? `<div class="collage">${cells.map((u) => `<img src="${esc(u)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">`).join("")}</div>`
      : `<div class="placeholder">📚</div>`;
    b.innerHTML = collage +
      `<span class="count">${f.items.length}</span>` +
      `<div class="name"><span>${esc(f.name)}</span><small>${f.items.length} Folgen ▾</small></div>`;
    b.setAttribute("aria-expanded", "false");
    b.onclick = () => { openFolder = f.name; drawTiles(); scrollToTiles(); };
    return b;
  }

  const scrollToTiles = () =>
    root.querySelector(".scroll")?.scrollTo({ top: root.querySelector("[data-tiles-title]").offsetTop - 10, behavior: "smooth" });

  const itemsOf = (p) => lib.items.filter((it) => (it.people || []).includes(p.id));

  // Kachel einer Person: großes Emoji (oder Anfangsbuchstabe) vor dem ersten Cover.
  function personTile(p, i, colors) {
    const items = itemsOf(p);
    const b = document.createElement("button");
    b.className = "tile person" + (items.some((it) => `${it.type}:${it.id}` === lastTapped) ? " active" : "");
    b.style.background = colors[i % colors.length];
    const img = items.find((it) => it.imageUrl)?.imageUrl;
    b.innerHTML = (img ? `<img class="backdrop" src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : "") +
      `<span class="avatar">${esc(p.emoji || [...p.name][0].toUpperCase())}</span>` +
      `<div class="name"><span>${esc(p.name)}</span><small>${items.length === 1 ? "1 Playlist" : `${items.length} Playlisten`} ▾</small></div>`;
    b.onclick = () => { openPerson = p.id; drawTiles(); scrollToTiles(); };
    return b;
  }

  function drawTiles() {
    const wrap = root.querySelector("[data-tiles]");
    const title = root.querySelector("[data-tiles-title]");
    if (!wrap) return;
    const colors = currentTheme().tiles;
    wrap.innerHTML = "";
    const tiles = document.createElement("div");
    tiles.className = "tiles";
    const people = lib.people || [];
    const person = people.find((p) => p.id === openPerson);
    if (person || openFolder) {
      const items = person ? itemsOf(person) : lib.items.filter((it) => it.folder === openFolder);
      title.innerHTML = "";
      const back = document.createElement("button");
      back.className = "backpill";
      back.innerHTML = `‹ Alle`;
      back.onclick = () => { openFolder = null; openPerson = null; drawTiles(); };
      const h = document.createElement("span");
      h.textContent = person ? `${person.emoji || ""} ${person.name}`.trim() : openFolder;
      title.append(back, h);
      items.forEach((it, i) => tiles.append(itemTile(it, i, colors)));
    } else {
      title.innerHTML = `Für dich ${ICONS.spark}`;
      const entries = groupItems(lib.items.filter((it) => !(it.people || []).length));
      if (!entries.length && !people.length) {
        tiles.innerHTML = '<div class="empty" style="grid-column:1/-1"><div><div class="big">⭐</div><p>Noch keine Musik freigegeben.</p></div></div>';
      }
      people.forEach((p, i) => tiles.append(personTile(p, i, colors)));
      entries.forEach((e, n) => {
        const i = n + people.length;
        tiles.append(e.kind === "folder" ? folderTile(e, i, colors) : itemTile(e.item, i, colors));
      });
    }
    wireFallbacks(tiles);
    wrap.append(tiles);
  }

  function draw() {
    root.innerHTML = "";
    const scroll = document.createElement("main");
    scroll.className = "scroll";

    // Überschrift + "Läuft gerade"-Karte mit Cover
    scroll.insertAdjacentHTML("beforeend", `
      <h2 class="section-title">Läuft gerade ${ICONS.spark}</h2>
      <div class="hero-wrap">
        <button class="hero" data-hero aria-label="Abspielen oder Pause">
          <div class="bgimg"></div>
          <img class="hero-cover" alt="" referrerpolicy="no-referrer" hidden>
          <div class="hero-text">
            <div class="title">Bereit</div>
            <div class="artist">Tippe auf eine Kachel</div>
          </div>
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

    // Kacheln (mit ausklappbaren Ordnern)
    scroll.insertAdjacentHTML("beforeend", `<h2 class="section-title" data-tiles-title></h2><div data-tiles></div>`);

    // Player
    const player = document.createElement("footer");
    player.className = "player";
    player.innerHTML = `
      <div class="np">
        <div class="np-art"><span>🎵</span><img alt="" referrerpolicy="no-referrer" hidden></div>
        <div class="np-text"><div class="np-title">Nichts ausgewählt</div><div class="np-sub">&nbsp;</div></div>
      </div>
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
    player.append(versionFooter());

    root.append(topbar(() => drawTiles()), scroll, player);
    drawTiles();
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

  // Bild setzen; wenn es nicht lädt, Cover der zuletzt angetippten Kachel nehmen.
  function setImg(img, url, onNone) {
    const fallback = findItem(lastTapped)?.imageUrl || null;
    const want = url || fallback;
    if (!want) { img.hidden = true; img.removeAttribute("src"); onNone && onNone(true); return; }
    if (img.dataset.want === want) return;
    img.dataset.want = want;
    img.onerror = () => {
      if (fallback && img.getAttribute("src") !== fallback) { img.src = fallback; return; }
      img.hidden = true; onNone && onNone(true);
    };
    img.onload = () => { img.hidden = false; onNone && onNone(false); };
    img.src = want;
  }

  function paintPlayer() {
    const p = root.querySelector(".player");
    const hero = root.querySelector("[data-hero]");
    if (!p || !hero) return;
    const playing = !!(state && state.playing);
    const title = (state && state.title) || null;
    const sub = state ? [state.artist, state.album].filter((x, i, a) => x && a.indexOf(x) === i).join(" · ") : "";
    p.classList.toggle("playing", playing);

    hero.querySelector(".title").textContent = title || "Bereit";
    hero.querySelector(".artist").textContent = title ? state.artist || "" : "Tippe auf eine Kachel";
    const url = state && state.imageUrl;
    hero.querySelector(".bgimg").style.backgroundImage = url ? `url("${url.replace(/"/g, "%22")}")` : "";
    setImg(hero.querySelector(".hero-cover"), title ? url : null, (none) => hero.classList.toggle("with-cover", !none));

    p.querySelector(".np-title").textContent = title || "Nichts ausgewählt";
    p.querySelector(".np-sub").textContent = sub || " ";
    setImg(p.querySelector(".np-art img"), title ? url : null);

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

  const onVis = () => {
    if (document.visibilityState === "visible" && lib) { poll(); refreshLib(); }
  };
  document.addEventListener("visibilitychange", onVis);

  load();
  return () => {
    alive = false;
    clearTimeout(pollTimer);
    clearTimeout(libTimer);
    document.removeEventListener("visibilitychange", onVis);
  };
}

// ------------------------------------------------------------------- PIN

function renderPin() {
  applyTheme(null);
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
  applyTheme(null);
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
  s.people = s.people || [];
  const thisDeviceLinked = !!deviceToken();

  const el = document.createElement("div");
  el.className = "parent";
  el.innerHTML = `
    <header>
      <h1>⚙️ Eltern-Bereich</h1>
      <div class="row">
        <button class="btn secondary" data-act="update">⬇️ App aktualisieren</button>
        <button class="btn secondary" data-act="kids">Zur Musik 🎵</button>
      </div>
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
      <h2>Personen</h2>
      <p class="muted">Jede Person bekommt eine eigene Kachel mit ihren Playlisten. Leg die Playlist in Amazon Music an, füge sie in der Sonos-App über „Zu Sonos-Favoriten hinzufügen“ hinzu und hak sie hier bei der Person an. Sie erscheint dann nur noch in diesem Bereich.</p>
      <div data-people></div>
      <div class="row" style="margin-top:12px">
        <button class="btn secondary" data-act="addperson">➕ Person hinzufügen</button>
        <button class="btn secondary" data-act="refresh">🔄 Aktualisieren</button>
        <button class="btn" data-act="save">Speichern</button>
      </div>
    </section>

    <section class="card">
      <div class="row" style="justify-content:space-between">
        <h2 style="margin:0">Kacheln (Sonos-Favoriten)</h2>
        <button class="btn secondary" data-act="refresh">🔄 Aktualisieren</button>
      </div>
      <p class="muted">Angehakte Favoriten erscheinen als Kachel, neue Favoriten sind automatisch angehakt. Neue Hörspiele oder Alben aus Amazon Music fügst du in der Sonos-App über „Zu Sonos-Favoriten hinzufügen“ hinzu und tippst dann hier auf „Aktualisieren“.</p>
      <p class="muted"><b>Serien-Ordner:</b> Folgen derselben Serie landen automatisch zusammen in einem Ordner, den die Kinder aufklappen können. Erkannt wird das am gemeinsamen Namen (z. B. „Conni“) und am Interpreten, den die App sich beim ersten Abspielen einer Folge merkt (z. B. „Barbie“). Im Feld rechts kannst du selbst einen Ordner eintragen, „-“ heißt kein Ordner.</p>
      ${st.favorites.length ? st.favorites.map((f) => `
        <label class="check">
          <input type="checkbox" data-fav="${esc(f.id)}" ${s.hiddenFavoriteIds.includes(f.id) ? "" : "checked"}>
          ${f.imageUrl ? `<img src="${esc(f.imageUrl)}" alt="" referrerpolicy="no-referrer">` : '<span class="noimg">🎵</span>'}
          <span class="grow">${esc(f.name)}<br><span class="muted">${esc([f.service, f.learnedArtist ? `erkannt: ${f.learnedArtist}` : null].filter(Boolean).join(" · "))}</span></span>
          <input class="folder-input" data-folder="${esc(f.id)}" value="${esc((s.folders || {})[f.id] || "")}" placeholder="${esc(f.folder || "Ordner")}" maxlength="40" aria-label="Ordner">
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
    </section>
    <p class="version">Lottas Musik · Version ${APP_VERSION}${APP_BUILD.startsWith("__") ? "" : ` (${esc(APP_BUILD)})`}</p>`;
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
  if (showLists) showLists.onchange = () => { s.showPlaylists = showLists.checked; lists.hidden = !showLists.checked; drawPeople(); };

  // Personen: Änderungen landen in s.people und werden mit „Speichern“ übertragen.
  const peopleBox = q("[data-people]");
  let openPersonId = null;
  function drawPeople() {
    if (!peopleBox) return;
    const choices = [
      ...st.favorites.map((f) => ({ key: `favorite:${f.id}`, name: f.name, sub: f.service, img: f.imageUrl })),
      ...(s.showPlaylists ? st.playlists.map((p) => ({ key: `playlist:${p.id}`, name: p.name, sub: "Sonos-Playlist" })) : []),
    ];
    const countText = (p) => {
      const n = choices.filter((c) => p.items.includes(c.key)).length;
      return n ? `${n} ${n === 1 ? "Playlist" : "Playlisten"} zugeordnet` : "Playlisten auswählen";
    };
    peopleBox.innerHTML = s.people.length ? "" : '<p class="muted">Noch keine Person angelegt.</p>';
    s.people.forEach((p) => {
      const d = document.createElement("div");
      d.className = "person-edit";
      d.innerHTML = `
        <div class="row">
          <input class="emoji-input" data-p="emoji" value="${esc(p.emoji)}" placeholder="🙂" maxlength="16" aria-label="Emoji">
          <input class="textin" data-p="name" value="${esc(p.name)}" placeholder="Name" maxlength="30" aria-label="Name">
          <button class="btn danger" data-p="remove">Entfernen</button>
        </div>
        <details ${p.id === openPersonId ? "open" : ""}>
          <summary>${countText(p)}</summary>
          ${choices.map((c) => `
            <label class="check">
              <input type="checkbox" data-pick="${esc(c.key)}" ${p.items.includes(c.key) ? "checked" : ""}>
              ${c.img ? `<img src="${esc(c.img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="noimg">🎵</span>'}
              <span class="grow">${esc(c.name)}${c.sub ? `<br><span class="muted">${esc(c.sub)}</span>` : ""}</span>
            </label>`).join("") || '<p class="muted">Noch keine Sonos-Favoriten vorhanden.</p>'}
        </details>`;
      d.querySelector('[data-p="emoji"]').oninput = (e) => { p.emoji = e.target.value; };
      d.querySelector('[data-p="name"]').oninput = (e) => { p.name = e.target.value; };
      d.querySelector('[data-p="remove"]').onclick = (e) => {
        if (!confirmTwice(e.target)) return;
        s.people = s.people.filter((x) => x !== p);
        drawPeople();
      };
      d.querySelectorAll("[data-pick]").forEach((c) => {
        c.onchange = () => {
          const key = c.dataset.pick;
          p.items = p.items.filter((k) => k !== key);
          if (c.checked) {
            p.items.push(key);
            // Zugeordnete Musik muss freigegeben sein, sonst sehen die Kinder sie nicht
            const [type, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
            const box = [...el.querySelectorAll(type === "favorite" ? "[data-fav]" : "[data-list]")]
              .find((x) => (x.dataset.fav || x.dataset.list) === id);
            if (box) box.checked = true;
          }
          d.querySelector("summary").textContent = countText(p);
        };
      });
      peopleBox.append(d);
    });
  }
  drawPeople();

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
    if (act === "update") { b.textContent = "Lade neue Version …"; updateApp(); return; }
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
    if (act === "addperson") {
      openPersonId = `p${Date.now().toString(36)}`;
      s.people.push({ id: openPersonId, name: "", emoji: "", items: [] });
      drawPeople();
      peopleBox.lastElementChild.querySelector('[data-p="name"]').focus();
    }
    if (act === "save" || act === "refresh") {
      const unnamed = s.people.findIndex((p) => !p.name.trim());
      if (unnamed >= 0) {
        toast("Bitte der Person einen Namen geben");
        peopleBox.children[unnamed].querySelector('[data-p="name"]').focus();
        return;
      }
      s.folders = Object.fromEntries([...el.querySelectorAll("[data-folder]")].filter((i) => i.value.trim()).map((i) => [i.dataset.folder, i.value.trim()]));
      s.allowedPlayerIds = [...el.querySelectorAll("[data-room]")].filter((c) => c.checked).map((c) => c.dataset.room);
      s.roomEmojis = Object.fromEntries([...el.querySelectorAll("[data-emoji]")].filter((i) => i.value.trim()).map((i) => [i.dataset.emoji, i.value.trim()]));
      s.hiddenFavoriteIds = [...el.querySelectorAll("[data-fav]")].filter((c) => !c.checked).map((c) => c.dataset.fav);
      s.hiddenPlaylistIds = [...el.querySelectorAll("[data-list]")].filter((c) => !c.checked).map((c) => c.dataset.list);
      const hh = q('[data-act="hh"]');
      guard(async () => {
        await api("PUT", "/api/parent/settings", { ...s, householdId: hh ? hh.value : undefined }, parentToken());
        if (act === "refresh") { toast("Favoriten neu geladen 🔄"); return renderParent(); }
        toast("Gespeichert ✅");
        if (hh && hh.value !== st.householdId) renderParent();
      });
    }
  });
}

// Neueste Version laden: Service Worker und Cache leeren, dann frisch neu laden.
async function updateApp() {
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch { /* trotzdem neu laden */ }
  sessionStorage.setItem("justUpdated", "1");
  location.replace(`/?v=${Date.now()}#eltern`);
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
