const { test } = require("node:test");
const assert = require("node:assert");
const { assignFolders, pickImage } = require("../app");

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
