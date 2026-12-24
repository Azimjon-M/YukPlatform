// Soatlik e'longa yaraydigan matnmi (store hourlyAds.js) → raqamlari | null. Bitta aniq yuk, telefoni bor, qisqa, yo'nalishi bizniki
// (O'zbekiston va qo'shnilar), ichida havola yo'q (guruh botlari havolali xabarni o'chiradi) va «yopildi» demagan
import { parseByRules } from "@yuk/parser";
import { hasAdLink, routeInScope } from "@yuk/shared";

const MAX_LENGTH = 300;
export function hourlyAdPhones(text) {
  const body = String(text ?? "").trim();
  if (!body || body.length > MAX_LENGTH || body.includes("@") || hasAdLink(body)) return null;
  const { postType, confident, loads } = parseByRules(body);
  const load = loads?.[0];
  if (postType !== "yuk_bor" || !confident || loads.length !== 1 || !load.phones?.length || !routeInScope(load)) return null;
  const known = (side) => load[`${side}City`] || load[`${side}Region`];
  return known("from") && known("to") ? load.phones : null;
}
