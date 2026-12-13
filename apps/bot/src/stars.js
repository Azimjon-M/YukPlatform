// «⭐ Yulduzlar» matn va tugmalari (2026-12-12; hisob-kitob — @yuk/store stars.js). Bu fayl faqat matn va tugma
// yasaydi — Telegram'ga bog'liq emas (testda oson).
//   /yulduz → balans, qanday yig'iladi, [🛒 Obuna olish] [🎁 Sovg'a qilish] [🔑 Kodni kiritish]
//   Sovg'a: obuna tanlanadi → [🔑 Kod olish] (16 belgili, do'stiga yuboradi) yoki [👤 @username / telefon] (darhol)
//   Kodni olgan odam: /kod XXXX… yoki t.me/<bot>?start=gift_<KOD> yoki Account → «Promokod»
import { InlineKeyboard } from "grammy";
import { STAR_GIFT_PREFIX, formatStarCode, starErrorText } from "@yuk/store";

export const starError = starErrorText;

const esc = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const PLAN = { pro: "⭐ Pro", max: "💎 Max" };
const PERIOD = { week: "1 hafta", month: "1 oy", year: "1 yil" };
const dateText = (ms) => new Date(ms).toLocaleDateString("ru-RU", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", year: "numeric" });
export const offerName = (o) => `${PLAN[o.plan] ?? o.plan} — ${PERIOD[o.period] ?? `${o.days} kun`}`;
const planDays = (r) => (r.plan === "stars" ? `${r.stars} ⭐` : `${PLAN[r.plan] ?? r.plan} (${r.days} kun)`);
export const giftLink = (botUsername, code) => `https://t.me/${String(botUsername).replace(/^@/, "")}?start=${STAR_GIFT_PREFIX}${code}`;

// «/start gift_ABCD…» yoki «/kod abcd-efgh-…» → kod matni | null
const START_RE = new RegExp(`^/start(?:@\\w+)?\\s+${STAR_GIFT_PREFIX}([A-Za-z0-9]{16})\\s*$`, "i");
export const giftFromStart = (text) => START_RE.exec(String(text ?? "").trim())?.[1]?.toUpperCase() ?? null;

// /yulduz oynasi. info — store.starInfo, invite — store.inviteStats. → { text, keyboard }
// Naqdga sotib olish yordamchi akkaunt (Sarvar) chatida: chekni u qabul qiladi (collector opsResponder.js)
const STAR_SUPPORT = (process.env.SUPPORT_USERNAME ?? "YukExperti").replace(/^@/, "").trim();
const sumText = (n) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} so'm`;

export function starScreen(info, invite) {
  const lines = [`⭐ <b>Yulduzlaringiz: ${info.balance}</b>`, ""];
  if (invite?.enabled && invite.mode === "stars") {
    lines.push("<b>Qanday yig'iladi:</b>");
    if (invite.joinStars > 0) lines.push(`• Do'stingiz havolangiz bilan botga kirib, kanal va guruhimizga a'zo bo'lsa${invite.needPhone ? " va telefon raqamini ulashsa" : ""} — <b>+${invite.joinStars} ⭐</b>`);
    if (invite.joinStars > 0 && invite.needPhone) lines.push("⚠️ Do'stingiz <b>kontaktini ulashishi shart</b>.");
    if (invite.buyStars > 0) lines.push(`• Do'stingiz obuna sotib olsa — <b>+${invite.buyStars} ⭐</b>`);
    lines.push("Havolangiz — /taklif", "");
  }
  if (info.offers.length) {
    lines.push("<b>Nimaga almashtiriladi:</b>", ...info.offers.map((o) => `• ${offerName(o)} — <b>${o.stars} ⭐</b>`), "", "Obunani o'zingizga olasiz yoki do'stingizga sovg'a qilasiz.");
  } else lines.push("Yulduzga obuna almashtirish hozircha yoqilmagan — yig'ib turing.");
  if (info.cash?.price > 0) lines.push("", `<b>Sotib olish:</b> ${(info.cash.packs ?? []).map((n) => `${n} ⭐ — ${sumText(n * info.cash.price)}`).join(" · ")}${STAR_SUPPORT ? ` — @${STAR_SUPPORT} ga yozing: to'lab, chekni yuborasiz, tasdiqlangach yulduzlar hisobingizga tushadi.` : "."}`, "⚠️ <b>Aynan paket summasini to'lang.</b> Boshqa summa tushsa, farqi qaytariladi, lekin bu vaqt oladi.");
  const todo = (info.missions ?? []).filter((m) => !m.done);
  if (info.earned?.length) lines.push("", ...info.earned.map((e) => `🎉 Missiya bajarildi: ${esc(e.title)} — <b>+${e.stars} ⭐</b>`));
  if (todo.length) lines.push("", "<b>🎯 Missiyalar:</b>", ...todo.map((m) => `• ${esc(m.title)} — <b>+${m.stars} ⭐</b>${m.need ? ` (${m.have}/${m.need})` : ""}`));
  const open = info.gifts.filter((g) => g.state === "open");
  if (open.length) lines.push("", "<b>Ishlatilmagan kodlaringiz:</b>", ...open.map((g) => `• <code>${formatStarCode(g.code)}</code> — ${planDays(g)}, ${dateText(g.expiresAt)} gacha`));
  const keyboard = new InlineKeyboard();
  if (info.offers.length) keyboard.text("🛒 Obuna olish", "st:buy").text("🎁 Sovg'a qilish", "st:gift").row();
  keyboard.text("🔑 Sovg'a kodini kiritish", "st:code");
  if (info.cash?.price > 0 && STAR_SUPPORT) keyboard.row().url("💳 Yulduz sotib olish", `https://t.me/${STAR_SUPPORT}?text=${encodeURIComponent("Assalomu alaykum! Yulduz sotib olmoqchiman.")}`);
  return { text: lines.join("\n"), keyboard };
}

// Obuna tanlash (o'ziga — mode "b", sovg'a — "g")
export function offersScreen(info, mode) {
  const keyboard = new InlineKeyboard();
  for (const o of info.offers) keyboard.text(`${offerName(o)} · ${o.stars} ⭐${info.balance < o.stars ? " 🔒" : ""}`, `st:${mode}:${o.plan}:${o.period}`).row();
  keyboard.text("⬅️ Orqaga", "st:home");
  const head = mode === "g" ? "🎁 <b>Qaysi obunani sovg'a qilasiz?</b>" : "🛒 <b>Qaysi obunani olasiz?</b>";
  return { text: `${head}\n\nSizda: <b>${info.balance} ⭐</b>`, keyboard };
}

export function confirmBuyScreen(offer, balance) {
  return {
    text: `🛒 <b>${offerName(offer)}</b> — ${offer.stars} ⭐\n\nSizda ${balance} ⭐ bor, xariddan keyin ${balance - offer.stars} ⭐ qoladi. Olasizmi?`,
    keyboard: new InlineKeyboard().text("✅ Ha, olaman", `st:by:${offer.plan}:${offer.period}`).text("❌ Yo'q", "st:home"),
  };
}

export function giftHowScreen(offer) {
  return {
    text:
      `🎁 <b>${offerName(offer)}</b> — ${offer.stars} ⭐\n\nQanday sovg'a qilasiz?\n\n` +
      "🔑 <b>Kod</b> — 16 belgili bir martalik kod olasiz va do'stingizga yuborasiz. U kodni botga yozadi.\n" +
      "👤 <b>Username yoki telefon</b> — do'stingiz botdan foydalanayotgan bo'lsa, obuna unga darhol beriladi.",
    keyboard: new InlineKeyboard()
      .text("🔑 Kod olish", `st:gc:${offer.plan}:${offer.period}`).row()
      .text("👤 Username yoki telefon bo'yicha", `st:gu:${offer.plan}:${offer.period}`).row()
      .text("⬅️ Orqaga", "st:gift"),
  };
}

// Kod yaratildi. made — store.createStarGift
export function giftCodeScreen(made, botUsername) {
  const link = giftLink(botUsername, made.code);
  const share = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(`🎁 Sizga Yuk Ekspertda ${planDays(made)} sovg'a! Havolani bosing yoki botga kodni yozing: ${formatStarCode(made.code)}`)}`;
  return {
    text:
      `🎁 <b>Sovg'a kodi tayyor</b> — ${planDays(made)}\n\n<code>${formatStarCode(made.code)}</code>\n\n` +
      `Do'stingizga yuboring: u havolani bosadi yoki botga <code>/kod ${formatStarCode(made.code)}</code> deb yozadi.\n` +
      `Kod <b>bir marta</b> ishlaydi, ${dateText(made.expiresAt)} gacha. Ishlatilmasa — yulduzlar o'zi qaytadi; bekor qilish: /yulduz.\n\nQoldi: ${made.balance} ⭐`,
    keyboard: new InlineKeyboard().url("📤 Do'stimga yuborish", share).row().text("↩️ Kodni bekor qilish", `st:x:${made.code}`),
  };
}

export const boughtText = (r) => (r.waits ? `✅ <b>${planDays(r)} navbatga qo'shildi.</b>\nHozirgi kattaroq obunangiz tugagach (${dateText(r.startsAt)}) boshlanadi va ${dateText(r.until)} gacha ishlaydi.` : `✅ <b>${planDays(r)} yoqildi!</b>\nObuna muddati: ${dateText(r.until)} gacha.`) + `\nQoldi: ${r.balance} ⭐`;
export const redeemedText = (r) => r.stars ? `🎁 <b>${r.starCode ? "Kod" : "Promokod"} qabul qilindi: +${r.stars} ⭐</b>${r.from ? `\nKimdan: ${r.from}` : ""}\nBalansingiz: ${r.balance} ⭐` : `🎁 <b>Sovg'a qabul qilindi — ${planDays(r)}!</b>${r.from ? `\nKimdan: ${r.from}` : ""}\nObuna muddati: ${dateText(r.until)} gacha.`;
export const giftedText = (r) => `✅ <b>${r.to ?? "Do'stingiz"}ga ${planDays(r)} sovg'a qilindi!</b>\nUnga bot xabar yozadi.\nQoldi: ${r.balance} ⭐`;
export const ASK_TARGET = "👤 Kimga sovg'a qilasiz? <b>@username</b> yoki <b>telefon raqamini</b> yozing.\n\nU botimizdan foydalanayotgan bo'lishi kerak. Bekor qilish — /yulduz";
export const ASK_CODE = "🔑 Promokodni yozing (sovg'a kodi — 16 belgi, masalan: <code>ABCD-EFGH-JKLM-NPQR</code>).\n\nBekor qilish — /yulduz";

// Yangiliklar (store.takeStarNews) → matn | null
export function starNewsText(news) {
  const lines = [];
  const joins = news.filter((n) => n.type === "earn" && n.why === "join");
  if (joins.length) {
    const sum = joins.reduce((a, n) => a + n.stars, 0);
    lines.push(`🎉 ${joins.length === 1 ? "Siz taklif qilgan do'stingiz" : `Siz taklif qilgan ${joins.length} ta do'stingiz`} kanal va guruhga a'zo bo'ldi — <b>+${sum} ⭐</b>`);
  }
  for (const n of news) {
    if (n.type === "earn" && n.why === "buy") lines.push(`🎉 Do'stingiz obuna sotib oldi — <b>+${n.stars} ⭐</b>`);
    else if (n.type === "earn" && n.why !== "join") lines.push((n.stars > 0 ? `🎁 Sizga <b>+${n.stars} ⭐</b> sovg'a qilindi!` : `⭐ Hisobingizdan ${-n.stars} ⭐ yechildi.`) + (n.note ? `\n${esc(n.note)}` : ""));
    else if (n.type === "gift") lines.push(`🎁 <b>Sizga ${planDays(n)} sovg'a qilindi!</b>${n.from ? `\nKimdan: ${n.from}` : ""}${n.until ? `\nObuna muddati: ${dateText(n.until)} gacha.` : ""}`);
    else if (n.type === "used") lines.push(`🎁 Sovg'a kodingiz ishlatildi — ${planDays(n)}${n.by ? ` (${n.by})` : ""}.`);
    else if (n.type === "refund") lines.push(`↩️ Sovg'a kodingiz ishlatilmadi (${planDays(n)}) — <b>${n.stars} ⭐</b> qaytarildi.`);
  }
  if (!lines.length) return null;
  const earned = news.some((n) => n.type === "earn" || n.type === "refund");
  if (earned) lines.push("", `Jami: <b>${news.at(-1).balance} ⭐</b> — /yulduz`);
  return lines.join("\n");
}
