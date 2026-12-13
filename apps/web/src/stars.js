// «⭐ Yulduzlar» matnlari (StarsCard.jsx) — alohida fayl: node --test .jsx ni o'qiy olmaydi
const PLAN = { pro: "⭐ Pro", max: "💎 Max" };
const PERIOD = { week: "1 hafta", month: "1 oy", year: "1 yil" };
export const offerName = (o) => `${PLAN[o.plan] ?? o.plan} — ${PERIOD[o.period] ?? `${o.days} kun`}`;

// Tarix qatori (StarsPage.jsx): yulduz qayerdan keldi / qayerga ketdi
const KIND = {
  invite_join: "Do'stingiz a'zo bo'ldi", invite_buy: "Do'stingiz obuna sotib oldi", mission: "Missiya bajarildi",
  buy: "Obuna olindi", gift_code: "Sovg'a kodi yaratildi", gift_direct: "Obuna sovg'a qilindi", send: "Yulduz jo'natildi", receive: "Yulduz keldi", refund: "Sovg'a kodi qaytarildi",
  cash: "Sotib olindi", promo: "Promokod", cash_back: "To'lov bekor qilindi",
};
const PERIOD_OF = { week: "1 hafta", month: "1 oy", year: "1 yil" };
export function historyLine(h) {
  const date = new Date(h.at).toLocaleDateString("ru-RU", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit" });
  let what = KIND[h.kind] ?? (h.kind === "admin" ? (h.amount > 0 ? "Yuk Ekspertdan sovg'a" : "Yechildi") : "Yulduz");
  if (h.kind === "buy" && h.ref) {
    const [plan, period] = String(h.ref).split(":");
    what = `${plan === "max" ? "Max" : "Pro"} obuna — ${PERIOD_OF[period] ?? ""}`.trim();
  }
  return `${date} · ${what}`;
}
// Tarix qatoridagi vaqt: kun.oy.yil, soat:daqiqa (Toshkent) — "13.12.2026, 18:16"
export const historyTime = (h) =>
  new Date(h.at).toLocaleString("ru-RU", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
// Tarix qatoridagi nom (sanasiz)
export const historyWhat = (h) => historyLine(h).replace(/^[^·]*·\s*/, "");

// «🎁 Do'stlarni taklif qiling» izohi (InviteCard.jsx): yulduz rejimi yoki eski «Pro kunlari»
export function inviteHint(invite) {
  if (invite.mode === "stars") {
    const parts = [];
    if (invite.joinStars > 0) parts.push(`1 do'st = ${invite.joinStars} ⭐ — u botda «Start» bosib, kanal va guruhimizga a'zo bo'lsa${invite.needPhone ? " va telefon raqamini ulashsa" : ""}.`);
    if (invite.buyStars > 0) parts.push(`Obuna olsa — yana +${invite.buyStars} ⭐.`);
    return parts.join(" ");
  }
  return `Har ${invite.per} ta do'stingiz botga birinchi marta kirib, kanal va guruhimizga a'zo bo'lsa — sizga ${invite.days} kun Pro bepul.${invite.buyDays > 0 ? ` Do'stingiz obuna sotib olsa — yana ${invite.buyDays} kun Pro.` : ""}`;
}

// Naqdga sotib olish (2026-12-12): tayyor miqdorlar va yordamchi chatiga havola (to'lov cheki o'sha yerda qabul qilinadi)
const money = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
export const sumText = (n) => `${money(n)} so'm`;
export const buyAmounts = (buy) => buy.packs ?? [];
export const buyUrl = (buy, stars) =>
  `https://t.me/${buy.support}?text=${encodeURIComponent(`Assalomu alaykum! ${stars} ta yulduz sotib olmoqchiman (${sumText(stars * buy.price)}).`)}`;
export const buyBlockText = (buy) =>
  buy.why === "phone" ? "Sotib olish uchun avval telefon raqamingizni ulashing (Account → Telefon raqam)."
  : buy.why === "sub" ? "Sotib olish uchun kanal va guruhimizga a'zo bo'ling, keyin botda /start ni bosing."
  : buy.why ? "Hozircha sotib olib bo'lmaydi." : null;
