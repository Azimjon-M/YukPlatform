// Yulduzchalar: taklif → yulduzcha, obuna olish, sovg'a kodi, kodni ishlatish (store stars.js, bot stars.js)
import assert from "node:assert/strict";
import { test } from "node:test";
import { inviteCode, openStore } from "@yuk/store";
import { createBot } from "../src/bot.js";
import { giftFromStart } from "../src/stars.js";

const BOT_INFO = { id: 42, is_bot: true, first_name: "Yuk", username: "Yuk_test_bot", can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false };
const INVITER = 5001;

function setup({ required = ["@Yuk_Ekspert"] } = {}) {
  const store = openStore({ file: ":memory:" }); // DOIM { file: ":memory:" } — aks holda haqiqiy baza ochiladi
  store.saveDriver(INVITER, { name: "Ali" });
  const member = new Set();
  const { bot, notices } = createBot({ actionHoldMs: 0, token: `123456:${"x".repeat(35)}`, store, config: { channel: null, admins: [], miniappUrl: null, requiredChats: required }, log: () => {}, botInfo: BOT_INFO });
  const calls = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload });
    if (method === "getChatMember") return { ok: true, result: { status: member.has(payload.user_id) ? "member" : "left" } };
    if (method === "getChat") return { ok: true, result: { id: -1001, type: "channel", title: "Yuk Ekspert", username: "Yuk_Ekspert" } };
    if (method === "sendMessage" || method === "editMessageText") return { ok: true, result: { message_id: 1, date: 0, chat: { id: payload.chat_id }, text: payload.text } };
    return { ok: true, result: true };
  });
  let n = 0;
  const say = (id, text) =>
    bot.handleUpdate({ update_id: ++n, message: { message_id: ++n, date: 1_700_000_000, chat: { id, type: "private" }, from: { id, is_bot: false, first_name: `U${id}` }, text, entities: text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: text.split(" ")[0].length }] : undefined } });
  const press = (id, data) =>
    bot.handleUpdate({ update_id: ++n, callback_query: { id: String(++n), from: { id, is_bot: false, first_name: `U${id}` }, chat_instance: "x", data, message: { message_id: 1, date: 0, chat: { id, type: "private" }, text: "..." } } });
  const textsTo = (id) => calls.filter((c) => c.method === "sendMessage" && c.payload.chat_id === id).map((c) => c.payload.text);
  const edits = (id) => calls.filter((c) => c.method === "editMessageText" && c.payload.chat_id === id).map((c) => c.payload);
  const alerts = () => calls.filter((c) => c.method === "answerCallbackQuery" && c.payload.text).map((c) => c.payload.text);
  return { store, member, say, press, notices, textsTo, edits, alerts };
}


test("taklif yulduzcha beradi: do'st a'zo bo'ldi → +1 ⭐ va xabar; /taklif yulduzcha shartlarini ko'rsatadi", async () => {
  const { store, member, say, notices, textsTo } = setup();
  store.setInviteSettings({ needPhone: false }); // raqam sharti — store testida (stars.test.js)
  member.add(INVITER);
  member.add(6001);
  await say(6001, `/start ${inviteCode(INVITER)}`);
  assert.equal(store.starBalance(INVITER), 1);
  assert.equal(store.getDriver(INVITER).plan, "free");
  await notices.runOnce();
  assert.match(textsTo(INVITER).at(-1), /a'zo bo'ldi — <b>\+1 ⭐<\/b>/);
  assert.match(textsTo(INVITER).at(-1), /Jami: <b>1 ⭐<\/b>/);
  await say(INVITER, "/taklif");
  assert.match(textsTo(INVITER).at(-1), /yulduzcha yig'ing/);
  assert.match(textsTo(INVITER).at(-1), /Yulduzchalaringiz: <b>1<\/b>/);
});

test("/yulduz: obuna olish — tasdiq bilan; yulduzcha yetmasa — ogohlantirish", async () => {
  const { store, member, say, press, textsTo, edits, alerts } = setup();
  member.add(INVITER);
  await say(INVITER, "/yulduz");
  assert.match(textsTo(INVITER).at(-1), /Yulduzchalaringiz: 0/);
  await press(INVITER, "st:b:pro:week");
  assert.match(alerts().at(-1), /yana 5 ⭐ kerak/);
  store.addStars(INVITER, 6, "admin");
  await press(INVITER, "st:buy");
  assert.match(edits(INVITER).at(-1).text, /Qaysi obunani olasiz/);
  await press(INVITER, "st:b:pro:week");
  assert.match(edits(INVITER).at(-1).text, /xariddan keyin 1 ⭐ qoladi/);
  assert.equal(store.getDriver(INVITER).plan, "free", "tasdiqsiz olinmaydi");
  await press(INVITER, "st:by:pro:week");
  assert.match(edits(INVITER).at(-1).text, /Pro \(7 kun\) yoqildi/);
  assert.equal(store.getDriver(INVITER).plan, "pro");
  assert.equal(store.starBalance(INVITER), 1);
});

test("sovg'a kodi: kod olinadi → do'sti /kod yoki havola bilan ishlatadi → egasiga xabar; bekor qilinsa yulduzcha qaytadi", async () => {
  const { store, member, say, press, notices, textsTo, edits, alerts } = setup();
  for (const id of [INVITER, 7001, 7002]) member.add(id);
  store.addStars(INVITER, 10, "admin");
  await say(INVITER, "/yulduz");
  await press(INVITER, "st:g:pro:week");
  assert.match(edits(INVITER).at(-1).text, /Qanday sovg'a qilasiz/);
  await press(INVITER, "st:gc:pro:week");
  const shown = edits(INVITER).at(-1);
  const code = /<code>([A-Z0-9-]{19})<\/code>/.exec(shown.text)[1];
  assert.match(shown.reply_markup.inline_keyboard[0][0].url, /start%3Dgift_/);
  assert.equal(store.starBalance(INVITER), 5);
  // Do'sti kodni yozadi (kichik harf, chiziqcha bilan)
  await say(7001, `/kod ${code.toLowerCase()}`);
  assert.match(textsTo(7001).at(-1), /Sovg'a qabul qilindi — ⭐ Pro \(7 kun\)/);
  assert.equal(store.getDriver(7001).plan, "pro");
  await say(7002, `/kod ${code}`);
  assert.match(textsTo(7002).at(-1), /allaqachon ishlatilgan/);
  await notices.runOnce();
  assert.match(textsTo(INVITER).at(-1), /Sovg'a kodingiz ishlatildi/);
  // Ikkinchi kod: havola bilan (yangi odam), keyin uchinchisi bekor qilinadi
  await press(INVITER, "st:gc:pro:week");
  const second = /<code>([A-Z0-9-]{19})<\/code>/.exec(edits(INVITER).at(-1).text)[1].replaceAll("-", "");
  assert.equal(giftFromStart(`/start gift_${second}`), second);
  await say(7002, `/start gift_${second}`);
  assert.ok(textsTo(7002).some((t) => /Sovg'a qabul qilindi/.test(t)));
  assert.equal(store.starBalance(INVITER), 0);
  store.addStars(INVITER, 5, "admin");
  await press(INVITER, "st:gc:pro:week");
  const third = /<code>([A-Z0-9-]{19})<\/code>/.exec(edits(INVITER).at(-1).text)[1].replaceAll("-", "");
  await press(INVITER, `st:x:${third}`);
  assert.match(alerts().at(-1), /5 ⭐ qaytarildi/);
  assert.equal(store.starBalance(INVITER), 5);
});

test("sovg'a @username yoki telefon bo'yicha; kodni tugma orqali kiritish", async () => {
  const { store, member, say, press, notices, textsTo } = setup();
  for (const id of [INVITER, 8001]) member.add(id);
  store.saveDriver(8001, { name: "Vali", username: "vali_uz", role: "haydovchi" });
  store.addStars(INVITER, 10, "admin");
  await say(INVITER, "/yulduz");
  await press(INVITER, "st:gu:pro:week");
  await say(INVITER, "@yoq_odam");
  assert.match(textsTo(INVITER).at(-1), /botimizda topilmadi/);
  await say(INVITER, "@Vali_UZ"); // savol ochiq qoldi — qayta yozdi
  assert.match(textsTo(INVITER).at(-1), /Valiga ⭐ Pro \(7 kun\) sovg'a qilindi/);
  assert.equal(store.getDriver(8001).plan, "pro");
  await notices.runOnce();
  assert.match(textsTo(8001).at(-1), /Sizga ⭐ Pro \(7 kun\) sovg'a qilindi/);
  // Kod: «🔑 Sovg'a kodini kiritish» → keyingi matn — kod
  const made = store.createStarGift(INVITER, "pro", "week");
  await press(8001, "st:code");
  await say(8001, made.code);
  assert.match(textsTo(8001).at(-1), /Sovg'a qabul qilindi/);
});
