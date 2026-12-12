// Bank botining kirim xabarlari (2026-12-12): asosiy akkauntga @HUMOcardbot yozadigan «🎉 To'ldirish» xabarlaridan
// summa, vaqt va «📍» qatori (pul qaysi ilovadan keldi) olinadi → store.addBankIncome → store.matchBankIncomes
// (ochiq to'lov cheki bilan solishtirib, mos kelsa tasdiqlaydi). Qoldiq («💰») va karta raqami («💳») O'QILMAYDI va
// hech qayerga yozilmaydi; xabar matni logga ham chiqmaydi.
//
//   🎉 To'ldirish
//   ➕ 10.000,00 UZS
//   📍 ZOOMRAD P2P VISA2HUM
//   💳 HUMOCARD *0000
//   🕓 12:17 12.12.2026
//   💰 …
import { tashkentMs } from "@yuk/store";

// «10.000,00» / «1 250 000,50» / «49000» → so'm (butun)
function sumOf(text) {
  const clean = String(text).replace(/[\s .]/g, "").replace(/,\d{1,2}$/, "");
  return /^\d{3,12}$/.test(clean) ? Number(clean) : null;
}

// Xabar matni → { amount, paidAt, via } | null (kirim emas yoki tushunilmadi). Faqat UZS kirimlari
export function parseBankIncome(text) {
  const lines = String(text ?? "").split("\n").map((l) => l.trim());
  const plus = lines.find((l) => l.startsWith("➕"));
  const time = lines.find((l) => l.startsWith("🕓"));
  if (!plus || !time) return null;
  const money = plus.match(/^➕\s*([\d\s .,]+?)\s*(UZS|so['ʻ’]?m|сум)\b/i);
  const when = time.match(/(\d{1,2}):(\d{2})\s+(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  const amount = money ? sumOf(money[1]) : null;
  if (!amount || !when) return null;
  const [h, mi, d, mo, y] = when.slice(1).map(Number);
  if (h > 23 || mi > 59 || d < 1 || d > 31 || mo < 1 || mo > 12) return null;
  const place = lines.find((l) => l.startsWith("📍"));
  return { amount, paidAt: tashkentMs(y, mo, d, h, mi), via: place ? place.replace(/^📍\s*/, "").slice(0, 80) || null : null };
}

// Yozgan odam aynan bank boti ekanini tekshirish shart: aks holda istalgan odam akkauntga «To'ldirish» matnini
// yozib, soxta kirim yasashi mumkin edi. sender — { bot, username } (Telegram bergan)
export const isBankBot = (sender, username) =>
  Boolean(sender?.bot) && String(sender?.username ?? "").toLowerCase() === String(username ?? "").replace(/^@/, "").toLowerCase();

// Bitta xabar: { id, text, sender, out } → "saved" | "known" | null (bank xabari emas)
export function takeBankMessage(message, { store, bot, log = () => {} }) {
  if (!message || message.out || !isBankBot(message.sender, bot)) return null;
  const income = parseBankIncome(message.text);
  if (!income) return null;
  if (!store.addBankIncome({ msgId: message.id, ...income })) return "known";
  const matched = store.matchBankIncomes();
  log(`🏦 Bank kirimi yozildi: ${income.amount} so'm${matched.length ? ` — to'lov #${matched.map((p) => p.id).join(", #")} shu bilan tasdiqlandi` : ""}`);
  return "saved";
}
