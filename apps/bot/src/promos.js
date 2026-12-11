// Aksiya xabarlari (2026-12-10; qoidalar va baza — @yuk/store promos.js). Boshqaruv markazida («Chegirmalar») rejalashtirilgan
// aksiya vaqti kelganda shu yerdan yuboriladi: sarlavha + matn, rasm bo'lsa — rasm izohi bilan. Har 30 soniyada tekshiradi; raqam ulashilganda — darhol (poke).
// Sovg'a (gift) avval beriladi, keyin xabar ketadi (store.claimPromoSend) — «berildi» degan xabar yolg'on bo'lib qolmaydi.
import { existsSync } from "node:fs";
import path from "node:path";
import { GrammyError, InputFile } from "grammy";
import { PROMO_DIR } from "@yuk/store";

export const PROMO_CHECK_MS = 30_000;
const BATCH = 60; // bir aylanishda bitta aksiyadan shuncha odam (har xabar orasida GAP_MS)
const GAP_MS = 100; // ≈ 10 xabar/s — yuk e'lonlari bilan birga ham Telegram chegarasidan (30/s) ancha past
const HELD_WAIT_MS = 30 * 60_000; // ochiq oynasi (Filtr, forma) bor odamni shuncha kutamiz, keyin baribir yuboramiz

const esc = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const dateText = (ms) => new Date(ms).toLocaleDateString("ru-RU", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", year: "numeric" });
const planName = (plan) => (plan === "max" ? "💎 Max" : "⭐ Pro");

// Xabar matni (HTML). granted — store.claimPromoSend natijasi (gift: { plan, until })
export function promoText(promo, granted = null) {
  const lines = [`<b>${esc(promo.title)}</b>`, "", esc(promo.text)];
  if (promo.kind === "gift" && granted?.until) {
    lines.push("", `🎁 ${planName(granted.plan)} obunangiz ${dateText(granted.until)} gacha faol.`);
    // Sovg'a alohida: o'z pulli obunasi joyida qoladi
    if (granted.keeps) lines.push(`${planName(granted.keeps)} obunangiz o'z muddati bilan davom etadi.`);
  }
  return lines.join("\n");
}

// store — @yuk/store; api — bot.api. dir — rasmlar papkasi (testda boshqa). → { runOnce, start, stop }
// held(chatId) — bot.js isBusy: odam hozir botda nimadir qilyapti (Filtr oynasi, forma) — xabar o'rtasiga tushmasin
export function createPromoLoop({ store, api, log = console.log, now = () => Date.now(), everyMs = PROMO_CHECK_MS, dir = PROMO_DIR, gapMs = GAP_MS, batch = BATCH, held = () => false }) {
  let timer = null;
  let running = false;
  let again = false; // poke() aylanish ustiga tushdi — tugashi bilan yana bir marta
  const sleep = (ms) => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : null);

  // Bitta odamga. → true (yetdi) | false (botni bloklagan / chat yo'q) ; boshqa xato — tashlanadi
  async function send(promo, chatId, text) {
    const file = promo.image ? path.join(dir, promo.image) : null;
    try {
      if (file && (promo.tgFile || existsSync(file))) {
        const sent = await api.sendPhoto(chatId, promo.tgFile ?? new InputFile(file), { caption: text, parse_mode: "HTML" });
        const fileId = sent?.photo?.at(-1)?.file_id;
        if (!promo.tgFile && fileId) {
          promo.tgFile = fileId; // keyingilarga qayta yuklanmaydi
          store.setPromoTgFile(promo.id, fileId);
        }
      } else {
        await api.sendMessage(chatId, text, { parse_mode: "HTML", link_preview_options: { is_disabled: true } });
      }
      return true;
    } catch (error) {
      if (error instanceof GrammyError && (error.error_code === 403 || /chat not found|user is deactivated/i.test(error.description ?? ""))) return false;
      throw error;
    }
  }

  async function runOnce() {
    if (running) return { sent: 0, failed: 0 };
    running = true;
    const result = { sent: 0, failed: 0 };
    try {
      // «O'zimga sinab yubor» — adminlarga, hisobga kirmaydi, sovg'a berilmaydi
      for (const promo of store.takePromoTests()) {
        for (const chatId of store.promoTesters()) {
          try {
            await send(promo, chatId, `🧪 <i>Sinov — faqat adminlarga</i>\n\n${promoText(promo)}`);
          } catch (error) {
            log(`Aksiya #${promo.id} sinovi yuborilmadi (${chatId}): ${error.description ?? error.message}`);
          }
        }
      }
      for (const promo of store.duePromos()) {
        let sent = 0;
        let failed = 0;
        // Yetdi → ok; botni bloklagan → yetmadi; boshqa xato (Telegram cheklovi, tarmoq) → keyingi aylanishda yana (3 martagacha)
        const deliver = async (chatId, granted) => {
          try {
            const ok = await send(promo, chatId, promoText(promo, granted));
            store.finishPromoSend(promo.id, chatId, ok);
            if (ok) sent++;
            else failed++;
          } catch (error) {
            store.retryPromoSend(promo.id, chatId);
            log(`Aksiya #${promo.id} yuborilmadi (${chatId}), keyinroq qayta uriniladi: ${error.description ?? error.message}`);
          }
          await sleep(gapMs);
        };
        // 1) Oldin belgilangan, lekin xabari yetmaganlar (sovg'asi allaqachon berilgan — qayta berilmaydi)
        for (const row of store.promoUnsent(promo.id, batch)) await deliver(row.chatId, row.until ? { plan: row.plan, until: row.until } : {});
        // 2) Yangi mos odamlar. Hozir botda ish qilayotgan (ochiq oyna) odam keyingi aylanishga qoladi
        // «faqat yangilar» aksiyasi kutmaydi: odam raqamini hozir ulashdi — sovg'a shu zahoti kelishi kerak
        const waitHeld = !promo.onlyNew && now() - promo.startAt < HELD_WAIT_MS;
        const ids = store.promoPending(promo.id, batch);
        let skipped = 0;
        for (const chatId of ids) {
          if (waitHeld && held(chatId)) {
            skipped++;
            continue;
          }
          const granted = store.claimPromoSend(promo.id, chatId);
          if (!granted) continue; // allaqachon olgan
          await deliver(chatId, granted);
        }
        if (!ids.length && !skipped && store.promoUnsentCount(promo.id) === 0) {
          // Bir martalik aksiya — hamma oldi; muddatli (endAt) — yangi mos odamlarni kutadi
          if (promo.endAt == null && !promo.onlyNew) {
            store.finishPromo(promo.id);
            log(`Aksiya #${promo.id} «${promo.title}» — yuborish tugadi`);
          }
          continue;
        }
        if (!sent && !failed) continue;
        result.sent += sent;
        result.failed += failed;
        log(`Aksiya #${promo.id} «${promo.title}»: ${sent} kishiga yuborildi${failed ? `, ${failed} kishiga yetmadi` : ""}`);
      }
    } catch (error) {
      log(`Aksiyalarni yuborishda xato: ${error.message}`);
    } finally {
      running = false;
    }
    if (again) {
      again = false;
      await runOnce();
    }
    return result;
  }

  // Hozir tekshir (raqam ulashildi — sovg'a 30 soniya kutmasin). Aylanish ketayotgan bo'lsa — u tugashi bilan yana bir marta
  function poke() {
    if (running) again = true;
    else runOnce();
  }

  return {
    runOnce,
    poke,
    start() {
      if (timer) return;
      timer = setTimeout(function tick() {
        runOnce().finally(() => {
          if (timer) timer = setTimeout(tick, everyMs);
        });
      }, everyMs);
    },
    stop() {
      clearTimeout(timer);
      timer = null;
    },
  };
}
