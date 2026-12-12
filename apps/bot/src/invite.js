// «🎁 Do'stlarni taklif qilish» matnlari (2026-12-03; hisob-kitob — @yuk/store referrals.js).
// Havola: t.me/<bot>?start=ref_<kod>. Bu fayl faqat matn va tugma yasaydi — Telegram'ga bog'liq emas (testda oson).
import { InlineKeyboard } from "grammy";
import { INVITE_PREFIX, inviterOf } from "@yuk/store";

// «/start ref_abc» → taklif qilgan odamning chat id'si | null
const START_RE = new RegExp(`^/start(?:@\\w+)?\\s+(${INVITE_PREFIX}[0-9a-z]{1,12})\\s*$`, "i");
export function inviterFromStart(text) {
  const found = START_RE.exec(String(text ?? "").trim());
  return found ? inviterOf(found[1]) : null;
}

export const inviteLink = (botUsername, code) => `https://t.me/${String(botUsername).replace(/^@/, "")}?start=${code}`;

const SHARE_TEXT = "Yuk Ekspert — yuk e'lonlari bir joyda, sizga mosini o'zi yuboradi. Shu havola orqali kiring 👇";
const planName = (plan) => (plan === "max" ? "Max" : "Pro");
const dateText = (ms) => new Date(ms).toLocaleDateString("ru-RU", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", year: "numeric" });

// /taklif oynasi. stats — store.inviteStats(chatId). → { text, keyboard }
export function inviteScreen(stats, botUsername) {
  const link = inviteLink(botUsername, stats.code);
  const stars = stats.mode === "stars";
  const lines = stars
    ? ["🎁 <b>Do'stlarni taklif qiling — yulduzcha yig'ing</b>", ""]
    : ["🎁 <b>Do'stlarni taklif qiling — Pro bepul</b>", "", `• Har <b>${stats.per} ta</b> do'stingiz botga kirib, kanal va guruhimizga a'zo bo'lsa — sizga <b>${stats.days} kun Pro</b>.`];
  if (stars) {
    if (stats.joinStars > 0) lines.push(`• Do'stingiz botga kirib, kanal va guruhimizga a'zo bo'lsa${stats.needPhone ? " va telefon raqamini ulashsa" : ""} — sizga <b>+${stats.joinStars} ⭐</b>.`);
    if (stats.joinStars > 0 && stats.needPhone) lines.push("⚠️ <b>Muhim:</b> do'stingiz botda telefon raqamini (kontaktini) ham ulashishi shart — ulashmaguncha yulduzcha berilmaydi.");
    if (stats.buyStars > 0) lines.push(`• Do'stingiz obuna sotib olsa — yana <b>+${stats.buyStars} ⭐</b> (har do'st uchun bir marta).`);
    lines.push("• Yulduzchaga Pro yoki Max obuna olasiz — o'zingizga yoki do'stingizga sovg'a: /yulduz");
  } else if (stats.buyDays > 0) lines.push(`• Do'stingiz obuna sotib olsa — yana <b>${stats.buyDays} kun Pro</b> (har do'st uchun bir marta).`);
  lines.push("", "🔗 Sizning havolangiz (bosib nusxa oling):", `<code>${link}</code>`, "", `👥 Havola bilan kirganlar: <b>${stats.invited}</b> · a'zo bo'lganlar: <b>${stats.joined}</b>`);
  if (stars) lines.push(`⭐ Yulduzchalaringiz: <b>${stats.stars ?? 0}</b>${stats.ready > 0 ? " · ⏳ oylik chegara to'ldi — qolgani keyinroq qo'shiladi" : ""}`);
  else lines.push(stats.waiting ? "⏳ Mukofotingiz navbatda — oylik chegara ochilishi bilan beriladi." : `🎯 Keyingi mukofotgacha: yana <b>${stats.left} ta</b> do'st`);
  if (!stars && stats.earnedDays > 0) lines.push(`🏆 Shu paytgacha olganingiz: <b>${stats.earnedDays} kun</b>`);
  lines.push("", "Faqat botga <b>birinchi marta</b> kirgan odam hisoblanadi.");
  const share = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(SHARE_TEXT)}`;
  return { text: lines.join("\n"), keyboard: new InlineKeyboard().url("📤 Do'stlarga yuborish", share) };
}

// Taklif qiluvchiga yangilik. news — store.takeInviteNews, stats — store.inviteStats. → matn | null (aytadigan gap yo'q)
export function inviteNewsText(news, stats) {
  const lines = [];
  if (news.joined > 0) {
    lines.push(news.joined === 1 ? "🎉 Siz taklif qilgan do'stingiz kanal va guruhga a'zo bo'ldi!" : `🎉 Siz taklif qilgan ${news.joined} ta do'stingiz kanal va guruhga a'zo bo'ldi!`);
  }
  for (const reward of news.rewards) {
    const why = reward.kind === "buy" ? "Do'stingiz obuna sotib oldi" : `${stats.per} ta do'stingiz a'zo bo'ldi`;
    if (!reward.applied) lines.push(`🎁 ${why}. Sizda muddatsiz obuna bor — qo'shimcha kun kerak emas. Rahmat!`);
    else lines.push(`🎁 <b>${why} — sizga ${reward.days} kun ${planName(reward.plan)} berildi!</b>${reward.until ? `\nObuna muddati: ${dateText(reward.until)} gacha.` : ""}`);
  }
  if (!lines.length) return null;
  if (!news.rewards.length && !stats.waiting) lines.push(`Keyingi mukofotgacha: yana ${stats.left} ta do'st.`);
  lines.push("", "Havolangiz va hisob — /taklif");
  return lines.join("\n");
}

// Havola bilan kirgan yangi odamga (a'zo bo'lmagan bo'lsa — «a'zo bo'ling» oynasi baribir chiqadi)
export const INVITED_HELLO = "👋 Sizni do'stingiz taklif qildi — xush kelibsiz!";
