// Soatlik e'lon guruhlarini tanlash (HourlyGroups.jsx) — React'siz qismi, testlanadi
import { foldText } from "@yuk/shared";

export const PICK_PAGE = 20;
export const PICK_VIEWS = [
  ["all", "Hammasi"],
  ["picked", "Tanlangan"],
  ["fresh", "Hali yozilmagan"],
  ["blocked", "Yozib bo'lmaydi"],
];

// Ko'rinadigan guruhlar: bo'lim + qidiruv (nomi yoki @username, lotin/kirill farqsiz); a'zosi ko'pi tepada
export function pickList(groups, { view = "all", query = "", picked = new Set(), results = {} } = {}) {
  const blocked = (g) => groupHealth(g, results[g.name]).id === "blocked";
  const q = foldText(query.trim());
  return groups
    .filter((g) => (view === "picked" ? picked.has(g.name) : view === "fresh" ? !g.lastSentAt && !blocked(g) : view === "blocked" ? blocked(g) : true))
    .filter((g) => !q || foldText(`${g.title ?? ""} ${g.name}`).includes(q))
    .sort((a, b) => (b.members ?? 0) - (a.members ?? 0));
}

// «Boshqa N tasi»: hozir tanlanmaganlardan — avval hech yozilmagani, keyin eng oldin yozilgani; xabarimizni o'chirgan guruhlar
// oxirida. Yozib bo'lmaydigani olinmaydi, lekin «taqiqlangan» javobi 3 kundan keyin qayta sinaladi (akkaunt cheklovi vaqtincha)
const RETRY_MS = 3 * 24 * 60 * 60 * 1000;
export function nextPick(groups, picked, max, results = {}, now = Date.now()) {
  const usable = (g) => {
    const h = groupHealth(g, results[g.name]);
    return h.id !== "blocked" || (h.refused && now - h.at > RETRY_MS);
  };
  const gone = (g) => Number(groupHealth(g, results[g.name]).id === "gone");
  return groups
    .filter((g) => !picked.has(g.name) && !g.closed && usable(g))
    .sort((a, b) => gone(a) - gone(b) || (a.lastSentAt ?? 0) - (b.lastSentAt ?? 0) || (b.members ?? 0) - (a.members ?? 0))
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

// Guruhning umumiy holati: ok | slow | gone | blocked | unknown. Telegram «yozsa bo'ladi» desa ham oxirgi urinish rad etilgan yoki
// guruh xabarimizni sababi bilan (pullik, odam qo'shish) o'chirgan bo'lsa — blocked. at — o'sha voqea vaqti
export function groupHealth(g, result) {
  const last = result?.last;
  if (g.canSend === false) return { id: "blocked", tone: "critical", icon: "⛔", text: reasonText(g.note) ?? "yozib bo'lmaydi" };
  if (last?.state === "failed" && /BANNED|FORBIDDEN|RESTRICTED|ADMIN_REQUIRED/.test(last.note ?? "")) return { id: "blocked", refused: true, at: last.at, tone: "critical", icon: "⛔", text: /BANNED/.test(last.note) ? "Telegram yozdirmadi (cheklov yoki taqiq)" : reasonText(last.note) };
  if (last?.state === "gone") {
    const at = result.goneAt ?? last.at;
    return result.goneNote
      ? { id: "blocked", at, tone: "critical", icon: "🗑", text: `o'chirgan: ${reasonText(result.goneNote)}` }
      : { id: "gone", at, tone: "warning", icon: "🗑", text: "oxirgi xabarimizni o'chirgan" };
  }
  if (g.canSend == null) return { id: "unknown", tone: "neutral", icon: "❔", text: "hali tekshirilmagan" };
  if (g.slowSec) return { id: "slow", tone: "neutral", icon: "⏱", text: `limit: ${slowText(g.slowSec)}` };
  return { id: "ok", tone: "good", icon: "✅", text: "yozsa bo'ladi, limit yo'q" };
}
// Limit alohida ham ko'rinsin: holat boshqa sabab bilan band bo'lsa (⛔ / 🗑)
export const limitText = (g, health) => (g.slowSec && health.id !== "slow" ? `limit: ${slowText(g.slowSec)}` : null);
export const resultText = (r) => (r ? [r.sent && `${r.sent} ta yuborilgan`, r.failed && `${r.failed} ta rad etilgan`, r.gone && `${r.gone} tasi o'chirilgan`].filter(Boolean).join(", ") : "hali yozmaganmiz");

// Tarix ro'yxatidagi bitta qator: e'lon matni bir qatorda va qisqa natija. on — o'chgani ma'lum bo'lmagani,
// sure — turgani Telegram'dan tasdiqlangani, out — yuborilgani,
// rest — yuborilmagani / navbatdagisi. Guruhlar: avval turganlari, ichida yuborilgan vaqti bo'yicha
const OUT = ["sent", "gone", "removing", "removed"];
export function adSummary(ad) {
  const byTime = (a, b) => (a.sentAt ?? 0) - (b.sentAt ?? 0);
  const out = ad.groups.filter((g) => OUT.includes(g.state)).sort((a, b) => (b.state === "sent") - (a.state === "sent") || byTime(a, b));
  const rest = ad.groups.filter((g) => !OUT.includes(g.state));
  const on = out.filter((g) => g.state === "sent").length;
  const sure = out.filter((g) => g.state === "sent" && g.checkedAt).length;
  const queued = rest.filter((g) => g.state === "queued").length;
  const times = out.map((g) => g.sentAt).filter(Boolean);
  const result = queued
    ? { tone: "neutral", text: `⏳ ${out.length}/${out.length + queued} guruh` }
    : !out.length
      ? { tone: "critical", text: "yuborilmadi" }
      : on
        ? { tone: "good", text: `${out.length} guruhga` }
        : { tone: "neutral", text: "o'chirilgan" };
  return {
    title: ad.text?.replace(/\s*\n\s*/g, " ").trim() || "(matni bazadan o'chgan)",
    out,
    rest,
    on,
    sure,
    queued,
    result,
    firstAt: times.length ? Math.min(...times) : null,
    lastAt: times.length ? Math.max(...times) : null,
  };
}

// «Kimdan olingan» → { text, url } | null
export function adFrom(from) {
  if (!from) return null;
  const at = from.username && !/^-?\d/.test(from.username) ? `@${from.username}` : null;
  const name = from.name ?? at ?? "yopiq guruh";
  const text = [name, at && at !== name ? `(${at})` : null, from.sender ? `· yozgan: @${from.sender.replace(/^@/, "")}` : null].filter(Boolean).join(" ");
  return { text, url: at ? `https://t.me/${at.slice(1)}` : null };
}
