const { test } = require("node:test");
const assert = require("node:assert");
const { assignFolders, buildLibrary, cleanPeople, pickImage } = require("../app");

test("Ordner aus gemeinsamem Namensanfang", () => {
  const items = [
    { id: "1", name: "Conni – Folge 1: Conni im Zoo" },
    { id: "2", name: "Conni - Folge 2" },
    { id: "3", name: "Bibi: Hexenschule" },
    { id: "4", name: "Kinderlieder" },
  ];
  const r = assignFolders(items, {});
  assert.deepEqual(r.map((i) => i.folder), ["Conni", "Conni", null, null]);
  const m = assignFolders(items, { 1: "-", 4: "Musik" });
  assert.deepEqual(m.map((i) => i.folder), [null, "Conni", null, "Musik"]);
});

test("Bildauswahl bevorzugt https, ignoriert lokale IPs", () => {
  assert.equal(pickImage(null, "http://192.168.1.5:1400/getaa?x", [{ url: "https://a/b.jpg" }]), "https://a/b.jpg");
  assert.equal(pickImage("http://m.media-amazon.com/x.jpg"), "https://m.media-amazon.com/x.jpg");
  assert.equal(pickImage("http://192.168.1.5:1400/getaa"), null);
  assert.equal(pickImage(undefined, []), null);
});

test("Serien aus Stichwort, gelerntem Interpret und Beschreibung", () => {
  const items = [
    { id: "c1", name: "10: Conni im Advent / Conni und der Nikolaus" },
    { id: "c2", name: "Conni und der Nikolaus / Conni im Schnee" },
    { id: "c3", name: "Conni und die große Eiszeit" },
    { id: "c4", name: "Conni und die Stecken-Ponys" },
    { id: "b1", name: "Folge 12: Meerjungfrauen" },
    { id: "b2", name: "Folge 23: Beste Freunde für immer" },
    { id: "b3", name: "Folge 25: Der Camping-Ausflug" },
    { id: "r1", name: "NDR 2 (Adult Contemporary)", description: "TuneIn Station" },
    { id: "x1", name: "Kinderlieder", description: "Album von Rolf Zuckowski" },
    { id: "x2", name: "Weihnachtsbäckerei", description: "Album von Rolf Zuckowski" },
  ];
  const learned = { b1: "Barbie", b2: "Barbie", b3: "Barbie" };
  const r = Object.fromEntries(assignFolders(items, {}, learned).map((i) => [i.id, i.folder]));
  assert.equal(r.c1, "Conni"); assert.equal(r.c4, "Conni");
  assert.equal(r.b1, "Barbie"); assert.equal(r.b3, "Barbie");
  assert.equal(r.r1, null);
  assert.equal(r.x1, "Rolf Zuckowski"); assert.equal(r.x2, "Rolf Zuckowski");
  // Dienst-Beschreibungen wie "Aus Amazon Music" bilden keinen Ordner
  const amz = items.map((i) => (i.id[0] === "c" || i.id[0] === "b" ? { ...i, description: "Aus Amazon Music" } : i));
  const r3 = Object.fromEntries(assignFolders(amz, {}, learned).map((i) => [i.id, i.folder]));
  assert.equal(r3.c1, "Conni"); assert.equal(r3.b1, "Barbie");
  // ohne gelernten Interpreten keine falsche "Folge"-Gruppe
  const r2 = Object.fromEntries(assignFolders(items, {}, {}).map((i) => [i.id, i.folder]));
  assert.equal(r2.b1, null);
});

test("Personen: Eingaben werden bereinigt", () => {
  const r = cleanPeople([
    { id: "a", name: "  Person A ", emoji: "🦊", items: ["favorite:1", "favorite:1", "quatsch", "playlist:9"] },
    { id: "a", name: "doppelt" },
    { id: "b", name: "   " },
    null,
  ]);
  assert.deepEqual(r, [{ id: "a", name: "Person A", emoji: "🦊", items: ["favorite:1", "playlist:9"] }]);
});

test("Personen: Einträge nur im eigenen Bereich, ohne Einfluss auf Serien-Ordner", () => {
  const items = ["Conni im Zoo", "Conni am See", "Partyhits Eins", "Partyhits Zwei"]
    .map((name, i) => ({ type: "favorite", id: String(i + 1), name }));
  const people = [
    { id: "a", name: "Person A", emoji: "", items: ["favorite:3", "favorite:weg"] },
    { id: "b", name: "Person B", emoji: "🐻", items: ["favorite:3"] },
    { id: "c", name: "Person C", emoji: "", items: ["favorite:weg"] },
  ];
  const r = buildLibrary(items, { people, folders: {} }, {});
  assert.deepEqual(r.items.map((i) => i.folder), ["Conni", "Conni", null, null]);
  assert.deepEqual(r.items.map((i) => i.people), [[], [], ["a", "b"], []]);
  assert.deepEqual(r.people, [{ id: "a", name: "Person A", emoji: null }, { id: "b", name: "Person B", emoji: "🐻" }]);
});
