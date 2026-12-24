// Tarqatilgan e'lonimiz guruhdan o'chirilganda — nega? Guruh boti odatda darhol javob yozadi: «yozish pullik»,
// «avval 5 ta odam qo'shing», «kanalimizga a'zo bo'ling» (2026-12-24). Matn o'zbek (lotin / kirill) yoki rus tilida.
import { foldText } from "@yuk/shared";

// Tartib muhim: «odam qo'shing yoki to'lang» — avval odam qo'shish. foldText kirillni lotinga o'giradi, apostrofni tashlaydi
const REASONS = [
  [/(odam|azo|dost|kishi|inson)\S*\s+(\S+\s+){0,2}(qosh|qush|taklif)|dobav\S*\s+(\S+\s+){0,2}(chelovek|lyud|uchastnik|druz)|priglas/, "odam qo'shishni so'rayapti"],
  [/kanal\S*\s+(\S+\s+){0,4}(azo|obuna)|obuna\s+bol|podpi[sš]/, "kanalga a'zo bo'lishni so'rayapti"],
  [/pullik|pulli\b|tolov|tulov|oplat|platn|sotib ol/, "yozish pullik"],
];

// → sabab matni | null (javob yo'q yoki tushunarsiz)
export function removalReason(reply) {
  const text = foldText(reply ?? "");
  return text ? (REASONS.find(([re]) => re.test(text))?.[1] ?? null) : null;
}
