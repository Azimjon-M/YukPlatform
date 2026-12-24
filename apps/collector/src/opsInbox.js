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

// O'qilmagan shaxsiy xabarlar: qayta ishga tushish yoki aloqa uzilishi paytida kelganlari. Javob berilgani doim «o'qilgan»
// bo'ladi, shuning uchun o'qilmagani — ko'rilmagani. Bir sutkadan eskisiga kech javob yozilmaydi. → GramJS xabarlari
export async function missedMessages(client, { now = Date.now(), maxAgeMs = DAY, perChat = 10 } = {}) {
  const out = [];
  for (const dialog of await client.getDialogs({ limit: 50 })) {
    if (!dialog.isUser || dialog.entity?.bot || dialog.entity?.self || String(dialog.entity?.id) === TELEGRAM_ID || !(dialog.unreadCount > 0)) continue;
    const messages = await client.getMessages(dialog.inputEntity, { limit: Math.min(dialog.unreadCount, perChat) });
    out.push(...messages.filter((m) => !m.out && m.className === "Message" && now - m.date * 1000 < maxAgeMs));
  }
  return out.sort((a, b) => a.date - b.date || a.id - b.id);
}
