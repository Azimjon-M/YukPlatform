// Guruhlardagi reklama xabari (2026-12-24, Azimjon: «sarvar reklama qilib botimizga tortsin»): guruh a'zosiga foydasi bor —
// HAQIQIY yangi yuklar ro'yxati, raqamlari botda. Begona yuk egasining raqami yozilmaydi (o'zi so'ramagan joydan qo'ng'iroq
// olmasin) va yuk «bizniki» deyilmaydi.
import { vehicleText, weightText } from "./loadText.js";

export const PROMO_LOADS = 5;
const city = (load, side) => String(load?.[`${side}City`] ?? "").replace(/\s*\([^)]*\)$/, "").trim();
// Ro'yxatga kiradigan yuk: ikkala shahri ham aniq va har xil → "Toshkent → Qarshi" | null
export function promoRoute(load) {
  const [from, to] = [city(load, "from"), city(load, "to")];
  return from && to && from !== to ? `${from} → ${to}` : null;
}

const HEADS = ["🚛 Bo'sh mashina bormi? Yangi yuklar:", "📦 Hozirgina chiqqan yuklar:", "🚚 Yuk qidiryapsizmi? So'nggi yarim soatdagi yuklar:"];
// loads — har xil yo'nalishli yuklar; variant — matn har safar bir xil bo'lmasin
export function promoText(loads, { bot, agent, variant = 0 } = {}) {
  const lines = loads.slice(0, PROMO_LOADS).map((load) => `• ${[promoRoute(load), weightText(load.weightT), vehicleText({ ...load, loadingSides: [] })].filter(Boolean).join(" · ")}`);
  return [
    HEADS[variant % HEADS.length],
    ...lines,
    "",
    `📲 Raqamlari va sizning yo'nalishingizdagi yuklar — bepul botda: @${bot}`,
    "📢 Yukingiz bormi? Botga yozing — guruhlarga o'zimiz tarqatamiz.",
    `🤖 Savol bo'lsa, Yuk Ekspert AI yordamchisi Sarvarning lichkasiga yozing: @${agent}`,
  ].join("\n");
}
