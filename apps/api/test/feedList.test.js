import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore } from "@yuk/store";
import { createFeedList } from "../src/feedList.js";

const NOW = 1_800_000_000_000;
const LOAD = "Toshkentdan Samarqandga 20 tonna yuk bor, fura kerak. +998 90 000 00 01";

function setup() {
  const store = openStore({ file: ":memory:", now: () => NOW });
  let id = 0;
  const add = (source, text, ago = 60_000, extra = {}) =>
    store.addPost({ source, messageId: ++id, link: source.startsWith("@") ? `https://t.me/${source.slice(1)}/${id}` : null, text, postedAt: NOW - ago, ...extra });
  return { store, add, feed: createFeedList({ store, now: () => NOW }) };
}

const driver = (feed, extra = {}) => ({ chatId: 7, role: "haydovchi", plan: "free", profile: { feed }, ...extra });

test("lenta: botdagidek asl e'lonlar — so'nggi 10 daqiqa, quruq gap yo'q, eng yangisi birinchi", () => {
  const { add, feed } = setup();
  add("@yuk_aaa", LOAD, 20 * 60_000); // eski
  add("@yuk_aaa", "Assalomu alaykum hammaga", 60_000); // quruq gap
  add("@yuk_aaa", LOAD.replace("01", "02"), 120_000);
  add("@yuk_bbb", "Farg'onadan Toshkentga 5 tonna yuk bor, isuzu kerak. +998 90 000 00 03", 30_000);
  const out = feed.list(driver({ mode: "tezkor", sources: [] }));
  assert.equal(out.total, 2);
  assert.match(out.items[0].post.text, /Farg'onadan/);
  assert.equal(out.items[0].post.link, "https://t.me/yuk_bbb/4");
  assert.deepEqual(out.items[0].load.phones.length, 1);
  assert.equal(out.items[1].load.fromRegion, "toshkent_sh");
});

test("lenta: «📌 Mening guruhlarim», «📍 Qayerdan» filtri va yopiq guruh faqat Pro'ga", () => {
  const { add, feed } = setup();
  add("@yuk_aaa", LOAD, 60_000);
  add("@yuk_bbb", "Farg'onadan Toshkentga 5 tonna yuk bor, isuzu kerak. +998 90 000 00 03", 30_000);
  add("-1001", "Andijondan Toshkentga 10 tonna yuk bor. +998 90 000 00 04", 10_000);
  assert.deepEqual(feed.list(driver({ mode: "guruhlarim", sources: ["@yuk_bbb"] })).items.map((i) => i.post.source), ["@yuk_bbb"]);
  assert.deepEqual(feed.list(driver({ mode: "tezkor", sources: [], regions: ["toshkent_sh"] })).items.map((i) => i.post.source), ["@yuk_aaa"]);
  assert.deepEqual(feed.list(driver({ mode: "tezkor", sources: [] })).items.map((i) => i.post.source), ["@yuk_bbb", "@yuk_aaa"]);
  assert.deepEqual(feed.list(driver({ mode: "tezkor", sources: [] }, { plan: "pro" })).items.map((i) => i.post.source), ["@yuk_bbb", "@yuk_aaa"], "Pro — begona yopiq yo'q");
  assert.deepEqual(feed.list(driver({ mode: "tezkor", sources: [] }, { plan: "max" })).items.map((i) => i.post.source), ["-1001", "@yuk_bbb", "@yuk_aaa"]);
});

test("lenta: ilova pauzada — bo'sh, active: false; bot pauzasi lentaga ta'sir qilmaydi", () => {
  const { add, feed } = setup();
  add("@yuk_aaa", LOAD, 60_000);
  assert.equal(feed.list(driver({ mode: "tezkor", sources: [] }, { active: false })).total, 1, "bot pauzada — ilova lentasi ishlaydi");
  assert.deepEqual(feed.list(driver({ mode: "tezkor", sources: [] }, { appActive: false })), { minutes: 10, active: false, total: 0, items: [] });
  assert.equal(feed.list(driver({ mode: "tezkor", sources: [] })).active, true);
});

test("lenta (obunalar, 2026-11-27): ovozli e'lon — faqat Pro/Max; Pro — o'z yopiq guruhi ko'rinadi", () => {
  const { store, add, feed } = setup();
  add("@yuk_aaa", LOAD, 60_000);
  add("@yuk_bbb", "Farg'onadan Toshkentga 5 tonna yuk bor, isuzu kerak. +998 90 000 00 03", 30_000, { media: "voice" });
  store.addUserSource({ name: "-1001", chatId: 7, account: "u7-1" }); // 7 o'zi qo'shgan yopiq guruh
  add("-1001", "Andijondan Toshkentga 10 tonna yuk bor. +998 90 000 00 04", 10_000);
  const sources = (plan, chatId = 7) => feed.list(driver({ mode: "tezkor", sources: [] }, { plan, chatId })).items.map((i) => i.post.source);
  assert.deepEqual(sources("free"), ["@yuk_aaa"], "Free — ovozli ham, yopiq ham yo'q");
  assert.deepEqual(sources("pro"), ["-1001", "@yuk_bbb", "@yuk_aaa"], "Pro — ovozli va o'z yopig'i");
  assert.deepEqual(sources("pro", 8), ["@yuk_bbb", "@yuk_aaa"], "boshqa Pro — begona yopiq yo'q");
  assert.deepEqual(sources("max", 8), ["-1001", "@yuk_bbb", "@yuk_aaa"]);
});

test("lenta (2026-12-02): tahlil tayyor bo'lmasa so'rov vaqt chegarasida to'xtaydi — eng yangilari bilan (partial); fon tahlilidan keyin hammasi", async () => {
  const store = openStore({ file: ":memory:", now: () => NOW });
  for (let i = 1; i <= 6; i++) store.addPost({ source: "@yuk_aaa", messageId: i, link: null, text: LOAD.replace("01", `1${i}`), postedAt: NOW - i * 60_000 });
  // Soxta soat: har o'qishda 100 ms o'tadi → har bir tahlil «100 ms», chegara (150 ms) ikkinchi tahlildan keyin tugaydi
  let t = 0;
  const feed = createFeedList({ store, now: () => NOW, warm: false, minFresh: 1, clock: () => (t += 100) });
  const me = driver({ mode: "tezkor", sources: [] });
  const first = feed.list(me);
  assert.equal(first.partial, true);
  assert.equal(first.items.length, 2);
  assert.match(first.items[0].post.text, /11$/); // eng yangisi birinchi
  feed.warmUp(); // fon tahlili: bo'lak-bo'lak (soxta soatda har bo'lakda bitta e'lon), oralarida navbat boshqalarga
  await new Promise((resolve) => setTimeout(resolve, 150));
  const full = feed.list(me);
  assert.equal(full.partial, undefined);
  assert.equal(full.items.length, 6);
});

test("lenta: «📣 hamma xabarlar» — tanlangan guruhdagi quruq gap ham chiqadi, boshqa guruhdan hech narsa; obuna chegarasi", () => {
  const { add, feed } = setup();
  add("@yuk_aaa", "Assalomu alaykum hammaga", 60_000);
  add("@yuk_aaa", LOAD, 50_000);
  add("@yuk_bbb", LOAD.replace("01", "05"), 40_000);
  add("@yuk_ccc", "Bugun yo'l yopiq ekan", 30_000);
  const all = { mode: "guruh_hammasi", sources: ["@yuk_aaa", "@yuk_x1", "@yuk_x2", "@yuk_ccc"], regions: ["andijon"] };
  assert.deepEqual(feed.list(driver(all)).items.map((i) => i.post.text), [LOAD, "Assalomu alaykum hammaga"], "Free: faqat birinchi 3 ta guruh");
  assert.equal(feed.list(driver(all, { plan: "pro" })).total, 3, "Pro: 4-guruh ham");
});

test("lenta: obuna tezligi (2026-12-05) — Max darhol, Pro 10 soniyadan keyin, Free 20 soniyadan keyin", () => {
  const { add, feed } = setup();
  add("@yuk_aaa", LOAD, 5_000); // 5 soniya oldin chiqqan
  add("@yuk_aaa", LOAD.replace("01", "06"), 15_000);
  add("@yuk_aaa", LOAD.replace("01", "07"), 25_000);
  const count = (plan) => feed.list(driver({ mode: "tezkor", sources: [] }, { plan })).total;
  assert.deepEqual([count("max"), count("pro"), count("free")], [3, 2, 1]);
});

test("lenta: «Hamma guruhlar» + tanlangan guruhlar birga (2026-12-23)", () => {
  const { add, feed } = setup();
  add("@yuk_aaa", LOAD, 60_000);
  add("@yuk_aaa", "Assalomu alaykum hammaga", 50_000);
  add("-1001234567890", LOAD.replace("01", "04"), 40_000);
  add("-1001234567890", "Bugun yo'l yopiq ekan", 30_000);
  add("-1009876543210", LOAD.replace("01", "08"), 20_000);
  const got = (extra) => feed.list(driver({ mode: "tezkor", extra, sources: ["-1001234567890"], scopes: ["ochiq"] }, { plan: "max" })).items.map((i) => i.post.source).sort();
  assert.deepEqual(got("guruhlarim"), ["-1001234567890", "@yuk_aaa"], "ochiqlar + tanlangan yopiq; boshqa yopiq — yo'q");
  assert.deepEqual(got("guruh_hammasi"), ["-1001234567890", "-1001234567890", "@yuk_aaa"], "📣 — tanlangandan quruq gap ham, ochiqdan faqat yuk");
});

test("lenta: «Hamma guruhlar» ichida tanlangan turlar", () => {
  const { add, feed } = setup();
  add("@yuk_aaa", LOAD, 60_000);
  add("-1001", LOAD.replace("01", "04"), 40_000);
  const got = (plan, scopes) => feed.list(driver({ mode: "tezkor", sources: [], scopes }, { plan })).items.map((i) => i.post.source);
  assert.deepEqual(got("max", ["yopiq"]), ["-1001"]);
  assert.deepEqual(got("max", ["yopiq_ozim"]), []);
  assert.deepEqual(got("max", ["ochiq"]), ["@yuk_aaa"]);
  assert.deepEqual(got("free", ["yopiq"]), ["@yuk_aaa"]);
});
