import assert from "node:assert/strict";
import { test } from "node:test";
import { adFrom, adSummary, groupHealth, nextPick, pickList, reasonText, sendStatus, slowText } from "../src/hourlyPick.js";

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

test("tarix va guruh holati matnlari", () => {
  assert.match(sendStatus({ state: "sent", checkedAt: 1 }).text, /guruhda turibdi/);
  assert.match(sendStatus({ state: "sent" }).text, /hali tekshirilmagan/);
  assert.match(sendStatus({ state: "gone", note: "yozish pullik" }).text, /o'chirdi: yozish pullik/);
  assert.match(sendStatus({ state: "failed", note: "USER_BANNED_IN_CHANNEL" }).text, /yozdirmadi/);
  assert.equal(reasonText("boshqa sabab"), "boshqa sabab");
  assert.deepEqual([slowText(30), slowText(300), slowText(3600), slowText(0)], ["30 soniyada 1 ta xabar", "5 daqiqada 1 ta xabar", "1 soatda 1 ta xabar", null]);
  const refused = { last: { state: "failed", note: "USER_BANNED_IN_CHANNEL" } };
  const ids = [[{ canSend: true }], [{ canSend: true, slowSec: 60 }], [{ canSend: false }], [{ canSend: null }], [{ canSend: true }, refused]].map((a) => groupHealth(...a).id);
  assert.deepEqual(ids, ["ok", "slow", "blocked", "unknown", "blocked"]);
});

test("tarix qatori: e'lon bir qatorda, natija qisqa, turganlari tepada", () => {
  const g = (state, sentAt) => ({ name: `@${state}${sentAt ?? ""}`, state, sentAt });
  const s = adSummary({ text: "Toshkentdan\n\nNavoiyga\n10 t", groups: [g("failed"), g("gone", 1), g("sent", 9), g("sent", 5)] });
  assert.deepEqual([s.title, s.out.map((x) => x.name), s.rest.length, s.result.text], ["Toshkentdan Navoiyga 10 t", ["@sent5", "@sent9", "@gone1"], 1, "3 guruhga"]);
  assert.deepEqual([s.firstAt, s.lastAt], [1, 9]);
  const text = (...states) => adSummary({ text: "x", groups: states.map((x) => g(x)) }).result.text;
  assert.deepEqual([text("sent", "queued"), text("failed"), text("gone")], ["⏳ 1/2 guruh", "yuborilmadi", "o'chirilgan"]);
});

test("kimdan olingan: yuk beruvchi yoki guruh", () => {
  assert.deepEqual(adFrom({ type: "shipper", name: "Ali", username: "ali_1", id: 5 }), { text: "Yuk beruvchi: Ali (@ali_1)", url: "https://t.me/ali_1" });
  assert.deepEqual(adFrom({ type: "shipper", id: 5 }), { text: "Yuk beruvchi: ID 5", url: null });
  assert.equal(adFrom({ type: "group", name: "Yuk", username: "yuk_a", sender: "vali" }).text, "Guruh: Yuk (@yuk_a) · yozgan: @vali");
  assert.deepEqual(adFrom({ type: "group", username: "-1001" }), { text: "Guruh: yopiq guruh", url: null });
  assert.equal(adFrom(null), null);
});
