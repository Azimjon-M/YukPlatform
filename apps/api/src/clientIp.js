// So'rov yuborgan odamning haqiqiy IP manzili (urinishlarni sanash va chegaralash uchun).
// Zanjir: internet → Cloudflare tunnel (shu serverdagi cloudflared) → nginx → shu server. nginx X-Forwarded-For ga
// O'ZIGA ulangan manzilni yozadi: tunnel orqali kelgan so'rovda bu 127.0.0.1, haqiqiy manzil esa Cloudflare qo'ygan
// cf-connecting-ip da. Kimdir nginx'ga tunnelsiz, to'g'ridan-to'g'ri ulansa (server IP si, 80-port) — cf-connecting-ip ni
// o'zi yozib yuborishi mumkin: har so'rovda boshqa «manzil» ko'rsatib, chegarani aylanib o'tardi (2026-12-04 xavfsizlik
// tekshiruvi). Shuning uchun cf-connecting-ip ga faqat so'rov shu serverning o'zidan (tunneldan) kelganda ishoniladi.
const LOOPBACK = /^(127\.|::1$|::ffff:127\.)/;
const clean = (value) => String(value ?? "").split(",")[0].trim().slice(0, 64);

export function clientIp(req) {
  const peer = clean(req.get("x-forwarded-for")) || clean(req.socket?.remoteAddress);
  if (!peer || LOOPBACK.test(peer)) return clean(req.get("cf-connecting-ip")) || peer || "?";
  return peer;
}
