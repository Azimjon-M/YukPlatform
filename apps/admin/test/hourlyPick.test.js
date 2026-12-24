import assert from "node:assert/strict";
import { test } from "node:test";
import { adFrom, adSummary, groupHealth, limitText, nextPick, pickList, reasonText, resultText, sendStatus, slowText } from "../src/hourlyPick.js";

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

test("kimdan olingan: guruh va yozgan odam", () => {
  assert.deepEqual(adFrom({ name: "Yuk", username: "yuk_a", sender: "vali" }), { text: "Yuk (@yuk_a) · yozgan: @vali", url: "https://t.me/yuk_a" });
  assert.deepEqual(adFrom({ username: "-1001" }), { text: "yopiq guruh", url: null });
  assert.equal(adFrom(null), null);
});

test("guruh tanlash oldingi tajribani ko'radi: rad etgani, pullik, o'chirgani va limit", () => {
  const now = 10 * 24 * 60 * 60 * 1000;
  const g = (name, o = {}) => ({ name, title: name, canSend: true, members: 1, ...o });
  const last = (state, note, at = now) => ({ sent: 1, failed: 0, gone: Number(state === "gone"), goneNote: state === "gone" ? note : null, last: { state, note, at } });
  const list = [g("@toza"), g("@pullik"), g("@ochirgan"), g("@taqiq"), g("@eski_taqiq"), g("@limit", { slowSec: 900 })];
  const results = { "@pullik": last("gone", "yozish pullik"), "@ochirgan": last("gone", null), "@taqiq": last("failed", "USER_BANNED_IN_CHANNEL"), "@eski_taqiq": last("failed", "USER_BANNED_IN_CHANNEL", 1) };
  assert.deepEqual(nextPick(list, new Set(), 10, results, now), ["@toza", "@eski_taqiq", "@limit", "@ochirgan"]);
  assert.deepEqual(pickList(list, { view: "blocked", results }).map((x) => x.name), ["@pullik", "@taqiq", "@eski_taqiq"]);
  assert.match(groupHealth(list[1], results["@pullik"]).text, /o'chirgan: yozish pullik/);
  assert.equal(groupHealth(list[5]).text, "limit: 15 daqiqada 1 ta xabar");
  assert.equal(limitText({ slowSec: 60 }, { id: "blocked" }), "limit: 1 daqiqada 1 ta xabar");
  assert.equal(resultText({ sent: 4, failed: 1, gone: 2 }), "4 ta yuborilgan, 1 ta rad etilgan, 2 tasi o'chirilgan");
  assert.equal(resultText({ sent: 0, failed: 5, gone: 0 }), "5 ta rad etilgan");
});
