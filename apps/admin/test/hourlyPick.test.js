import assert from "node:assert/strict";
import { test } from "node:test";
import { nextPick, pickList } from "../src/hourlyPick.js";

const groups = [
  { name: "@a", title: "Тошкент юк", members: 10, lastSentAt: 5 },
  { name: "@b", title: "Buxoro", members: 30 },
  { name: "@c", title: "Navoiy", members: 20, lastSentAt: 3 },
  { name: "@d", title: "Yopiq", members: 99, canSend: false },
  { name: "-1001", title: "Shaxsiy", members: 50, closed: true },
];
test("guruh tanlash: qidiruv, bo'limlar va «boshqa N tasi»", () => {
  const names = (o) => pickList(groups, o).map((g) => g.name);
  assert.deepEqual(names({}), ["@d", "-1001", "@b", "@c", "@a"]);
  assert.deepEqual(names({ query: "toshkent" }), ["@a"]);
  assert.deepEqual(names({ view: "picked", picked: new Set(["@c"]) }), ["@c"]);
  assert.deepEqual([names({ view: "fresh" }), names({ view: "blocked" })], [["-1001", "@b"], ["@d"]]);
  assert.deepEqual(nextPick(groups, new Set(["@a"]), 10), ["@b", "@c"]);
  assert.deepEqual(nextPick(groups, new Set(), 1), ["@b"]);
});
