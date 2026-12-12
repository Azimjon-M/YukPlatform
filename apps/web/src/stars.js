// «⭐ Yulduzchalar» matnlari (StarsCard.jsx) — alohida fayl: node --test .jsx ni o'qiy olmaydi
const PLAN = { pro: "⭐ Pro", max: "💎 Max" };
const PERIOD = { week: "1 hafta", month: "1 oy", year: "1 yil" };
export const offerName = (o) => `${PLAN[o.plan] ?? o.plan} — ${PERIOD[o.period] ?? `${o.days} kun`}`;

// Bo'lim ostidagi izoh: qanday yig'iladi va nimaga almashtiriladi
export function starHint(stars) {
  const parts = [];
  if (stars.earn?.joinStars > 0) parts.push(`Do'stingiz havolangiz bilan kirib, kanal va guruhimizga a'zo bo'lsa — +${stars.earn.joinStars} ⭐.`);
  if (stars.earn?.buyStars > 0) parts.push(`Do'stingiz obuna sotib olsa — +${stars.earn.buyStars} ⭐.`);
  parts.push(stars.offers.length ? "Yulduzchaga obuna olasiz — o'zingizga yoki do'stingizga sovg'a." : "Yulduzchaga obuna almashtirish hozircha yoqilmagan — yig'ib turing.");
  return parts.join(" ");
}

// «🎁 Do'stlarni taklif qiling» izohi (InviteCard.jsx): yulduzcha rejimi yoki eski «Pro kunlari»
export function inviteHint(invite) {
  if (invite.mode === "stars") {
    const parts = [];
    if (invite.joinStars > 0) parts.push(`Do'stingiz botga birinchi marta kirib, kanal va guruhimizga a'zo bo'lsa — sizga +${invite.joinStars} ⭐.`);
    if (invite.buyStars > 0) parts.push(`Do'stingiz obuna sotib olsa — yana +${invite.buyStars} ⭐.`);
    parts.push("Yulduzchaga obuna olasiz — pastdagi «⭐ Yulduzchalar» bo'limida.");
    return parts.join(" ");
  }
  return `Har ${invite.per} ta do'stingiz botga birinchi marta kirib, kanal va guruhimizga a'zo bo'lsa — sizga ${invite.days} kun Pro bepul.${invite.buyDays > 0 ? ` Do'stingiz obuna sotib olsa — yana ${invite.buyDays} kun Pro.` : ""}`;
}
