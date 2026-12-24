// «📣 E'lon #3 — guruhlarga tarqatilyapti: 12/20» — yuk beruvchining chatidagi holat xabari (2026-12-24, Azimjon: «botda
// to'xtatish btn'li, e'lon ID langan bo'lsin, sababi yana e'lon bera olsin»). Har e'londa alohida xabar, ichidagi son
// o'zgarib turadi. Tarqatilayotganda — [⛔ To'xtatish] (chiqqanlari o'chirilmaydi), tugagach — [🔁 Qayta tarqatish].
// Holat bazadan (@yuk/store shares.js shareCards): e'lon ilovadan yoki saytdan berilgan bo'lsa ham xabar shu yerga keladi,
// bot qayta yoqilsa ham davom etadi.
import { InlineKeyboard } from "grammy";
import { escapeHtml } from "./format.js";

export const SHARE_CALLBACKS = { stop: /^yb:stop:(\d+)$/, again: /^yb:again:(\d+)$/ };

// shareCards() bitta qatori → "off" (tarqatilmadi) | "stopped" | "wait" (hali boshlanmagan) | "run" | "done"
export function cardState(card, now = Date.now()) {
  if (card.mode === "off") return "off";
  if (card.stopped) return "stopped";
  if (card.queued) return card.groups === 0 && card.dueAt - now > 5_000 ? "wait" : "run";
  return "done";
}

export function cardText(card, { now = Date.now(), details = false } = {}) {
  const name = `<b>E'lon #${card.no}</b>`;
  const state = cardState(card, now);
  if (state === "off") return `🚫 ${name} yuk guruhlariga tarqatilmadi.`;
  if (state === "wait") {
    const sec = Math.round((card.dueAt - (card.startedAt ?? now)) / 1000);
    return `📣 ${name} — ${card.total} ta yuk guruhiga ${sec >= 60 ? `${Math.round(sec / 60)} daqiqadan` : `${sec} soniyadan`} keyin tarqatiladi.`;
  }
  if (state === "run") return `📣 ${name} — yuk guruhlariga tarqatilyapti: <b>${card.groups}/${card.total}</b>\nYuk ketgan bo'lsa — «⛔ To'xtatish».`;
  const lines = [
    state === "stopped"
      ? `⛔ ${name} to'xtatildi: ${card.groups} ta yuk guruhiga chiqdi.`
      : `✅ ${name} — ${card.groups}${card.groups < card.total ? `/${card.total}` : ""} ta yuk guruhiga chiqdi.`,
  ];
  if (state === "done" && !card.groups && card.issues[0]) lines.push(`Sababi: ${escapeHtml(card.issues[0].note ?? "yuborilmadi")}.`);
  if (card.gone) lines.push(`🔎 ${card.gone} tasida guruh xabarni o'chirdi.`);
  // Guruhlar nomi va sababi — faqat adminga (yuk beruvchiga keraksiz)
  if (details && state === "done" && card.issues.length) lines.push("", ...card.issues.slice(0, 25).map((i) => `• ${escapeHtml(i.target)} — ${escapeHtml(i.note ?? "yuborilmadi")}`));
  if (details && !card.checking && card.alive) lines.push("", `🔎 10 daqiqadan keyin ${card.alive} tasida turibdi.`);
  return lines.join("\n");
}

export function cardKeyboard(card, now = Date.now()) {
  const state = cardState(card, now);
  if (state === "off") return undefined;
  if (state === "wait" || state === "run") return new InlineKeyboard().text("⛔ To'xtatish", `yb:stop:${card.postId}`);
  return new InlineKeyboard().text("🔁 Qayta tarqatish", `yb:again:${card.postId}`);
}

const AGAIN_ERRORS = {
  missing: "Bu e'lonni qayta tarqatib bo'lmaydi — yangisini yozing",
  old: "Bu e'lon eskirgan — yangisini yozing",
  running: "Hozir tarqatilyapti",
  off: "Hozir guruhlarga tarqatib bo'lmayapti. Birozdan keyin urinib ko'ring",
};
export const againError = (result) => (result.reason === "early" ? `⏳ Yana ${Math.ceil(result.waitMs / 60_000)} daqiqadan keyin qayta tarqatsa bo'ladi` : AGAIN_ERRORS[result.reason]);

// Holat xabarlarini yozib / yangilab turadi. detailsFor(chatId) — guruhlar ro'yxati ham ko'rsatilsinmi (admin)
export function createShareCards({ api, store, detailsFor = () => false, log = console.log, now = Date.now }) {
  const shown = new Map(); // postId → oxirgi yozilgan ko'rinish (o'zgarmasa Telegram'ga so'rov ketmaydi)
  let timer = null;
  let running = null;

  async function update(card) {
    const text = cardText(card, { now: now(), details: detailsFor(card.chatId) });
    const reply_markup = cardKeyboard(card, now());
    const view = `${text}|${JSON.stringify(reply_markup ?? null)}`;
    // Yakunlandi: navbat bo'sh va guruhdagi xabarlar tekshirib bo'lingan
    const done = !card.queued && !card.checking;
    const options = { parse_mode: "HTML", reply_markup, link_preview_options: { is_disabled: true } };
    if (shown.get(card.postId) !== view) {
      try {
        if (card.cardId) await api.editMessageText(card.chatId, card.cardId, text, options);
        else store.saveShareCard(card.postId, { cardId: (await api.sendMessage(card.chatId, text, options)).message_id });
      } catch (error) {
        const reason = error.description ?? error.message;
        if (error.error_code === 429 || error.error_code == null) return; // keyingi safar
        // Odam xabarni o'chirgan yoki botni ochmagan (ilovadan bergan) — bu e'longa boshqa yozilmaydi
        if (!/message is not modified/i.test(reason)) {
          log(`E'lon #${card.postId} holati yozilmadi (${card.chatId}): ${reason}`);
          store.saveShareCard(card.postId, { done: true });
          return;
        }
      }
      shown.set(card.postId, view);
    }
    if (done) {
      store.saveShareCard(card.postId, { done: true });
      shown.delete(card.postId);
    }
  }

  // postId — faqat shu e'lon (tugma bosildi). Navbat bilan: bir e'longa ikki xabar yozilib qolmasin
  function run(postId = null) {
    const turn = (running ?? Promise.resolve()).then(async () => {
      for (const card of store.shareCards(postId)) await update(card);
    });
    const settled = turn.catch((error) => log(`E'lon holatini yangilashda xato: ${error.message}`)).then(() => running === settled && (running = null));
    running = settled;
    return settled;
  }

  return {
    run,
    start(everyMs = 3_000) {
      timer ??= setInterval(() => running ?? run(), everyMs);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
  };
}
