// Taklif havolasi: /start ref_<kod> → a'zolik → hisob → mukofot xabari (store referrals.js, bot invite.js)
import assert from "node:assert/strict";
import { test } from "node:test";
import { inviteCode, openStore } from "@yuk/store";
import { createBot } from "../src/bot.js";
import { inviteNewsText, inviteScreen, inviterFromStart } from "../src/invite.js";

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
  return { store, member, say, press, notices, textsTo };
}

test("havola matni: /start ref_<kod> dan taklif qiluvchi", () => {
  assert.equal(inviterFromStart(`/start ${inviteCode(INVITER)}`), INVITER);
  assert.equal(inviterFromStart(`/start@Yuk_test_bot ${inviteCode(INVITER)}`), INVITER);
  assert.equal(inviterFromStart("/start"), null);
  assert.equal(inviterFromStart("/start app_abcdefghijklmnopqrstuv"), null);
});

test("yangi odam havola bilan kirdi: a'zo bo'lguncha hisoblanmaydi, a'zo bo'lgach — hisobda va taklif qiluvchiga xabar", async () => {
  const { store, member, say, press, notices, textsTo } = setup();
  store.setInviteSettings({ mode: "days", per: 2, days: 7, needPhone: false }); // Pro kunlari rejimi; yulduzcha rejimi — stars.test.js
  member.add(INVITER);
  await say(6001, `/start ${inviteCode(INVITER)}`);
  assert.deepEqual([store.inviteStats(INVITER).invited, store.inviteStats(INVITER).joined], [1, 0]);
  member.add(6001);
  await press(6001, "sub:check");
  assert.equal(store.inviteStats(INVITER).joined, 1);
  await notices.runOnce();
  assert.match(textsTo(INVITER).at(-1), /do'stingiz kanal va guruhga a'zo bo'ldi/);
  assert.match(textsTo(INVITER).at(-1), /yana 1 ta do'st/);

  member.add(6002);
  await say(6002, `/start ${inviteCode(INVITER)}`); // allaqachon a'zo — darhol hisobda, 2-do'st → mukofot
  assert.equal(store.getDriver(INVITER).plan, "pro");
  await notices.runOnce();
  assert.match(textsTo(INVITER).at(-1), /sizga 7 kun Pro berildi/);
});

test("eski foydalanuvchi va o'zini o'zi taklif qilish hisoblanmaydi; /taklif havolani ko'rsatadi", async () => {
  const { store, member, say, textsTo } = setup();
  member.add(INVITER).add(6003);
  await say(6003, "/start");
  await say(6003, `/start ${inviteCode(INVITER)}`);
  await say(INVITER, `/start ${inviteCode(INVITER)}`);
  assert.equal(store.inviteStats(INVITER).invited, 0);
  await say(INVITER, "/taklif");
  assert.match(textsTo(INVITER).at(-1), new RegExp(`https://t\\.me/Yuk_test_bot\\?start=${inviteCode(INVITER)}`));
});

test("majburiy a'zolik o'chiq bo'lsa — kirishi bilan hisobda", async () => {
  const { store, say } = setup({ required: [] });
  await say(6004, `/start ${inviteCode(INVITER)}`);
  assert.equal(store.inviteStats(INVITER).joined, 1);
});

test("matnlar: oyna va yangilik", () => {
  const stats = { code: "ref_abc", per: 5, days: 7, buyDays: 7, invited: 3, joined: 2, left: 3, waiting: false, earnedDays: 0 };
  const screen = inviteScreen(stats, "Yuk_test_bot");
  assert.match(screen.text, /Har <b>5 ta<\/b>/);
  assert.match(screen.text, /yana <b>3 ta<\/b> do'st/);
  assert.equal(inviteNewsText({ joined: 0, rewards: [] }, stats), null);
  assert.match(inviteNewsText({ joined: 0, rewards: [{ kind: "buy", days: 7, plan: "pro", until: 1_800_000_000_000, applied: true }] }, stats), /Do'stingiz obuna sotib oldi — sizga 7 kun Pro/);
});
