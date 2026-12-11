// Foydalanuvchi qo'shadigan guruh/kanal havolasini tushunish va tekshiruv qoidalari (bot, API va ilova uchun yagona).
import { telegramUsername } from "./contact.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const SOURCE_RULES = {
  trialMs: DAY, // sinov muddati (24 soat)
  minLoads: 5, // sinovdan o'tish uchun kamida shuncha yuk e'loni
  graceMs: HOUR, // muddat tugaganda navbatda tahlil kutayotgan e'lonlari bo'lsa — ko'pi bilan shuncha kutiladi
  earlyAfter: 40, // shuncha xabari tahlil qilingach…
  earlyShare: 0.1, // …yuk e'loni shu ulushdan kam bo'lsa — muddatidan oldin to'xtatiladi
  // Boshqa guruhlarimizdagi e'lonlarning nusxalari ham yuk e'loni (2026-12-12): katta yuk guruhlarida e'lonlarning deyarli
  // hammasi shunday. Har xil matnlar sanaladi va ular guruhdagi har xil matnlarning kamida shu ulushi bo'lishi kerak —
  // o'lchov: yuk guruhlarida 17–100% (ko'pida 50%+), taksi guruhlarida (bitta reklama yuz marta) 0–23%
  repeatShare: 0.3,
  repeatMinTexts: 20, // muddatidan oldin shu yo'l bilan o'tish uchun kamida shuncha har xil xabar ko'rilgan bo'lsin
  checkingMax: 3, // bir odamda bir vaqtda tekshirilayotganlar
  perDay: 5, // bir odam 24 soatda
  allPerDay: 30, // hamma odamlar 24 soatda (collector guruh nomini aniqlashni Telegram qattiq cheklaydi)
  retryAfterMs: 7 * DAY, // rad etilgan guruhni qayta yuborish mumkin bo'lgan vaqt
};

// Havola: t.me/nomi, https://t.me/nomi/123, t.me/s/nomi (veb ko'rinish), telegram.me/nomi, @nomi, t.me/+…, t.me/c/…
export const LINK_RE = /^\s*(?:@[A-Za-z][A-Za-z0-9_]{3,31}|(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.(?:me|dog)\/\S+)\s*$/i;

function checkName(name) {
  const username = telegramUsername(name);
  if (!username) return { error: "invalid" };
  if (/bot$/i.test(username)) return { error: "bot" };
  return { username };
}

// → { username } | { peerId } | { invite } | { error: "bot" | "invalid" } | null (havola emas)
export function parseSourceLink(text) {
  const raw = String(text ?? "").trim();
  if (!LINK_RE.test(raw)) return null;
  if (raw.startsWith("@")) return checkName(raw.slice(1));
  const path = raw.replace(/^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.(?:me|dog)\//i, "");
  // Yopiq guruh (2026-11-13): xabar havolasi t.me/c/<id>/<raqam>; taklif havolasi t.me/+hash yoki joinchat/hash
  const internal = /^c\/(\d{5,})/i.exec(path);
  if (internal) return { peerId: `-100${internal[1]}` };
  const invite = /^(?:\+|joinchat\/)([\w-]{5,})/i.exec(path);
  if (invite) return { invite: invite[1] };
  if (/^(\+|joinchat\/|c\/)/i.test(path)) return { error: "invalid" };
  const parts = path.split(/[/?#]/);
  return checkName(parts[0].toLowerCase() === "s" ? parts[1] : parts[0]);
}
