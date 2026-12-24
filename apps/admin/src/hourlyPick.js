// Soatlik e'lon guruhlarini tanlash (HourlyGroups.jsx) — React'siz qismi, testlanadi
import { foldText } from "@yuk/shared";

export const PICK_PAGE = 20;
export const PICK_VIEWS = [
  ["all", "Hammasi"],
  ["picked", "Tanlangan"],
  ["fresh", "Hali yozilmagan"],
  ["blocked", "Yozib bo'lmaydi"],
];
const blocked = (g) => g.canSend === false;

// Ko'rinadigan guruhlar: bo'lim + qidiruv (nomi yoki @username, lotin/kirill farqsiz); a'zosi ko'pi tepada
export function pickList(groups, { view = "all", query = "", picked = new Set() } = {}) {
  const q = foldText(query.trim());
  return groups
    .filter((g) => (view === "picked" ? picked.has(g.name) : view === "fresh" ? !g.lastSentAt && !blocked(g) : view === "blocked" ? blocked(g) : true))
    .filter((g) => !q || foldText(`${g.title ?? ""} ${g.name}`).includes(q))
    .sort((a, b) => (b.members ?? 0) - (a.members ?? 0));
}

// «Boshqa N tasi»: hozir tanlanmaganlardan — avval hech yozilmagani, keyin eng oldin yozilgani; yozib bo'lmaydigani olinmaydi
export function nextPick(groups, picked, max) {
  return groups
    .filter((g) => !picked.has(g.name) && !blocked(g) && !g.closed)
    .sort((a, b) => (a.lastSentAt ?? 0) - (b.lastSentAt ?? 0) || (b.members ?? 0) - (a.members ?? 0))
    .slice(0, max)
    .map((g) => g.name);
}
