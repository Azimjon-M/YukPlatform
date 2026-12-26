// Sarvarga kelgan shaxsiy xabarlar: matnsiz turlarini tushunarli qilish va o'tkazib yuborilganlarini topish (2026-12-24,
// Azimjon: «suhbatlashishga nima to'sqinlik qilsa ko'rib chiq»).
const DAY = 24 * 60 * 60 * 1000;
export const TELEGRAM_ID = "777000"; // Telegram'ning o'zi (kirish kodlari) — unga javob yozilmaydi

// Matnsiz xabar → Claude o'qiydigan qisqa izoh | null. Ovoz va rasm (chek) alohida yo'ldan boradi
export function mediaText(m) {
  const media = m?.media;
  switch (media?.className) {
    case "MessageMediaContact": {
      const phone = String(media.phoneNumber ?? "").replace(/[^\d+]/g, "");
      return `[Kontakt yubordi: ${[media.firstName, media.lastName].filter(Boolean).join(" ") || "ismsiz"}${phone ? `, ${phone.startsWith("+") ? phone : `+${phone}`}` : ""}]`;
    }
    case "MessageMediaGeo":
    case "MessageMediaGeoLive":
    case "MessageMediaVenue": {
      const { lat, long } = media.geo ?? {};
      return `[Lokatsiya yubordi${media.title ? `: ${media.title}${media.address ? `, ${media.address}` : ""}` : ""}${lat != null ? ` (${Number(lat).toFixed(4)}, ${Number(long).toFixed(4)})` : ""}]`;
    }
    case "MessageMediaDocument": {
      const attr = (name) => (media.document?.attributes ?? []).find((a) => a.className === name);
      const sticker = attr("DocumentAttributeSticker");
      if (sticker) return `[Stiker yubordi${sticker.alt ? `: ${sticker.alt}` : ""}]`;
      if (attr("DocumentAttributeAnimated")) return "[GIF yubordi]";
      if (attr("DocumentAttributeVideo")) return "[Video yubordi — sen videoni ko'ra olmaysan, nima haqidaligini yozishini so'ra]";
      const file = attr("DocumentAttributeFilename")?.fileName;
      return `[Fayl yubordi${file ? `: ${file}` : ""} — ichini ko'ra olmaysan]`;
    }
    default:
      return null;
  }
}

// Javobsiz qolgan shaxsiy xabarlar (qayta ishga tushish yoki aloqa uzilishi paytida kelganlari) → GramJS xabarlari:
//  - o'qilmaganlari;
//  - o'qilgan, lekin javob yozilmaganlari (2026-12-26: Sarvar o'chiq paytda telefonda ochilgan ikki xabar javobsiz qoldi) —
//    oxirgi javobimizdan keyingilari; handled — Sarvar avval qabul qilganlari (qayta javob bo'lmasin); egasiniki kirmaydi
//    (eski buyrug'i kech bajarilib ketmasin); 5 daqiqadan yangisi kutadi — balki telefonda javob yozilyapti.
// Hamma dialog ko'riladi: 200 dan ortiq faol guruh shaxsiy suhbatlarni ro'yxat pastiga surib yuboradi.
// Bir sutkadan eskisiga kech javob yozilmaydi.
export async function missedMessages(client, { now = Date.now(), maxAgeMs = DAY, perChat = 10, handled = new Set(), ownerId = null, readGraceMs = 5 * 60_000 } = {}) {
  const out = [];
  for await (const dialog of client.iterDialogs({})) {
    if (!dialog.isUser || dialog.entity?.bot || dialog.entity?.self || String(dialog.entity?.id) === TELEGRAM_ID) continue;
    const fresh = (m) => !m.out && m.className === "Message" && now - m.date * 1000 < maxAgeMs;
    if (dialog.unreadCount > 0) {
      const messages = await client.getMessages(dialog.inputEntity, { limit: Math.min(dialog.unreadCount, perChat) });
      out.push(...messages.filter(fresh));
      continue;
    }
    const last = dialog.message;
    if (!last || !fresh(last) || handled.has(last.id) || String(dialog.entity?.id) === ownerId || now - last.date * 1000 < readGraceMs) continue;
    const messages = await client.getMessages(dialog.inputEntity, { limit: perChat });
    const answered = messages.findIndex((m) => m.out);
    out.push(...(answered < 0 ? messages : messages.slice(0, answered)).filter((m) => fresh(m) && !handled.has(m.id)));
  }
  return out.sort((a, b) => a.date - b.date || a.id - b.id);
}

// inbox.jsonl matni → oxirgi ikki sutkada qabul qilingan xabarlar raqami
export function handledIds(text, now = Date.now()) {
  const ids = new Set();
  for (const line of text.split("\n")) {
    try {
      const entry = JSON.parse(line);
      if (now - Date.parse(entry.at) < 2 * DAY) ids.add(entry.id);
    } catch {}
  }
  return ids;
}
