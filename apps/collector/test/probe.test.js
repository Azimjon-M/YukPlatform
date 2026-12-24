// Foydalanuvchi qo'shgan guruhni ko'rib chiqish (probe.js) va collector'dagi navbati (live.js). Telegram'ga ulanmaydi.
// Telefon raqamlari soxta (+998 90 000 00 0X).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore } from "@yuk/store";
import { judgeProbe } from "../src/probe.js";
import { runLive } from "../src/live.js";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 10, 10, 7, 0);
const LOAD = (i) => `Toshkentdan Samarqandga ${10 + i} tonna un bor, tent kerak +998 90 000 00 0${i % 10}`;
const NOPHONE = (i) => `Toshkentdan Samarqandga ${10 + i} tonna un bor, tent kerak, aloqa saytimizda`;
const CHAT = (i) => `Assalomu alaykum hammaga, bugun ishlar qalay? ${i}`;
// Xabarlar ro'yxati: har biri minutesAgo daqiqa oldin yozilgan
const messages = (list) => list.map(([text, minutesAgo], i) => ({ id: 1000 + i, text, date: Math.floor((NOW - minutesAgo * MIN) / 1000) }));

test("judgeProbe: yuk e'lonlari bor — sinovga; suhbat guruhi, o'lik guruh, bo'sh guruh — rad", () => {
  const cargo = judgeProbe(messages([[LOAD(1), 600], [CHAT(1), 300], [LOAD(2), 120], [LOAD(3), 30], ["rasm", 10]]), { now: NOW });
  assert.equal(cargo.ok, true);
  assert.equal(cargo.note, "Oxirgi 5 ta xabaridan 3 tasi yuk e'loniga o'xshaydi");
  assert.deepEqual(cargo.stats, { messages: 5, texts: 4, loadLike: 3, withContact: 3, loadLikeDay: 3, lastAt: NOW - 10 * MIN, passenger: 0 });

  const chat = judgeProbe(messages([[CHAT(1), 50], [LOAD(1), 40], [CHAT(2), 30], [LOAD(2), 20]]), { now: NOW });
  assert.equal(chat.ok, false);
  assert.equal(chat.note, "Oxirgi 4 ta xabaridan faqat 2 tasi yuk e'loniga o'xshaydi");
  assert.equal(judgeProbe(messages([[CHAT(1), 5]]), { now: NOW }).note, "Oxirgi 1 ta xabaridan birortasi ham yuk e'loniga o'xshamaydi");

  const dead = judgeProbe(messages([[LOAD(1), 9 * DAY / MIN], [LOAD(2), 8 * DAY / MIN], [LOAD(3), 8 * DAY / MIN]]), { now: NOW });
  assert.equal(dead.ok, false);
  assert.match(dead.note, /^Guruhda 7 kundan beri xabar yo'q \(oxirgisi 02\.11\.2026 da\)$/);

  assert.deepEqual(judgeProbe([], { now: NOW }), {
    ok: false,
    note: "Guruhda birorta ham xabar topilmadi",
    stats: { messages: 0, texts: 0, loadLike: 0, withContact: 0, loadLikeDay: 0, lastAt: null },
  });
});

test("judgeProbe: aloqasiz yuk e'lonlari (telefon ham, lichka ham yo'q) sanalmaydi — bot ularni baribir yubormaydi", () => {
  const site = judgeProbe(messages([[NOPHONE(1), 40], [NOPHONE(2), 30], [NOPHONE(3), 20], [LOAD(1), 10]]), { now: NOW });
  assert.equal(site.ok, false);
  assert.equal(site.note, "Oxirgi 4 ta xabaridagi 4 ta yuk e'lonidan faqat 1 tasida telefon raqami yoki yozgan odamning lichkasi bor");
  assert.equal(site.stats.loadLike, 4);
  assert.equal(site.stats.withContact, 1);
  const none = judgeProbe(messages([[NOPHONE(1), 30], [NOPHONE(2), 20], [NOPHONE(3), 10]]), { now: NOW });
  assert.equal(none.note, "Oxirgi 3 ta xabaridagi 3 ta yuk e'lonining birortasida ham telefon raqami yoki yozgan odamning lichkasi yo'q");
  // Yozgan odamning username'i bor — lichkasiga yozsa bo'ladi
  const senders = messages([[NOPHONE(1), 30], [NOPHONE(2), 20], [NOPHONE(3), 10]]).map((m) => ({ ...m, sender: "ali_logist" }));
  assert.equal(judgeProbe(senders, { now: NOW }).ok, true);
  // REQUIRE_CONTACT=0 — avvalgidek
  assert.equal(judgeProbe(messages([[NOPHONE(1), 30], [NOPHONE(2), 20], [NOPHONE(3), 10]]), { now: NOW, requireContact: false }).ok, true);
});

// runLive soxta soat bilan (live.test.js dagidek): sleep vaqtni suradi, `minutes` o'tgach to'xtaydi
async function simulate({ clock, minutes, ...options }) {
  const controller = new AbortController();
  const end = clock.t + minutes * MIN;
  const logs = [];
  await runLive({
    log: (message) => logs.push(message),
    signal: controller.signal,
    now: () => clock.t,
    sleep: async (ms) => {
      clock.t += ms;
      if (clock.t >= end) controller.abort();
    },
    ...options,
  });
  return logs;
}

const liveList = (store) => () =>
  store
    .listSources()
    .filter((s) => s.enabled)
    .map((s) => ({ kind: "username", value: s.name.slice(1) }));

test("collector: foydalanuvchi qo'shgan guruh darhol ko'riladi — sinov boshlanadi, oxirgi 3 soat navbatga, keyin o'z navbati bilan", async () => {
  const clock = { t: NOW };
  const store = openStore({ file: ":memory:", now: () => clock.t });
  store.addUserSource({ name: "@Yangi_Yuk", chatId: 7, title: "Yangi yuk" });
  const history = messages([[LOAD(1), 5 * 60], [LOAD(2), 100], [CHAT(1), 50], [LOAD(3), 20]]);
  const calls = [];
  const reader = {
    async latestId() {
      return history.at(-1).id;
    },
    async since(source, minId, limit) {
      calls.push({ name: source.value, minId, limit });
      return history.filter((m) => m.id > minId);
    },
  };
  const logs = await simulate({ clock, minutes: 3, sources: liveList(store), reader, store });

  const row = store.findSource("@yangi_yuk");
  assert.equal(row.checkState, "trial");
  assert.equal(row.enabled, true);
  assert.equal(row.checkStats.probe.loadLike, 3);
  assert.equal(row.checkStats.probe.queued, 3, "5 soat oldingisi olinmadi: bot 3 soatdan eskisini baribir tashlaydi");
  assert.deepEqual(calls[0], { name: "Yangi_Yuk", minId: 0, limit: 50 });
  assert.equal(store.getCursor("@Yangi_Yuk"), history.at(-1).id);
  assert.deepEqual(store.takeNewPosts(10).map((p) => p.source), ["@Yangi_Yuk", "@Yangi_Yuk", "@Yangi_Yuk"]);
  assert.ok(calls.slice(1).every((c) => c.minId === history.at(-1).id), "keyin — faqat yangi xabarlar");
  assert.ok(calls.length >= 3, `sinovdagi guruh so'rab turiladi (${calls.length})`);
  assert.ok(logs.some((l) => l.startsWith("@Yangi_Yuk: foydalanuvchi qo'shgan guruh sinovga olindi — Oxirgi 4 ta xabaridan 3 tasi")));
});

test("collector: yuk e'loni yo'q guruh rad etiladi va o'qilmaydi; topilmagan guruh — darhol rad; boshqa xato — qayta urinadi", async () => {
  const clock = { t: NOW };
  const store = openStore({ file: ":memory:", now: () => clock.t });
  store.addUserSource({ name: "@suhbat", chatId: 7 });
  store.addUserSource({ name: "@yoq_guruh", chatId: 7 });
  store.addUserSource({ name: "@sekin", chatId: 8 });
  const chats = messages([[CHAT(1), 30], [CHAT(2), 20]]);
  const tries = { sekin: 0, suhbat: 0 };
  const reader = {
    async latestId() {
      return null;
    },
    async since(source) {
      if (source.value === "yoq_guruh") throw Object.assign(new Error("No user has \"yoq_guruh\" as username"), { errorMessage: "USERNAME_NOT_OCCUPIED" });
      tries[source.value]++;
      if (source.value === "sekin" && tries.sekin < 3) throw new Error("Timeout");
      return source.value === "sekin" ? messages([[LOAD(1), 10], [LOAD(2), 9], [LOAD(3), 8]]) : chats;
    },
  };
  await simulate({ clock, minutes: 6, sources: liveList(store), reader, store });

  assert.equal(store.findSource("@suhbat").checkState, "failed");
  assert.equal(store.findSource("@suhbat").checkNote, "Oxirgi 2 ta xabaridan birortasi ham yuk e'loniga o'xshamaydi");
  assert.equal(tries.suhbat, 1, "rad etilgan guruh boshqa o'qilmaydi");
  assert.equal(store.findSource("@yoq_guruh").checkState, "failed");
  assert.match(store.findSource("@yoq_guruh").checkNote, /topilmadi/);
  assert.equal(store.findSource("@sekin").checkState, "trial", "ikki marta xato, uchinchisida o'qildi (1 va 2 daqiqadan keyin)");
  assert.deepEqual(store.takeNewPosts(10).length, 3);
});

// --- Akkaunt guruhlarini tekshirish «🔎 Auto scan» (live.js scanNext, 2026-11-13) ---
test("Auto scan: bosilmaguncha hech narsa tekshirilmaydi; bosilgach «➕ Guruh qo'shish» tekshiruvidan o'tgan ochig'i sinovga, yopig'i — sinovsiz doimiy (shu akkaunt bilan), egasiga xabar yo'q", async () => {
  const clock = { t: NOW };
  const store = openStore({ file: ":memory:", now: () => clock.t });
  store.setTgAccountOwner("ufk-1", 560);
  store.saveTgAccount("ufk-1", { userId: "90", status: "ok" });
  store.setTgDialogs("ufk-1", [
    { id: "-1001", title: "Yopiq yuklar", username: null, type: "guruh", members: 900 },
    { id: "-1002", title: "Ochiq yuklar", username: "Ochiq_Yuk", type: "kanal", members: 500 },
    { id: "-1003", title: "Oila", username: null, type: "guruh", members: 12 },
    { id: "-1004", title: "Yuk Ekspert", username: "Yuk_Ekspert", type: "kanal", members: 50 },
  ]);
  const loads = messages([[LOAD(1), 120], [LOAD(2), 60], [LOAD(3), 30], [CHAT(1), 10]]);
  const reads = [];
  const reader = {
    async latestId() {
      return null;
    },
    async since(source, minId, limit) {
      reads.push([source.kind, source.value, minId, limit]);
      return source.value === "-1003" ? messages([[CHAT(1), 30], [CHAT(2), 20]]) : loads;
    },
  };
  const run = (minutes) => simulate({ clock, minutes, sources: () => [], reader, store, scan: "ufk-1", scanExclude: ["@Yuk_Ekspert"] });
  await run(3);
  assert.deepEqual(reads, [], "so'rovsiz — tekshirilmaydi");
  assert.equal(store.dialogScanSummary("ufk-1").pending, 0);

  store.requestAccountScan("ufk-1");
  assert.equal(store.dialogScanSummary("ufk-1").pending, 4);
  const logs = await run(3);
  // Uchala guruh 30 soniyada bittadan, a'zolar ko'pidan boshlab; o'zimizning kanal — tegilmadi
  assert.deepEqual(reads.map((r) => r.slice(0, 2)), [["id", "-1001"], ["id", "-1002"], ["id", "-1003"]]);
  // Yopiq guruh (username'siz) — 100 ta xabar (judgeClosed), ochig'i — 50 ta
  assert.deepEqual(reads.map((r) => [r[2], r[3]]), [[0, 100], [0, 50], [0, 100]]);
  const closed = store.findSource("-1001");
  assert.deepEqual([closed.checkState, closed.enabled, closed.addedBy, closed.title], ["ok", true, 560, "Yopiq yuklar"], "yopiq — sinovsiz, darhol doimiy");
  assert.equal(store.listSources().find((s) => s.name === "-1001").account, "ufk-1", "yopig'ini shu akkaunt o'qiydi");
  const open = store.findSource("@ochiq_yuk");
  assert.deepEqual([open.checkState, open.chatType], ["trial", "channel"]);
  assert.equal(store.listSources().find((s) => s.name === "@Ochiq_Yuk").account, null, "ochig'ini asosiy akkaunt o'qiydi");
  assert.equal(store.findSource("-1003"), null, "suhbat guruhi manbaga olinmadi");
  // Birinchi guruhning oxirgi 3 soatdagi 4 ta xabari navbatga; ikkinchisida matnlar aynan o'sha — takror (AI'ga bormaydi)
  assert.deepEqual(store.takeNewPosts(20).map((p) => p.source), ["-1001", "-1001", "-1001", "-1001"]);
  // Egasiga hech qanday xabar: na har guruh uchun (sourceNotices), na umumiy (bot_notices)
  assert.deepEqual(store.sourceNotices(), []);
  assert.deepEqual(store.takeBotNotices(), []);
  const summary = store.dialogScanSummary("ufk-1");
  assert.equal(summary.running, false, "navbat tugadi — so'rov o'chdi");
  assert.equal(summary.doneAt != null, true);
  assert.deepEqual([summary.checked, summary.pending, summary.rejected, summary.trial, summary.ok], [3, 0, 1, 1, 1]);
  assert.ok(logs.some((l) => l.includes("«Yopiq yuklar»: akkaunt guruhi tekshirildi — -1001 darhol qo'shildi (yopiq)")));
  assert.ok(logs.some((l) => l.startsWith("Auto scan tugadi: shu safar 2 ta yuk guruhi topildi; jami 2 ta yuk guruhi kuzatuvda")));

  // Keyin o'z-o'zidan qayta tekshirilmaydi; yana bosilsa ham (2026-11-20) — faqat YANGI guruh tekshiriladi: bizdagi manba
  // ham, avval rad etilgani ham, boshqa akkaunt orqali tekshirilgani ham o'tkazib yuboriladi
  await run(3);
  assert.equal(reads.length, 3);
  store.finishDialogScan("-1006", { account: "ufk-2", state: "rejected", note: "boshqa akkaunt bilan tekshirilgan" });
  store.addSource("@Bizda_Bor"); // bizda allaqachon manba (qo'lda qo'shilgan)
  store.setTgDialogs("ufk-1", [
    ...store.tgDialogs({ account: "ufk-1" }).map((d) => ({ id: d.peerId, title: d.title, username: d.username, type: d.type, members: d.members })),
    { id: "-1005", title: "Yangi yuklar", username: null, type: "guruh", members: 300 },
    { id: "-1006", title: "Boshqasida tekshirilgan", username: null, type: "guruh", members: 200 },
    { id: "-1007", title: "Bizda bor", username: "bizda_bor", type: "guruh", members: 100 },
  ]);
  store.requestAccountScan("ufk-1");
  assert.equal(store.dialogScanSummary("ufk-1").pending, 1);
  await run(2);
  assert.deepEqual(reads.slice(3).map((r) => r[1]), ["-1005"]);
  assert.equal(store.dialogScanSummary("ufk-1").running, false);

  // Rad etilgani 7 kundan keyin qayta ko'riladi (keyin e'lon tusha boshlagan bo'lishi mumkin)
  clock.t += 8 * 24 * 60 * 60 * 1000;
  store.requestAccountScan("ufk-1");
  await run(3);
  assert.deepEqual(reads.slice(4).map((r) => r[1]).sort(), ["-1003", "-1006"]);
});

test("yopiq guruh («➕ Guruh qo'shish»): foydalanuvchi akkaunti id bo'yicha tekshiradi; taklif havolasini ham shu akkaunt aniqlaydi", async () => {
  const clock = { t: NOW };
  const store = openStore({ file: ":memory:", now: () => clock.t });
  store.addUserSource({ name: "-1001234567", chatId: 560, title: "Yopiq", account: "ufk-1" });
  store.addUserSource({ name: "@ochiq", chatId: 560 });
  const invite = store.addInviteCheck({ chatId: 560, hash: "AbCdEf123", accounts: ["ufk-1"] });
  const missing = store.addInviteCheck({ chatId: 560, hash: "Yoq00000", accounts: ["ufk-1"] });
  const reads = [];
  const reader = {
    async latestId() {
      return null;
    },
    async since(source) {
      reads.push([source.kind, source.value]);
      return messages([[LOAD(1), 30], [LOAD(2), 20], [LOAD(3), 10]]);
    },
    async checkInvite(hash) {
      if (hash === "Yoq00000") throw Object.assign(new Error("INVITE_HASH_EXPIRED"), { errorMessage: "INVITE_HASH_EXPIRED" });
      return { member: true, peerId: "-1009999", title: "Taklifdagi", chatType: "group", members: 40 };
    },
  };
  await simulate({ clock, minutes: 2, sources: () => [], reader, store, scan: "ufk-1", probeAccount: "ufk-1" });
  assert.deepEqual(reads, [["id", "-1001234567"]], "faqat o'ziga biriktirilgan yopiq guruh; ochig'ini asosiy tekshiradi");
  assert.equal(store.findSource("-1001234567").checkState, "ok", "yuk guruhi bo'lgan yopiq guruh — sinovsiz doimiy");
  assert.equal(store.findSource("@ochiq").checkState, "probe");
  const results = store.inviteResults();
  assert.deepEqual(
    results.map((r) => [r.id, r.state, r.peerId, r.account, r.title]),
    [
      [invite, "found", "-1009999", "ufk-1", "Taklifdagi"],
      [missing, "invalid", null, null, null],
    ],
  );
});

test("yopiq guruh: gap-so'z orasidagi e'lonlar ham, nomi ham hisobga olinadi; jimlik rad sababi emas", async () => {
  const { judgeClosed } = await import("../src/probe.js");
  const NOW = Date.UTC(2026, 10, 16, 12);
  const msg = (text, daysAgo = 0, sender = null) => ({ id: Math.random(), text, date: (NOW - daysAgo * 86_400_000) / 1000, sender });
  const chat = Array.from({ length: 40 }, (_, i) => msg(`Assalomu alaykum, qalaysizlar aka-ukalar ${i}`));
  const load = msg("Toshkentdan Samarqandga 10 tonna un bor, isuzu kerak", 0, { username: "ali_yuk" });
  const load2 = msg("Farg'onadan Andijonga 3 tonna sement bor, labo kerak", 0, { username: "vali" });

  // Gap ko'p, orada 2 ta e'lon (telefonsiz — yozgan odamning lichkasi) → yuk guruhi
  assert.equal(judgeClosed([...chat, load, load2], { now: NOW, title: "Do'stlar" }).ok, true);
  // 1 ta e'lon + nomida «ISUZU» → yuk guruhi
  assert.equal(judgeClosed([...chat, load], { now: NOW, title: "Кукон ISUZU ва KIA юк ташиш" }).ok, true);
  // 1 ta e'lon, nomida ham, gapda ham yuk yo'q → yo'q
  assert.equal(judgeClosed([...chat, load], { now: NOW, title: "Qarindoshlar" }).ok, false);
  // E'lon yo'q, lekin haydovchilar ish haqida gaplashadi va nomi yuk guruhi → ha
  const talk = Array.from({ length: 6 }, (_, i) => msg(`Ertaga fura bo'shaydi, zagruzka bormi ${i}`));
  assert.equal(judgeClosed([...chat, ...talk], { now: NOW, title: "Хундай Кия Спринтир Шафёлар Группаси" }).ok, true);
  // Oddiy oilaviy guruh → yo'q
  assert.equal(judgeClosed(chat, { now: NOW, title: "Oilam" }).ok, false);
  // Qishloq/mahalla guruhi (2026-11-27, «Tuvadoq MFY»): 1 ta e'lon + «yuk», «mashina» so'zli gaplar — yuk guruhi emas
  const village = Array.from({ length: 94 }, (_, i) => msg(`Mahallamizda bugun yig'ilish bo'ladi, hamma kelsin ${i}`));
  const villageTalk = Array.from({ length: 5 }, (_, i) => msg(`Kimda mashina bor, yuk olib kelish kerak edi ${i}`));
  assert.equal(judgeClosed([...village, ...villageTalk, load], { now: NOW, title: "TUVADOQ_MFY 2026" }).ok, false);
  // 3 ta e'lon, lekin 87 ta gapning ichida (3%) — yo'q; 5 ta e'lon — ha
  const many = Array.from({ length: 84 }, (_, i) => msg(`Tug'ilgan kuning bilan, baxtli bo'l ukajon ${i}`));
  assert.equal(judgeClosed([...many, load, load2, load], { now: NOW, title: "( O'rinovlar )" }).ok, false);
  assert.equal(judgeClosed([...many, load, load2, load, load2, load], { now: NOW, title: "( O'rinovlar )" }).ok, true);
  // 20 kun jim, lekin e'lonlari bor → baribir qo'shiladi (izohda jimligi aytiladi)
  const old = judgeClosed([msg("Toshkentdan Buxoroga 20 tonna yuk bor fura kerak +998901112233", 20), msg("Namangandan Toshkentga 5 tonna olma bor isuzu kerak +998901112234", 20)], {
    now: NOW,
    title: "Bogdod 952 tentofka",
  });
  assert.equal(old.ok, true);
  assert.match(old.note, /jim/);
  // Taksi guruhi — yo'lovchi e'loni yukka o'xshasa ham, 2 tasi yetmaydi
  const taxi = [msg("Toshkentdan Bog'dodga 2 kishi bor +998901112235"), msg("Bog'doddan Toshkentga pochta bor +998901112236")];
  assert.equal(judgeClosed(taxi, { now: NOW, title: "Toshkent Bog'dod Taksi" }).ok, false);
  assert.equal(judgeClosed([], { now: NOW, title: "ISUZU" }).ok, false);
  // Yopiq kanal (gap-so'z yo'q): yangiliklar orasida 5 ta yuk e'loni — yuk kanali emas; e'lonlar asosiy bo'lsa — ha
  const news = Array.from({ length: 95 }, (_, i) => msg(`Viloyatda bugun yangi maktab ochildi, hokim tabrikladi ${i}`));
  const fiveLoads = Array.from({ length: 5 }, (_, i) => msg(`Termizdan Toshkentga ${i + 5} tonna yuk bor, fura kerak +99890111223${i}`));
  assert.equal(judgeClosed([...news, ...fiveLoads], { now: NOW, title: "Surxondaryoliklar.Uz | Расмий", channel: true }).ok, false);
  assert.equal(judgeClosed([...news.slice(0, 10), ...fiveLoads], { now: NOW, title: "Yuk e'lonlari", channel: true }).ok, true);
});

test("yopiq guruh nomi kirillchada: «Кия» so'z sifatida topiladi, «Кияли» — yo'q", async () => {
  const { judgeClosed } = await import("../src/probe.js");
  const now = Date.UTC(2026, 10, 16, 12);
  const one = [{ id: 1, text: "Салом", date: now / 1000 }];
  assert.equal(judgeClosed(one, { now, title: "Кия шофёрлар" }).stats.titleHit, true);
  assert.equal(judgeClosed(one, { now, title: "КИЯ" }).stats.titleHit, true);
  assert.equal(judgeClosed(one, { now, title: "Кияли дўстлар" }).stats.titleHit, false);
  assert.equal(judgeClosed(one, { now, title: "Юк ташиш хизмати" }).stats.titleHit, true);
});

test("ochiq taksi guruhi (2026-11-27): nomida taksi yoki e'lonlarning yarmi yo'lovchi/pochta — rad; bitta taksichining takrori yuk guruhini yiqitmaydi", () => {
  const now = 1_800_000_000_000;
  const msg = (text, i) => ({ id: i, text, date: Math.floor(now / 1000) - i * 60, sender: null });
  const taxi = Array.from({ length: 6 }, (_, i) => msg(`Jizzaxdan Toshkentga ${i + 1} ta bo'sh joy, pochta olamiz +998901234${String(i).padStart(3, "0")}`, i));
  const verdict = judgeProbe(taxi, { now, title: "Toshkent navoiy" });
  assert.equal(verdict.ok, false);
  assert.match(verdict.note, /Taksi guruhiga o'xshaydi/);
  const cargo = Array.from({ length: 6 }, (_, i) => msg(`Andijondan Toshkentga ${10 + i} tonna un bor, isuzu kerak +998901234${String(i).padStart(3, "0")}`, i));
  assert.equal(judgeProbe(cargo, { now, title: "Samarqand Toshkent Taxi" }).ok, false, "nomida taksi");
  const spammed = [...cargo, ...Array.from({ length: 10 }, (_, i) => msg("QARSHIDAN TOSHKENTGA +998700590089 ODAM OLAMIZ POCHTA OLAMIZ", 20 + i))];
  assert.equal(judgeProbe(spammed, { now, title: "" }).ok, true, "bir xil taksi e'loni bir marta sanaladi");
});

test("collector: qidiruvdan ommaviy qo'shilgan nomzodlar — kuniga cheklangan sonda, orasi 10 daqiqa; odam qo'shgani navbatsiz", async () => {
  const clock = { t: NOW };
  const store = openStore({ file: ":memory:", now: () => clock.t });
  for (let i = 1; i <= 5; i++) store.addUserSource({ name: `@nomzod_${i}`, chatId: null, note: "qidiruvdan topildi (11.12)" });
  const history = messages([[LOAD(1), 100], [LOAD(2), 50], [LOAD(3), 20]]);
  const calls = [];
  const reader = {
    async latestId() {
      return history.at(-1).id;
    },
    async since(source, minId) {
      if (minId === 0) calls.push({ name: source.value, at: clock.t });
      return history.filter((m) => m.id > minId);
    },
  };
  const options = { sources: liveList(store), reader, store, bulkProbesPerDay: 3, bulkJoins: false, bulkProbeGapMs: 10 * MIN };
  await simulate({ clock, minutes: 5, ...options });
  assert.deepEqual(calls.map((c) => c.name), ["nomzod_1"], "5 daqiqada faqat bittasi: orasi 10 daqiqa");

  // Odam qo'shgani yuzta nomzod ortida kutmaydi
  store.addUserSource({ name: "@odam_qoshdi", chatId: 7 });
  await simulate({ clock, minutes: 2, ...options });
  assert.equal(calls.at(-1).name, "odam_qoshdi");
  assert.equal(store.findSource("@odam_qoshdi").checkState, "trial");

  // Qayta yoqilish (yangi runLive) hisobni nolga tushirmaydi: 24 soatda jami 3 ta
  await simulate({ clock, minutes: 120, ...options });
  const bulk = () => calls.filter((c) => c.name.startsWith("nomzod_"));
  assert.equal(bulk().length, 3);
  assert.ok(bulk()[1].at - bulk()[0].at >= 10 * MIN);
  assert.equal(store.sourcesToProbe().length, 2, "qolgan ikkitasi navbatda");
  // Ertasiga — qolganlari
  clock.t += DAY;
  await simulate({ clock, minutes: 30, ...options });
  assert.equal(bulk().length, 5);
  assert.equal(store.sourcesToProbe().length, 0);
});

test("collector: qidiruvdan topilgan nomzod — o'quvchi akkaunt avval a'zo bo'ladi, keyin o'zi tekshiradi; kuniga chegara; asosiy manzil so'ramaydi", async () => {
  const clock = { t: NOW };
  const store = openStore({ file: ":memory:", now: () => clock.t });
  for (const n of ["a_yuk", "b_suhbat", "c_yuk", "d_tola"]) store.addUserSource({ name: `@${n}`, chatId: null, note: "qidiruvdan topildi (11.12)" });
  const cargo = messages([[LOAD(1), 100], [LOAD(2), 50], [LOAD(3), 20]]);
  const talk = messages([[CHAT(1), 30], [CHAT(2), 20]]);
  const made = (account) => {
    const joins = [];
    const reads = [];
    return {
      joins,
      reads,
      reader: {
        async latestId() {
          return cargo.at(-1).id;
        },
        async join(source) {
          joins.push(source.value);
          if (source.value === "d_tola") throw Object.assign(new Error("CHANNELS_TOO_MUCH"), { errorMessage: "CHANNELS_TOO_MUCH" });
          return "joined";
        },
        async mute() {},
        async since(source, minId) {
          if (minId === 0) reads.push(source.value);
          return (source.value === "b_suhbat" ? talk : cargo).filter((m) => m.id > minId);
        },
      },
    };
  };
  // Asosiy akkaunt (probe: ochiq guruhlar) nomzodlarga tegmaydi
  const main = made("asosiy");
  await simulate({ clock, minutes: 5, sources: () => [], reader: main.reader, store, probeAccount: null, bulkJoins: false });
  assert.deepEqual(main.reads, []);

  const sarvar = made("sarvar");
  const options = { sources: () => [], store, probeAccount: "sarvar", readerJoins: "sarvar", coverJoins: true, readers: ["asosiy", "sarvar"], joinsPerDay: 3 };
  const logs = await simulate({ clock, minutes: 30, reader: sarvar.reader, ...options });
  // 5 daqiqada bittadan: a, b, c; d — akkaunt chegarasi (hisobga kirmaydi, nomzod navbatda qoladi)
  assert.deepEqual(sarvar.joins.slice(0, 3), ["a_yuk", "b_suhbat", "c_yuk"]);
  assert.equal(store.findSource("@a_yuk").checkState, "trial");
  assert.equal(store.findSource("@a_yuk").enabled, true);
  assert.equal(store.findSource("@b_suhbat").checkState, "failed");
  assert.equal(store.findSource("@c_yuk").checkState, "trial");
  assert.equal(store.findSource("@d_tola").checkState, "probe", "kunlik chegara (3) — to'rtinchisi kutadi");
  assert.equal(store.readerJoinsSince("sarvar", 0), 3);
  assert.ok(logs.some((l) => /@a_yuk: qidiruvdan topilgan guruh — akkaunt a'zo bo'ldi.*sinovga olindi/.test(l)));

  // Ertasiga: akkaunt guruhlar chegarasiga yetdi — nomzod rad etilmaydi, boshqa akkaunt oladi
  clock.t += DAY;
  await simulate({ clock, minutes: 15, reader: sarvar.reader, ...options });
  assert.equal(store.findSource("@d_tola").checkState, "probe");
  const ummu = made("ummu");
  ummu.reader.join = async (source) => (ummu.joins.push(source.value), "joined");
  await simulate({ clock, minutes: 15, reader: ummu.reader, ...options, probeAccount: "ummu", readerJoins: "ummu" });
  assert.deepEqual(ummu.joins, ["d_tola"]);
  assert.equal(store.findSource("@d_tola").checkState, "trial");
  store.close();
});

// 2026-12-11 (Azimjon: «Rus tilida ham chek qiladigan algoritmimizni upgrade qil»)
test("rus tilidagi yuk guruhi: telefonsiz, aloqa — yozgan odamning lichkasi; ish reklamasi va bo'sh mashina guruhi — rad", async () => {
  const { judgeProbe } = await import("../src/probe.js");
  const now = 1_800_000_000_000;
  const msg = (text, i, sender = `logist${i}`) => ({ id: i, text, date: Math.floor(now / 1000) - i * 60, sender });
  const loads = [
    "Владимир-Ташкент груз готов нужен Тент/реф",
    "🚛 ХАНТЫ-МАНСИЙСК → ТАШКЕНТ\n📦 Груз: пиломатериал\n🚚 Требуется: 3 тентованные машины",
    "Ташкент - Петропавловск Груз готов 7 тонна Тент нужен",
    "Крымск - Фергана Бутылка 20-21 тонна Груз готов Нужно 2 авто",
    "Андижан - Иваново нужен 1 стандартн тент, груз готов",
    "Москва - ташкент Реф 22 тон Оплата нал",
  ].map((text, i) => msg(text, i));
  const verdict = judgeProbe(loads, { now, title: "Грузы Россия — Узбекистан" });
  assert.equal(verdict.ok, true, verdict.note);
  assert.equal(verdict.stats.loadLike, 6);
  const jobs = [
    "Срочно нужны люди для выгрузки фуры даю 7000",
    "Требуются грузчики на овощной склад в Ташкенте. Оплата 3500 наличными каждый день",
    "Ищем водителей для перевозки грузов на постоянную работу из Узбекистана в страны СНГ",
    "На автомойку нужны сотрудники, смена 6500руб",
    "ТРЕБУЕТСЯ МЕНЕДЖЕР ПО РАБОТЕ С КЛИЕНТАМИ Заработная плата от 100 000 ₽ Опыт работы не требуется",
  ].map((text, i) => msg(text, i));
  assert.equal(judgeProbe(jobs, { now, title: "Логистика" }).ok, false);
  // ruscha taksi guruhi: «беру пассажиров и посылки»
  const taxi = Array.from({ length: 5 }, (_, i) => msg(`Москва - Ташкент выезд ${10 + i}.12, беру пассажиров и посылки, есть ${i + 1} места +998 90 000 00 0${i}`, i));
  assert.match(judgeProbe(taxi, { now, title: "Москва Ташкент" }).note, /Taksi guruhiga o'xshaydi/);
});

test("collector: egasi nomzod guruhga qo'lda a'zo bo'lgan — a'zo bo'lish so'rovisiz va kunlik limitsiz darhol tekshiriladi", async () => {
  const clock = { t: NOW };
  const store = openStore({ file: ":memory:", now: () => clock.t });
  for (const n of ["a_yuk", "b_yuk", "c_yuk"]) store.addUserSource({ name: `@${n}`, chatId: null, note: "qidiruvdan topildi (11.12)" });
  // Egasi ikkitasiga o'zi qo'shildi (akkaunt guruhlari ro'yxatida bor)
  store.setTgDialogs("asosiy", [
    { id: "-1001", title: "A yuk", username: "A_Yuk", type: "guruh", members: 100 },
    { id: "-1002", title: "B yuk", username: "b_yuk", type: "guruh", members: 100 },
  ]);
  const cargo = messages([[LOAD(1), 100], [LOAD(2), 50], [LOAD(3), 20]]);
  const joins = [];
  const reads = [];
  const reader = {
    async latestId() {
      return cargo.at(-1).id;
    },
    async join(source) {
      joins.push(source.value);
      return "joined";
    },
    async mute() {},
    async since(source, minId) {
      if (minId === 0) reads.push(source.value);
      return cargo.filter((m) => m.id > minId);
    },
  };
  // Kunlik limit 0 — o'zi hech qaysi guruhga qo'shila olmaydi
  const logs = await simulate({ clock, minutes: 4, sources: () => [], reader, store, probeAccount: null, readerJoins: "asosiy", readers: ["asosiy"], joinsPerDay: 0 });
  assert.deepEqual(joins, []);
  assert.deepEqual(reads.sort(), ["a_yuk", "b_yuk"]);
  assert.equal(store.findSource("@a_yuk").checkState, "trial");
  assert.equal(store.findSource("@b_yuk").checkState, "trial");
  assert.equal(store.findSource("@c_yuk").checkState, "probe", "a'zo bo'linmagan — navbatda qoladi");
  assert.equal(store.readerJoinsSince("asosiy", 0), 0, "kunlik limitga kirmaydi");
  assert.ok(logs.some((l) => /@a_yuk: qidiruvdan topilgan guruh — akkaunt allaqachon a'zo \(qo'lda qo'shilgan\).*sinovga olindi/.test(l)));
  assert.ok(store.dialogsRefreshRequest() != null, "navbat bo'sh emas — ro'yxat yangilanishi so'raladi");
  store.close();
});

test("tarqatuvchi akkaunt: e'lon guruhlariga sekin qo'shiladi va yozadi; Telegram spam desa — tarqatish davom etadi, faqat qo'shilish bir sutka kutadi", async () => {
  const clock = { t: NOW };
  const store = openStore({ file: ":memory:", now: () => clock.t });
  store.saveTgAccount("sarvar", { userId: "9", status: "ok" });
  store.setShareSettings({ enabled: true, maxDelaySec: 0, delaySec: 0, gapSec: 20, defaultGapMin: 1 });
  for (const name of ["@azo_bir", "@azo_ikki", "@begona_a", "@begona_b"]) store.saveShareTarget("sarvar", name, { enabled: true });
  store.setShareAccount("sarvar", true);
  store.setTgDialogs("sarvar", ["azo_bir", "azo_ikki"].map((username, i) => ({ id: `-100${i}`, title: username, username, type: "guruh" })));
  const members = new Set(["azo_bir", "azo_ikki"]);
  const joins = [];
  const sent = [];
  let spam = false;
  const reader = {
    async latestId() { return 1; },
    async since() { return []; },
    async mute() {},
    async join(source) { joins.push(source.value); members.add(source.value); return "joined"; },
    async chatInfo(source) { return { canSend: members.has(source.value), note: members.has(source.value) ? null : "akkaunt bu guruhga a'zo emas" }; },
    async sendText(source) {
      sent.push(source.value);
      if (spam) throw Object.assign(new Error("PEER_FLOOD"), { errorMessage: "PEER_FLOOD" });
      return sent.length;
    },
  };
  const options = { sources: () => [], reader, store, probeAccount: null, readerJoins: "sarvar", shareAccount: "sarvar", readers: ["asosiy", "sarvar"] };
  await simulate({ clock, minutes: 60, ...options });
  assert.equal(joins.length, 1, "2 soatda bittadan ko'p emas");
  const ad = () => store.addDirectPost({ chatId: 5, text: "A → B", loads: [{ phones: ["+998901234567"] }] });
  ad();
  await simulate({ clock, minutes: 10, ...options });
  assert.deepEqual([...sent].sort(), ["azo_bir", "azo_ikki", joins[0]].sort(), "a'zo bo'lganlariga — yangi qo'shilganiga ham");
  spam = true;
  sent.length = 0;
  ad();
  const logs = await simulate({ clock, minutes: 180, ...options });
  assert.equal(sent.length, 3, "avtomatik pauza yo'q: har guruh bir martadan sinaladi");
  assert.equal(joins.length, 1, "guruhga ham qo'shilmaydi");
  assert.ok(!logs.some((l) => /Tarqatish to'xtatildi/.test(l)));
  // Tarqatuvchi bizniki bo'lmasa (foydalanuvchining o'z akkaunti) — avvalgidek birinchi «spam»da bir sutka to'xtaydi
  sent.length = 0;
  ad();
  await simulate({ clock, minutes: 10, ...options, store: { ...store, shareSettings: () => ({ accounts: [] }) } });
  assert.equal(sent.length, 1);
  assert.ok(store.sharePausedUntil("sarvar") > clock.t);
  store.close();
});

test("tarqatish: 20 ta guruh ~2 daqiqada; admin boti o'chirgan guruh sababi bilan ro'yxatdan chiqadi", async () => {
  const clock = { t: NOW };
  const store = openStore({ file: ":memory:", now: () => clock.t });
  store.saveTgAccount("sarvar", { userId: "9", status: "ok" });
  store.saveDriver(5, { role: "yuk_beruvchi", plan: "max", active: true });
  store.setShareSettings({ enabled: true, gapSec: 5, defaultGapMin: 1 });
  store.setShareAccount("sarvar", true);
  for (let i = 0; i < 20; i++) {
    store.saveShareTarget("sarvar", `@guruh_${i}`, { enabled: true });
    store.saveShareScan("sarvar", `@guruh_${i}`, { canSend: true, members: 100 - i });
  }
  const times = [];
  const checked = [];
  const reader = {
    async latestId() { return 1; },
    async since() { return []; },
    async chatInfo() { return { canSend: true }; },
    async sendText() { times.push(clock.t); return times.length; },
    async checkMessage(source) {
      checked.push(source.value);
      return source.value === "guruh_2" ? { alive: false, reply: "Sarvar, guruhga yozish pullik!" } : { alive: true, reply: null };
    },
  };
  const options = { sources: () => [], reader, store, probeAccount: null, shareAccount: "sarvar" };
  const { id } = store.addDirectPost({ chatId: 5, text: "A → B", loads: [{ phones: ["+998901234567"] }] });
  const logs = await simulate({ clock, minutes: 20, ...options });
  assert.equal(times.length, 20);
  assert.ok(times.slice(1).every((t, i) => t - times[i] >= 5_000), "kamida 5 soniya");
  assert.ok(times.at(-1) - times[0] <= 150_000, `${(times.at(-1) - times[0]) / 1000} s`);
  const card = store.shareCards(id)[0];
  assert.deepEqual([card.groups, card.alive, card.gone, card.checking], [20, 19, 1, 0]);
  assert.equal(store.shareGroups("sarvar").find((g) => g.name === "@guruh_2").enabled, false);
  assert.ok(logs.some((l) => /guruh_2 xabarimizni o'chirdi — yozish pullik; guruh ro'yxatdan chiqarildi/.test(l)));
  store.close();
});

test("3 xil guruh ketma-ket «taqiqlangan» desa — tarqatuvchi akkaunt avtomatik pauza qilinmaydi, guruhlar ro'yxatda qoladi (2026-12-24, Azimjon)", async () => {
  const clock = { t: NOW };
  const store = openStore({ file: ":memory:", now: () => clock.t });
  store.saveTgAccount("sarvar", { userId: "9", status: "ok" });
  store.setShareSettings({ enabled: true, maxDelaySec: 0, delaySec: 0, freeMaxTargets: 20, gapSec: 5, defaultGapMin: 1 });
  const names = Array.from({ length: 6 }, (_, i) => `@guruh_${i}`);
  for (const name of names) {
    store.saveShareTarget("sarvar", name, { enabled: true });
    store.saveShareScan("sarvar", name, { canSend: true });
  }
  store.setShareAccount("sarvar", true);
  store.setTgDialogs("sarvar", names.map((name, i) => ({ id: `-100${i}`, title: name, username: name.slice(1), type: "guruh" })));
  let tries = 0;
  const reader = {
    async latestId() { return 1; },
    async since() { return []; },
    async chatInfo() { return { canSend: true }; },
    async sendText() { tries += 1; throw Object.assign(new Error("USER_BANNED_IN_CHANNEL"), { errorMessage: "USER_BANNED_IN_CHANNEL" }); },
  };
  store.addDirectPost({ chatId: 5, text: "A → B", loads: [{ phones: ["+998901234567"] }] });
  const logs = await simulate({ clock, minutes: 5, sources: () => [], reader, store, probeAccount: null, shareAccount: "sarvar" });
  assert.equal(tries, 6, "hamma guruh bir martadan sinaladi");
  assert.equal(store.sharePausedUntil("sarvar"), 0);
  assert.ok(store.shareGroups("sarvar").every((g) => g.enabled && g.canSend !== false), "keyingi e'lon yana sinaydi");
  assert.ok(!logs.some((l) => /to'xtatildi/.test(l)));
});

test("soatlik e'longa yaraydigan matn: bitta aniq yuk, raqamli, havolasiz, yo'nalishi bizniki", async () => {
  const { hourlyAdPhones } = await import("../src/hourlyAd.js");
  const good = "Toshkentdan\n\nNavoiyga\n\n10 tonnali isuzi kerak.\n\n901234567";
  assert.equal(hourlyAdPhones(good)?.length, 1);
  for (const bad of [`${good}\nsayt.uz`, good.replace("901234567", ""), `${good}\nhttps://t.me/x`, `${good}\n@guruh`, "Toshkentdan Moskvaga 20 tonna yuk bor 901234567", "Salom 901234567"]) assert.equal(hourlyAdPhones(bad), null, bad);
});
