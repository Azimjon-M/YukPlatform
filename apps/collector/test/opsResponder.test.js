// Yordamchi akkaunt (opsResponder.js): obunaga qarab limitlar, to'lov cheki → obuna, egasining /tolov buyruqlari.
// Telegram va Claude soxta: client.sendMessage yozuvlari va run() javoblari
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { openStore } from "@yuk/store";
import { createMentionReplier, mentionText } from "../src/opsMentions.js";
import { VOICE_TEXT, audioOf } from "../src/opsVoice.js";
import { GUEST_LIMIT_TEXT, GUEST_PITCH, USER_DAILY, agySettingsFor, cleanAgentEnv, createResponder, limitText, plansText, receptionDeny, receptionPrompt, runAgent, runWithSession } from "../src/opsResponder.js";

const OWNER = "1000";
const HOUR = 3_600_000;

function setup({ replies = [], transcribe = null, memberCheck = async () => ({ member: null, missing: [] }), guestWait = { quietMs: 0, maxMs: 0 } } = {}) {
  let time = Date.UTC(2026, 10, 27, 6);
  const store = openStore({ file: ":memory:", now: () => time });
  store.setPlanSettings({ prices: { pro: 50_000, max: 120_000 }, days: 30, payInfo: "Click: 8600 0000 0000 0001 (A. A.)", holdHours: 48 });
  const sent = []; // [kimga, matn]
  const files = [];
  const client = {
    getInputEntity: async (id) => String(id),
    sendMessage: async (peer, { message }) => sent.push([String(peer), message]),
    sendFile: async (peer, { file, caption }) => files.push([String(peer), path.basename(file), caption]),
    invoke: async () => {},
  };
  const prompts = [];
  const run = async (options) => {
    prompts.push(options);
    const next = replies.shift();
    if (next instanceof Error) return { ok: false, error: next.message };
    return { ok: true, text: typeof next === "function" ? next(options) : (next ?? "Javob."), sessionId: "s1" };
  };
  const dir = mkdtempSync(path.join(tmpdir(), "yuk-ops-"));
  const responder = createResponder({ client, name: "t", ownerId: OWNER, opsDir: dir, root: dir, audit: async () => {}, store, receiptsDir: path.join(dir, "receipts"), run, now: () => time, memberCheck, transcribe, guestWait });
  const say = (fromId, text, extra = {}) => responder.handle({ fromId: String(fromId), from: `@u${fromId}`, text, id: 1, bot: false, ...extra }, String(fromId));
  const settle = () => responder.idle(); // navbatlar bo'shaguncha (vaqtga bog'liq emas)
  return { store, responder, sent, files, prompts, say, settle, advance: (ms) => (time += ms), to: (id) => sent.filter(([peer]) => peer === String(id)).map(([, text]) => text) };
}

test("limit obunaga qarab: Free 3, Pro 20, Max 50; Free'ga — qisqa javob va tiketsiz; chek limitga kirmaydi", async () => {
  assert.deepEqual(USER_DAILY, { free: 3, pro: 20, max: 50 });
  const { store, sent, prompts, say, settle, to } = setup({ replies: ["1", "2", '3 <<TIKET>>{"kind":"muammo","title":"x","details":"y"}<</TIKET>>'] });
  store.saveDriver(7, { name: "Ali", role: "haydovchi" });
  for (let i = 0; i < 3; i++) await say(7, `savol ${i}`);
  for (let i = 0; i < 12; i++) await say(7, "salom");
  await settle();
  assert.equal(prompts.length, 13, "3 savol + 10 oddiy suhbat, qolgan 2 tasi Claude'ga bormaydi");
  assert.ok(!prompts[2].system.includes("LIMITI TUGAGAN") && prompts[3].system.includes("LIMITI TUGAGAN"));
  assert.match(prompts[0].system, /Free foydalanuvchi: javobing QISQA[\s\S]*Tiket ochma/);
  assert.ok(!prompts[0].system.includes("<<TIKET>>"));
  assert.equal(to(7).filter((t) => t.startsWith("Bugungi bepul savollar (3 ta) tugadi")).length, 1, "limit haqida bir marta");
  assert.match(to(7).find((t) => t.startsWith("Bugungi bepul")), /Pro obunada kuniga 20 ta[\s\S]*Obuna olish: Click: 8600/);
  assert.deepEqual(to(7).filter((t) => !t.startsWith("Bugungi")), ["1", "2", "3", ...Array(10).fill("Javob.")], "tiket bloki foydalanuvchiga ko'rinmaydi");
  assert.equal(to(OWNER).length, 0, "Free tiketi egasiga bormaydi");
  // Limit tugagan bo'lsa ham chek qabul qilinadi
  await say(7, "", { receipt: "apps/collector/receipts/7/9.jpg" });
  await settle();
  assert.equal(prompts.length, 14);
  assert.match(prompts[13].prompt, /\[CHEK: apps\/collector\/receipts\/7\/9\.jpg\]/);
  void sent;
});

test("to'lov: ishonchli chek — obuna darhol yoqiladi, egasiga chek va /tolov; egasi rad etsa — qaytariladi va foydalanuvchiga yoziladi", async () => {
  const { store, files, say, settle, to } = setup({ replies: ['Chekni qabul qildim.\n<<TOLOV>>{"plan":"pro","amount":50000,"sure":true,"why":"Click, muvaffaqiyatli, 50 000"}<</TOLOV>>'] });
  store.saveDriver(7, { name: "Ali", username: "ali", role: "haydovchi" });
  await say(7, "pro uchun to'ladim", { receipt: "receipts/7/5.jpg" });
  await settle();
  assert.equal(store.getDriver(7).plan, "pro");
  assert.deepEqual(to(7).map((t) => t.slice(0, 26)), ["Chekni qabul qildim.", "✅ ⭐ Pro obunangiz yoqildi "]);
  const toOwner = to(OWNER);
  assert.equal(toOwner.length, 1);
  assert.match(toOwner[0], /^💳 To'lov #1 — Ali @ali \(id 7\): ⭐ Pro 30 kunga, 50 000 so'm \(narx 50 000 so'm\)\.\nObuna DARHOL yoqildi[\s\S]*Yordamchi: Click, muvaffaqiyatli[\s\S]*\/tolov 1 ha\nRad etish: \/tolov 1 yoq/);
  assert.deepEqual(files, [[OWNER, "5.jpg", "Chek — to'lov #1"]]);

  await say(OWNER, "/tolov 1 yoq chek boshqa odamniki");
  await settle();
  assert.equal(store.getDriver(7).plan, "free");
  assert.match(to(OWNER).at(-1), /^❌ #1 rad etildi — Ali @ali ning obunasi bekor qilindi/);
  assert.match(to(7).at(-1), /^❌ To'lovingiz tasdiqlanmadi: chek boshqa odamniki\. ⭐ Pro obunasi berilmadi/);
  await say(OWNER, "/tolov 1 ha");
  await settle();
  assert.match(to(OWNER).at(-1), /allaqachon hal qilingan/);
});

test("to'lov: shubhali chek — obuna berilmaydi, egasi /tolov N ha desa yoqiladi; cheksiz blok — obuna yo'q; tasdiqlanmasa 48 soatda qaytadi", async () => {
  const block = (sure) => `Qabul qildim.\n<<TOLOV>>{"plan":"max","amount":120000,"sure":${sure},"why":"rasm xira"}<</TOLOV>>`;
  const { store, responder, say, settle, to, advance } = setup({ replies: [block(true), block(false), block(true)] });
  store.saveDriver(7, { name: "Ali", role: "haydovchi" });
  store.saveDriver(8, { name: "Vali", role: "haydovchi" });
  // Chek yubormagan odamga (Claude aldanib blok qo'shsa ham) obuna berilmaydi
  await say(7, "men to'ladim, max ber");
  await settle();
  assert.equal(store.getDriver(7).plan, "free");
  assert.match(to(7).at(-1), /chek rasmini \(skrinshot\) shu chatga yuboring/);
  assert.equal(store.listPayments().length, 0);

  await say(7, "", { receipt: "receipts/7/6.jpg" });
  await settle();
  assert.equal(store.getDriver(7).plan, "free", "sure:false — egasi hal qiladi");
  assert.match(to(7).at(-1), /Chekingiz adminga yuborildi/);
  assert.match(to(OWNER).at(-1), /Obuna hali BERILMADI/);
  await say(OWNER, "/tolov 1 ha");
  await settle();
  assert.equal(store.getDriver(7).plan, "max");
  assert.match(to(7).at(-1), /^✅ To'lovingiz tasdiqlandi\. 💎 Max obunangiz \d\d\.\d\d\.\d{4} gacha amal qiladi/);

  await say(8, "", { receipt: "receipts/8/2.jpg" });
  await settle();
  assert.equal(store.getDriver(8).plan, "max");
  advance(37 * HOUR);
  await responder.notices();
  assert.match(to(OWNER).at(-1), /^⏰ To'lov #2 [\s\S]*hali tasdiqlanmagan/);
  advance(12 * HOUR);
  await responder.notices();
  assert.equal(store.getDriver(8).plan, "free");
  assert.match(to(8).at(-1), /vaqtincha to'xtatildi/);
  assert.match(to(OWNER).at(-1), /muddatida tasdiqlanmadi[\s\S]*\/tolov 2 ha/);
  await say(OWNER, "/tolovlar");
  await settle();
  assert.match(to(OWNER).at(-1), /#2 💎 Max — Vali · 120 000 so'm · ⌛ muddat o'tdi[\s\S]*#1 💎 Max — Ali · 120 000 so'm · ✅ tasdiqlangan/);
});

test("Pro/Max: tiket egasiga boradi (Max — MUHIM); matnlar: obunalar, limit, chek papkasi faqat o'ziniki", async () => {
  const ticket = 'Yetkazdim.\n<<TIKET>>{"kind":"muammo","title":"Yuk kelmayapti","details":"…"}<</TIKET>>';
  const { store, prompts, say, settle, to } = setup({ replies: [ticket, ticket] });
  store.saveDriver(7, { name: "Ali", role: "haydovchi", plan: "pro" });
  store.saveDriver(8, { name: "Vali", role: "haydovchi", plan: "max" });
  await say(7, "yuk kelmayapti");
  await say(8, "yuk kelmayapti");
  await settle();
  assert.match(prompts.find((p) => p.system.includes("id 7")).system, /Uning obunasi: ⭐ Pro\.[\s\S]*<<TIKET>>[\s\S]*⭐ Pro \(50 000 so'm \/ 30 kun \(oylik\)\)[\s\S]*To'lov: Click: 8600/);
  const owner = to(OWNER);
  assert.equal(owner.length, 2);
  assert.ok(owner.some((t) => t.startsWith("🆕 🐞 Muammo #")) && owner.some((t) => t.startsWith("🆕 💎 MUHIM · 🐞 Muammo #")));

  assert.match(plansText({ prices: { pro: 0, max: 0 }, days: 30, payInfo: "" }), /narxi hali belgilanmagan[\s\S]*rekvizitlari hali kiritilmagan/);
  assert.equal(limitText("pro", 20, null), "Bugungi xabarlar limiti (20 ta) tugadi — ertaga yozing.\nShoshilinch bo'lsa — loyiha egasiga yozing: @GT_RUSHSHER");
  assert.match(limitText("free", 3, null), /@GT_RUSHSHER$/);
  const deny = receptionDeny("7", ["7", "8", "9"]);
  assert.ok(!deny.includes("Read(./apps/collector/receipts/**)") && !deny.includes("Read(./apps/collector/receipts/7/**)"));
  assert.ok(deny.includes("Read(./apps/collector/receipts/8/**)") && deny.includes("Read(./apps/collector/receipts/9/**)") && deny.includes("Edit"));
  const agyRec = agySettingsFor({ root: "/data/YukPlatform", mode: "reception", userId: "7", otherReceiptIds: ["7", "8"] }).permissions;
  assert.ok(agyRec.deny.includes("command(*)") && agyRec.deny.includes("write_file(*)") && agyRec.deny.includes("read_file(/data/YukPlatform/apps/collector/receipts/8/**)"));
  assert.ok(!agyRec.deny.includes("read_file(/data/YukPlatform/apps/collector/receipts/7/**)"));
  assert.ok(agySettingsFor({ root: "/tmp/g", mode: "group" }).permissions.deny.includes("read_file(*)"));
  assert.match(receptionPrompt({ from: "@a", fromId: "7" }, { plan: "max", planUntil: Date.UTC(2026, 11, 27) }), /Uning obunasi: 💎 Max \(27\.12\.2026 gacha\)/);
});

test("aldov: /tolov N ban — obuna bekor, akkaunt bloklanadi, yordamchi unga javob bermaydi; tasdiqlangandan keyin ham ishlaydi; admin bloklanmaydi", async () => {
  const block = 'Qabul qildim.\n<<TOLOV>>{"plan":"pro","amount":50000,"time":"27.11.2026 15:20","txn":"4471120093","sure":true,"why":"Click"}<</TOLOV>>';
  const { store, prompts, say, settle, to } = setup({ replies: [block, block.replace("4471120093", "777"), block.replace("4471120093", "888")] });
  store.saveDriver(7, { name: "Ali", username: "ali", role: "haydovchi" });
  await say(7, "", { receipt: "receipts/7/1.jpg" });
  await settle();
  assert.match(to(OWNER)[0], /Chekdagi vaqt: 27\.11\.2026 15:20 · Tranzaksiya: 4471120093[\s\S]*Bank hisobingizda shu vaqtda shu summa tushganini tekshiring[\s\S]*\/tolov 1 ban — obuna bekor, akkaunt bloklanadi/);
  await say(OWNER, "/tolov 1 ban");
  await settle();
  assert.equal(store.getDriver(7).plan, "free");
  assert.ok(store.banOf(store.getDriver(7)), "bloklandi");
  assert.match(to(OWNER).at(-1), /^⛔ #1: Ali @ali \(id 7\) bloklandi, obunasi bekor qilindi\. Sabab: to'lov tushmagan\./);
  assert.match(to(7).at(-1), /^❌ To'lovingiz tasdiqlanmadi: to'lov tushmagan\. Hisobingiz bloklandi\. E'tirozingiz bo'lsa — @GT_RUSHSHER/);
  // Bloklangan odam yozsa — Claude'ga bormaydi, kuniga bir marta javob
  const before = prompts.length;
  await say(7, "nega blok?");
  await say(7, "", { receipt: "receipts/7/2.jpg" });
  await settle();
  assert.equal(prompts.length, before);
  assert.deepEqual(to(7).slice(-1), ["⛔ «to'lov tushmagan» — shu sababga ko'ra hisobingiz Ban qilingan! E'tirozingiz bo'lsa — @GT_RUSHSHER."]);
  assert.equal(to(7).filter((t) => /Ban qilingan/.test(t)).length, 1);

  // Tasdiqlangan to'lov — pul tushmagani keyin bilindi
  store.saveDriver(8, { name: "Vali", role: "haydovchi" });
  await say(8, "", { receipt: "receipts/8/1.jpg" });
  await settle();
  await say(OWNER, "/tolov 2 ha");
  await say(OWNER, "/tolov 2 ban bankda yo'q");
  await settle();
  assert.deepEqual([store.getDriver(8).plan, Boolean(store.banOf(store.getDriver(8)))], ["free", true]);
  assert.match(to(8).at(-1), /tasdiqlanmadi: bankda yo'q\. Hisobingiz bloklandi/);

  // Admin — rad etiladi, bloklanmaydi
  store.saveDriver(9, { name: "Admin", role: "haydovchi", isAdmin: true });
  await say(9, "", { receipt: "receipts/9/1.jpg" });
  await settle();
  await say(OWNER, "/tolov 3 ban");
  await settle();
  assert.equal(store.banOf(store.getDriver(9)), null);
  assert.match(to(OWNER).at(-1), /admin: bloklanmadi/);
});

test("Claude javob bermasa (limit): foydalanuvchiga egasining manzili; chek egasiga qo'lda ko'rish uchun; /obuna bilan qo'lda beriladi; /yordam", async () => {
  const limit = new Error("You've hit your weekly limit");
  const { store, files, say, settle, to } = setup({ replies: [limit, limit, limit] });
  store.saveDriver(7, { name: "Ali", role: "haydovchi" });
  await say(7, "salom");
  await say(7, "yana salom");
  await settle();
  assert.deepEqual(to(7), Array(2).fill("⚠️ Hozir javob bera olmayapman, birozdan keyin yana yozing.\nShoshilinch bo'lsa — loyiha egasiga yozing: @GT_RUSHSHER"));
  assert.equal(to(OWNER).length, 1, "bir xil xato — egasiga soatiga bir marta");
  assert.match(to(OWNER)[0], /weekly limit[\s\S]*@GT_RUSHSHER/);
  await say(7, "pro uchun", { receipt: "receipts/7/3.jpg" });
  await settle();
  assert.match(to(7).at(-1), /^⚠️ Hozir chekni o'zim tekshira olmayapman — uni loyiha egasiga yubordim/);
  assert.match(to(OWNER).at(-1), /chek yubordi, lekin men o'qiy olmadim[\s\S]*Yozgani: pro uchun[\s\S]*\/obuna 7 pro yoki \/obuna 7 max/);
  assert.deepEqual(files.at(-1).slice(0, 2), [OWNER, "3.jpg"]);

  await say(OWNER, "/obuna 7 pro");
  await settle();
  assert.equal(store.getDriver(7).plan, "pro");
  assert.ok(store.getDriver(7).planUntil > 0, "sozlamadagi muddatga");
  assert.match(to(OWNER).at(-1), /^⭐ Pro — Ali \(\d\d\.\d\d\.\d{4} gacha\)\.$/);
  assert.match(to(7).at(-1), /^✅ Sizga ⭐ Pro obunasi berildi/);
  await say(OWNER, "/obuna 7 free");
  await say(OWNER, "/obuna 999 pro");
  await say(OWNER, "/yordam");
  await settle();
  assert.equal(store.getDriver(7).plan, "free");
  assert.match(to(OWNER).at(-1), /\/tolov N ban \[sabab\][\s\S]*\/obuna <id>/);
  assert.ok(to(OWNER).some((t) => t.startsWith("Foydalanuvchi 999 topilmadi")));
});

test("cleanAgentEnv va runWithSession(auto): Claude va Antigravity sessiya hamda muhiti bir-biriga xalaqit bermaydi", async () => {
  const cleaned = cleanAgentEnv({
    PATH: "/usr/bin",
    HOME: "/home/u",
    ANTHROPIC_API_KEY: "sec",
    GEMINI_API_KEY: "sec",
    CLAUDECODE: "1",
    CLAUDE_CODE_ENTRYPOINT: "cli",
    ANTIGRAVITY_LS_ADDRESS: "127.0.0.1:1234",
    ANTIGRAVITY_CSRF_TOKEN: "tok",
    AGI_CLAUDE_BIN: "/tmp/x",
  });
  assert.deepEqual(cleaned, { PATH: "/usr/bin", HOME: "/home/u" });

  const dir = mkdtempSync(path.join(tmpdir(), "yuk-conflict-"));
  const claudeBin = path.join(dir, "claude");
  const agyBin = path.join(dir, "agy");
  await writeFile(claudeBin, `#!/bin/sh
echo "$*" >> "${dir}/claude.args"
if [ -f "${dir}/fail-claude" ]; then echo '{"is_error":true,"result":"billing"}' ; exit 1; fi
echo '{"is_error":false,"result":"claude-ok","session_id":"c-sess-2"}'
`);
  await writeFile(agyBin, `#!/bin/sh
echo "$*" >> "${dir}/agy.args"
echo '{"status":"SUCCESS","response":"agy-ok","conversation_id":"a-sess-2"}'
`);
  await chmod(claudeBin, 0o755);
  await chmod(agyBin, 0o755);

  const base = path.join(dir, "operator");
  await writeFile(`${base}.claude-session`, "c-sess-1");
  await writeFile(`${base}.agy-session`, "a-sess-1");

  const prev = { OPS_AGENT: process.env.OPS_AGENT, OPS_CLAUDE_BIN: process.env.OPS_CLAUDE_BIN, OPS_AGY_BIN: process.env.OPS_AGY_BIN };
  process.env.OPS_AGENT = "auto";
  process.env.OPS_CLAUDE_BIN = claudeBin;
  process.env.OPS_AGY_BIN = agyBin;
  try {
    // 1) Claude ishlasa — faqat .claude-session ishlatiladi va yangilanadi; .agy-session buzilmaydi
    const r1 = await runWithSession(base, runAgent, { prompt: "salom", cwd: dir, timeoutMs: 5000 });
    assert.deepEqual([r1.ok, r1.text, r1.engine], [true, "claude-ok", "claude"]);
    assert.equal(await readFile(`${base}.claude-session`, "utf8"), "c-sess-2");
    assert.equal(await readFile(`${base}.agy-session`, "utf8"), "a-sess-1");

    // 2) Claude yiqilsa — Antigravity o'z .agy-session id'si bilan davom etadi, .claude-session ham o'zgarmaydi
    await writeFile(`${dir}/fail-claude`, "1");
    const r2 = await runWithSession(base, runAgent, { prompt: "yana", cwd: dir, timeoutMs: 5000 });
    assert.deepEqual([r2.ok, r2.text, r2.engine], [true, "agy-ok", "agy"]);
    assert.equal(await readFile(`${base}.claude-session`, "utf8"), "c-sess-2");
    assert.equal(await readFile(`${base}.agy-session`, "utf8"), "a-sess-2");
    assert.match(await readFile(`${dir}/claude.args`, "utf8"), /--resume c-sess-1/);
    assert.match(await readFile(`${dir}/agy.args`, "utf8"), /-r a-sess-1/);
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("handleAppMessage: ilovadan Sarvarga yozilganda javob direct_messages ga tushadi", async () => {
  const { store, responder, settle, prompts } = setup({ replies: ["Salom, mana yordam!"] });
  store.saveDriver(9001, { name: "Yuk Agenti", username: "YukExperti" });
  store.saveDriver(201, { name: "Ali", username: "ali_uz", plan: "free" });
  responder.handleAppMessage({ fromId: 201, text: "Filtr qanday sozlanadi?", agentId: 9001 });
  await settle();
  const thread = store.directMessages(201, 9001);
  assert.equal(thread.length, 1);
  assert.equal(thread[0].from, "them");
  assert.equal(thread[0].text, "Salom, mana yordam!");
  assert.match(prompts[0].system, /YukApp ilovasidagi shaxsiy chatdan/);
  store.close();
});

test("promokod: tizim tekshiradi va narxni o'zi yozadi; keyingi suhbatda narxlar shu odamga; chek kod narxida qabul qilinadi", async () => {
  const { store, prompts, say, settle, to } = setup({
    replies: [
      "Kodni tekshiryapman.\n<<PROMOKOD>>xato1<</PROMOKOD>>",
      "Kodni tekshiryapman.\n<<PROMOKOD>>dost 2027<</PROMOKOD>>",
      'Chekni qabul qildim.\n<<TOLOV>>{"plan":"pro","amount":29000,"sure":true,"why":"Click, 29 000"}<</TOLOV>>',
    ],
  });
  store.saveDriver(7, { name: "Ali", role: "haydovchi" });
  store.savePromoCode({ code: "DOST2027", prices: { prices: { pro: 29_000 } } });
  await say(7, "promokodim xato1");
  await settle();
  assert.deepEqual(to(7), ["Kodni tekshiryapman.", "🎟 Bunday promokod topilmadi. Harflarini tekshirib, qayta yuboring."]);
  assert.match(prompts[0].system, /Promokod:[\s\S]*<<PROMOKOD>>KOD<<\/PROMOKOD>>/);
  assert.ok(!prompts[0].system.includes("PROMOKOD FAOL («"), "kodsiz odamga odatdagi narx");

  await say(7, "dost 2027");
  await settle();
  assert.match(to(7).at(-1), /^✅ «DOST2027» promokodi qabul qilindi! Siz uchun narxlar:\n• ⭐ Pro \/ 30 kun: 29 000 so'm \(odatda 50 000 so'm\)\n\nKod bitta to'lovga amal qiladi\. To'lab, chek rasmini shu chatga yuboring\.\nTo'lov: Click/);

  await say(7, "to'ladim", { receipt: "receipts/7/5.jpg" });
  await settle();
  assert.match(prompts[2].system, /⭐ Pro \(29 000 so'm \/ 30 kun[\s\S]*BU FOYDALANUVCHIDA PROMOKOD FAOL \(«DOST2027»/);
  assert.deepEqual([store.getDriver(7).plan, store.listPayments()[0].promoCode, store.listPayments()[0].status], ["pro", "DOST2027", "held"]);
  assert.match(to(OWNER).find((t) => t.startsWith("💳")), /29 000 so'm/);
  assert.equal(store.planSettingsFor(7).prices.pro, 50_000, "kod ishlatildi — keyingi to'lov odatdagi narxda");
});

test("yulduz sotib olish (2026-12-12): raqam va a'zolik sharti; yulduz faqat tasdiqdan keyin; ban — qaytarib olinadi", async () => {
  const block = 'Chekni qabul qildim.\n<<TOLOV>>{"plan":"stars","period":null,"app":"Click","amount":45000,"time":"12:10 12.12.2026","txn":"X1","sure":true,"why":"Click, muvaffaqiyatli"}<</TOLOV>>';
  let member = false;
  const { store, say, settle, to, prompts } = setup({ replies: [block, block, block, "Ha."], memberCheck: async () => ({ member, missing: member ? [] : ["@Yuk_Ekspert"] }) });
  store.setStarSettings({ cash: { price: 1500 } });
  store.saveDriver(7, { name: "Ali", role: "haydovchi" });
  // 1) raqam ulashmagan
  await say(7, "yulduz oldim", { receipt: "receipts/7/1.jpg" });
  await settle();
  assert.match(to(7).at(-1), /telefon raqamingizni botga ulashing/);
  assert.equal(store.listPayments().length, 0);
  assert.match(prompts.at(-1).system, /FAQAT shu paketlar sotiladi: 10 ⭐ = 15 000 so'm, 30 ⭐ = 45 000 so'm, 100 ⭐ = 150 000 so'm/);
  // 2) raqam bor, lekin kanalga a'zo emas — chek saqlanib turadi
  store.saveDriver(7, { phone: "+998901112233" });
  await say(7, "tayyor");
  await settle();
  assert.match(to(7).at(-1), /a'zo bo'lishingiz kerak: @Yuk_Ekspert/);
  assert.equal(store.listPayments().length, 0);
  // 3) a'zo bo'ldi — so'rov yoziladi, yulduz hali yo'q
  member = true;
  await say(7, "a'zo bo'ldim");
  await settle();
  assert.match(to(7).at(-1), /Chekingiz qabul qilindi: 30 ⭐/);
  assert.equal(store.starBalance(7), 0);
  assert.match(to(OWNER).join("\n"), /To'lov #1 — .*30 ⭐ yulduz, 45 000 so'm[\s\S]*Yulduz hali BERILMADI/);
  // Egasi tasdiqladi — tushdi
  await say(OWNER, "/tolov 1 ha");
  await settle();
  assert.equal(store.starBalance(7), 30);
  assert.match(to(7).at(-1), /^✅ To'lovingiz tasdiqlandi\. 30 ⭐ hisobingizga tushdi — balansingiz: 30 ⭐/);
  assert.equal(store.getDriver(7).plan, "free");
  // Keyin pul tushmagani bilindi
  await say(OWNER, "/tolov 1 ban");
  await settle();
  assert.equal(store.starBalance(7), 0);
});

test("obunalar ro'yxati (2026-12-12): har narx alohida qatorda, obunalar orasida bo'sh qator", async () => {
  const { plansCard, PLANS_MARK } = await import("../src/opsResponder.js");
  const card = plansCard({ week: { pro: 15000, max: 0 }, prices: { pro: 49000, max: 119000 }, year: { pro: 0, max: 0 }, days: 30, payInfo: "Humo 1234" });
  assert.match(card, /⭐ Pro\nNarxi:\n• Haftalik \(7 kun\) — 15 000 so'm\n• Oylik \(30 kun\) — 49 000 so'm\nImkoniyatlari:\n✓ /);
  assert.match(card, /\n\n💎 Max\nNarxi:\n• Oylik \(30 kun\) — 119 000 so'm\n/);
  assert.doesNotMatch(card, /Yillik/);
  assert.match(card, /💳 To'lov: Humo 1234/);
  assert.equal(PLANS_MARK, "<<OBUNALAR>>");
});

test("model obunalarni o'zi sanab yuborsa — aniqlanadi (2026-12-12)", async () => {
  const { listsPlans } = await import("../src/opsResponder.js");
  assert.equal(listsPlans("Free (bepul): …\n\nPro (15 000 so'm /7 kun, 49 000 so'm / 30 kun): …\n\nMax (49 000 so'm /7 kun): …"), true);
  assert.equal(listsPlans("Pro oylik 49 000 so'm. To'lagach chek yuboring."), false);
  assert.equal(listsPlans("Sizda hozir Free obuna. Pro yoki Max kerakmi?"), false);
});

test("narx aytilgan javob: karta raqami alohida xabarda (2026-12-12)", async () => {
  const { withPayInfo, plansCard } = await import("../src/opsResponder.js");
  const pay = "Humo karta: 9860 0000 0000 0001";
  const stars = withPayInfo("10 ⭐ — 15 000 so'm\n30 ⭐ — 45 000 so'm", pay);
  assert.equal(stars.card, "9860 0000 0000 0001");
  assert.match(stars.text, /45 000 so'm\n\n💳 To'lov — Humo karta: raqami pastdagi xabarda 👇\nTo'lagach/);
  assert.doesNotMatch(stars.text, /9860/);
  // obunalar ro'yxatidagi karta qatori ham matndan olinadi — raqam faqat ikkinchi xabarda
  const plans = withPayInfo(plansCard({ week: { pro: 15000, max: 0 }, prices: { pro: 49000, max: 0 }, year: { pro: 0, max: 0 }, days: 30, payInfo: pay }), pay);
  assert.equal(plans.card, "9860 0000 0000 0001");
  assert.doesNotMatch(plans.text, /9860/);
  assert.equal((plans.text.match(/To'lagach/g) ?? []).length, 1);
  assert.deepEqual(withPayInfo("Salom! Qanday yordam kerak?", pay), { text: "Salom! Qanday yordam kerak?", card: null });
  assert.deepEqual(withPayInfo("15 000 so'm", ""), { text: "15 000 so'm", card: null });
  assert.match(withPayInfo("15 000 so'm", "Click orqali, @admin ga yozing").text, /💳 To'lov: Click orqali/);
});

test("boshqa kartaga o'tkazilgan chek va begona summa (2026-12-12)", async () => {
  const { wrongCard, withPayInfo, knownPrices } = await import("../src/opsResponder.js");
  const pay = "Humo karta: 9860 0000 0000 0001";
  assert.deepEqual(wrongCard("**** 4065", pay), { seen: "4065", ours: "0001" });
  assert.equal(wrongCard("9860 **** **** 0001", pay), null, "bizning karta");
  assert.equal(wrongCard(null, pay), null, "chekda karta ko'rinmadi");
  assert.equal(wrongCard("4065", "Click orqali"), null, "bizda karta raqami yo'q");
  const prices = knownPrices({ week: { pro: 15000, max: 0 }, prices: { pro: 49000, max: 159000 }, year: { pro: 0, max: 0 } }, { price: 1500, packs: [10, 30] });
  assert.deepEqual(prices.sort((a, b) => a - b), [15000, 15000, 45000, 49000, 159000]);
  assert.equal(withPayInfo("Chekdagi 50 so'm nima uchun to'langan?", pay, prices).card, null, "begona summa — karta qo'shilmaydi");
  assert.equal(withPayInfo("Pro oylik — 49 000 so'm.", pay, prices).card, "9860 0000 0000 0001");
});

const VOICE = { audio: { kind: "voice", mime: "audio/ogg", size: 9000, duration: 5 }, download: async () => Buffer.from("ogg") };

test("ovozli xabar (2026-12-24): matnga o'girilib javob oladi; eshitilmasa — yozib yuborish so'raladi, limit yeyilmaydi", async () => {
  const heard = ["Pro obuna qancha turadi", null, "", new Error("tarmoq")];
  const { store, prompts, say, settle, to } = setup({
    transcribe: async (data, mime) => {
      assert.deepEqual([String(data), mime], ["ogg", "audio/ogg"]);
      const next = heard.shift();
      if (next instanceof Error) throw next;
      return next;
    },
  });
  store.saveDriver(7, { name: "Ali", role: "haydovchi" });
  await say(7, "", VOICE);
  await settle();
  assert.match(prompts[0].prompt, /^\[Ovozli xabar\]: Pro obuna qancha turadi/);
  assert.deepEqual(to(7), ["Javob."]);
  for (let i = 0; i < 3; i++) await say(7, "", VOICE);
  await say(7, "", { ...VOICE, audio: { ...VOICE.audio, duration: 600 } });
  assert.deepEqual(to(7).slice(1), [VOICE_TEXT.failed, VOICE_TEXT.empty, VOICE_TEXT.failed, VOICE_TEXT.long]);
  await say(7, "ikkinchi");
  await say(7, "uchinchi");
  await settle();
  assert.equal(prompts.length, 3, "eshitilmagan 4 tasi Free'ning 3 ta limitiga kirmadi, Claude'ga ham bormadi");
});

test("ovozli xabar: keyingi matn undan oldinga o'tmaydi; egasining ovozi buyruq bo'lib ketmaydi; o'girgich yo'q — yozib yuborish so'raladi", async () => {
  let finish;
  const { prompts, say, settle } = setup({ transcribe: () => new Promise((resolve) => (finish = resolve)) });
  const voice = say(OWNER, "", VOICE);
  const text = say(OWNER, "keyingi xabar");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(prompts.length, 0);
  finish("/tolov 1 ha");
  await Promise.all([voice, text]);
  await settle();
  const all = prompts.map((p) => p.prompt).join("\n");
  assert.match(all, /tasdiq so'ra\]: \/tolov 1 ha[\s\S]*keyingi xabar/);

  const off = setup();
  await off.say(8, "", VOICE);
  await off.settle();
  assert.deepEqual([off.to(8), off.prompts.length], [[VOICE_TEXT.failed], 0]);
});

test("audioOf: ovozli, dumaloq video va audio fayl; rasm, oddiy video va PDF — yo'q", () => {
  const doc = (mimeType, ...attributes) => ({ media: { document: { mimeType, size: 10, attributes } } });
  assert.equal(audioOf(doc("audio/ogg", { className: "DocumentAttributeAudio", voice: true, duration: 4 })).kind, "voice");
  assert.equal(audioOf(doc("video/mp4", { className: "DocumentAttributeVideo", roundMessage: true, duration: 4 })).kind, "round");
  assert.equal(audioOf(doc("audio/mpeg")).kind, "audio");
  for (const m of [doc("video/mp4", { className: "DocumentAttributeVideo" }), doc("application/pdf"), { media: { photo: {} } }, {}]) assert.equal(audioOf(m), null);
});

test("oddiy suhbat savollar limitini yemaydi; limitdan keyin loyiha savoli — limit matni", async () => {
  const { store, prompts, say, settle, to } = setup({ replies: ["Salom! <<SUHBAT>>", "1", "2", "3", "<<LIMIT>>"] });
  store.saveDriver(7, { name: "Ali", role: "haydovchi" });
  await say(7, "salom");
  await settle();
  for (let i = 0; i < 4; i++) await say(7, `savol ${i}`);
  await settle();
  assert.equal(prompts.length, 5);
  assert.deepEqual(to(7).slice(0, 4), ["Salom!", "1", "2", "3"]);
  assert.match(to(7)[4], /^Bugungi bepul savollar \(3 ta\) tugadi/);
});

test("mehmon (2026-12-24): o'zini tanishtiradi, e'lonlarni biladi, vositalarsiz; kuniga 5 ta; foydalanuvchi bo'lgach — odatdagi yo'l", async () => {
  const { store, prompts, say, settle, to } = setup({ replies: [new Error("AI band")] });
  store.setShareSettings({ enabled: true });
  store.setShareAccount("s", true);
  store.saveShareTarget("s", "@guruh_a", { enabled: true });
  store.saveDriver(5, { role: "yuk_beruvchi", plan: "max", active: true });
  store.addDirectPost({ chatId: 5, text: "Toshkent → Buxoro · 20 t", loads: [{ fromCity: "Toshkent", toCity: "Buxoro", phones: ["+998901234567"] }] });
  for (let i = 0; i < 7; i++) await say(77, "Yuk egasimisiz?");
  await settle();
  assert.equal(prompts.length, 5);
  assert.match(prompts[0].system, /TANISHTIRMA[\s\S]*Toshkent → Buxoro[\s\S]*90 123 45 67/);
  assert.match(prompts[1].system, /TANISHTIRMA/, "birinchi javob xato bo'ldi — taklif keyingisida");
  assert.match(prompts[2].system, /takrorlama/);
  assert.deepEqual(to(77).filter((t) => t.includes(GUEST_PITCH)), [`Javob.\n\n${GUEST_PITCH}`], "taklif bir marta");
  assert.deepEqual(prompts[0].allowed, []);
  assert.equal(to(77).filter((t) => t === GUEST_LIMIT_TEXT).length, 1);
  store.saveDriver(77, { name: "Endi bizniki", role: "haydovchi" });
  await say(77, "savol");
  await settle();
  assert.match(prompts[5].system, /yordam xizmatisan/);
});

test("mehmon yozmang desa — taklif qo'shilmaydi; foydalanuvchimizga ham taklif yo'q", async () => {
  const { store, say, settle, to } = setup({ replies: ["Uzr, boshqa yozmayman. <<TAKLIFSIZ>>"] });
  store.saveDriver(8, { name: "Ali", role: "haydovchi" });
  await say(78, "Menga yozmang");
  await settle();
  await say(78, "Yuk bormi?");
  await say(8, "Yuk bormi?");
  await settle();
  assert.deepEqual([to(78), to(8)], [["Uzr, boshqa yozmayman.", "Javob."], ["Javob."]]);
});

test("mehmon gapini bo'lib yozsa — hammasiga bitta javob, limitdan bitta", async () => {
  const { prompts, say, settle, to } = setup({ guestWait: { quietMs: 40, maxMs: 400 } });
  await Promise.all([say(79, "Assalomu aleykum"), say(79, "Yukiz bormi"), say(79, "Qancha")]);
  await settle();
  assert.deepEqual([prompts.length, to(79).length, prompts[0].prompt], [1, 1, "Assalomu aleykum\nYukiz bormi\nQancha"]);
  for (let i = 0; i < 4; i++) { await say(79, "savol"); await settle(); }
  assert.deepEqual([prompts.length, to(79).includes(GUEST_LIMIT_TEXT)], [5, false]);
});

test("guruhdagi murojaat: lichkaga taklif; bir odamga 12 soatda bir marta, guruhda daqiqada bitta; bot va begona guruh — jim", async () => {
  let time = 1_800_000_000_000;
  const out = [];
  const reply = createMentionReplier({
    client: { getMe: async () => ({ username: "sarvar" }), sendMessage: async (peer, { message, replyTo }) => out.push([peer, message, replyTo]) },
    store: { isShareGroup: (t) => t !== "@begona", isShareMessage: (_t, id) => id === 1 },
    now: () => time,
  });
  const say = (from, { chat = "yuk", replyTo = 1, mentioned = true, bot = false, className = "User" } = {}) =>
    reply({ id: 50, mentioned, senderId: from, replyTo: { replyToMsgId: replyTo }, getChat: async () => ({ username: chat }), getSender: async () => ({ className, bot }), getInputChat: async () => chat });
  assert.equal(await say(1), true);
  assert.deepEqual(out[0], ["yuk", mentionText(true, "sarvar"), 50]);
  assert.match(out[0][1], /egasi men emasman[\s\S]*@sarvar/);
  assert.equal(await say(2, { replyTo: 2 }), false, "shu guruhda bir daqiqa o'tmadi");
  time += 61_000;
  assert.equal(await say(1), false, "shu odamga aytilgan");
  assert.equal(await say(2, { replyTo: 2 }), true);
  assert.equal(out[1][1], mentionText(false, "sarvar"));
  time += 61_000;
  assert.deepEqual([await say(3, { bot: true }), await say(4, { chat: "begona" }), await say(5, { mentioned: false }), await say(6, { className: "Channel" })], [false, false, false, false]);
});

test("reply va forward Sarvarga ko'rinadi; birovdan forward qilingan «/buyruq» bajarilmaydi", async () => {
  const { store, prompts, say, settle } = setup();
  store.saveDriver(7, { name: "Ali", role: "haydovchi" });
  await say(7, "shu qancha", { reply: { mine: true, text: "Pro obuna" } });
  await say(7, "Toshkent Buxoro 10 t", { forward: { from: "@vali", own: false } });
  await say(OWNER, "/tolovlar", { forward: { from: "@vali", own: false } });
  await settle();
  const seen = prompts.map((p) => p.prompt).join("\n====\n");
  assert.match(seen, /<iqtibos>\nPro obuna\n<\/iqtibos>\n\nshu qancha/);
  assert.match(seen, /asl muallifi: @vali[^\n]*\n<forward>\nToshkent Buxoro 10 t/);
  assert.match(seen, /<forward>\n\/tolovlar\n<\/forward>/, "buyruq emas, matn bo'lib boradi");
});
