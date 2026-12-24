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

// Telegram xato kodi yoki tizim yozuvi → odamga tushunarli sabab
const REASONS = [
  [/USER_BANNED_IN_CHANNEL/, "Telegram yozdirmadi: akkaunt cheklangan yoki shu guruhda taqiqlangan"],
  [/CHAT_WRITE_FORBIDDEN|CHAT_SEND_PLAIN_FORBIDDEN|CHAT_RESTRICTED/, "guruhda yozish yopiq"],
  [/CHAT_ADMIN_REQUIRED/, "faqat adminlar yoza oladi"],
  [/USER_NOT_PARTICIPANT|CHANNEL_PRIVATE|CHAT_GUEST_SEND_FORBIDDEN/, "akkaunt guruhga a'zo emas"],
  [/PEER_FLOOD|USER_RESTRICTED/, "Telegram akkauntni spam deb chekladi"],
  [/Telegram akkauntni chekladi/, "yuborilmadi: himoya tarqatishni to'xtatdi"],
];
export const reasonText = (note) => (note ? (REASONS.find(([re]) => re.test(note))?.[1] ?? note) : null);

export const slowText = (sec) => (!sec ? null : sec < 60 ? `${sec} soniyada 1 ta xabar` : sec < 3600 ? `${Math.round(sec / 60)} daqiqada 1 ta xabar` : `${Math.round(sec / 3600)} soatda 1 ta xabar`);

// E'lonning bitta guruhdagi holati → { tone, icon, text }
export function sendStatus(g) {
  if (g.state === "sent") {
    if (g.checking) return { tone: "neutral", icon: "🔎", text: "yuborildi, turgani tekshirilyapti" };
    return g.checkedAt ? { tone: "good", icon: "✅", text: "yuborildi va guruhda turibdi" } : { tone: "good", icon: "✅", text: "yuborildi, turgani hali tekshirilmagan" };
  }
  const why = reasonText(g.note);
  return {
    queued: { tone: "neutral", icon: "⏳", text: "navbatda, hali yuborilmadi" },
    failed: { tone: "critical", icon: "⛔", text: why ?? "yuborilmadi" },
    skipped: { tone: "neutral", icon: "➖", text: why ?? "yuborilmadi" },
    gone: { tone: "critical", icon: "🗑", text: `yuborildi, lekin guruh o'chirdi${why ? `: ${why}` : ""}` },
    removing: { tone: "neutral", icon: "⏳", text: "yuborilgan edi, o'chirilyapti" },
    removed: { tone: "neutral", icon: "↩️", text: "yuborildi, keyin o'zimiz o'chirdik" },
  }[g.state] ?? { tone: "neutral", icon: "•", text: g.state };
}

// Guruhning umumiy holati: ok | slow | blocked | unknown. Telegram «yozsa bo'ladi» desa ham oxirgi urinish rad etilgan bo'lsa — blocked
export function groupHealth(g, result) {
  const last = result?.last;
  const refused = last?.state === "failed" && /BANNED|FORBIDDEN|RESTRICTED|ADMIN_REQUIRED/.test(last.note ?? "");
  if (g.canSend === false) return { id: "blocked", tone: "critical", icon: "⛔", text: reasonText(g.note) ?? "yozib bo'lmaydi" };
  if (refused) return { id: "blocked", tone: "critical", icon: "⛔", text: `oxirgi urinish: ${reasonText(last.note)}` };
  if (g.canSend == null) return { id: "unknown", tone: "neutral", icon: "❔", text: "hali tekshirilmagan" };
  if (g.slowSec) return { id: "slow", tone: "neutral", icon: "⏱", text: `cheklov: ${slowText(g.slowSec)}` };
  return { id: "ok", tone: "good", icon: "✅", text: "yozsa bo'ladi, cheklov yo'q" };
}
