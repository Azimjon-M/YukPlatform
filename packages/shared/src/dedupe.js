// Bitta yuk ko'p guruhga, ko'p marta tashlanadi. Haydovchiga uni BIR MARTA yuboramiz
// (yuk yopilganmi, bilmaymiz — takror yuborsak, eskisini ham yangi deb o'ylaydi). Manba: docs/haydovchi-suhbati.md.
//
// Kalit = telefonlar + qayerdan + qayerga + kuzov + og'irlik.
// - Telefon kalitda bor: boshqa odamning shu yo'nalishdagi yuki — boshqa yuk, uni yo'qotib qo'ymaslik kerak.
// - Narx, yuk nomi, sana kalitda yo'q: qayta tashlaganda narxni o'zgartirishadi yoki AI boshqacha yozadi, yuk esa o'sha.
import { placeKey } from "./places.js";

export const DEFAULT_DEDUPE_WINDOW_MS = 3 * 24 * 60 * 60 * 1000; // 3 kun

function placePart(city, region, country) {
  if (city) return placeKey(city);
  return region ?? (country ? placeKey(country) : "?");
}

// Bitta yukning kaliti
export function loadKey(load) {
  const phones = [...new Set(load.phones ?? [])].map((p) => p.replace(/\D/g, "")).sort().join(",");
  const from = placePart(load.fromCity, load.fromRegion, load.fromCountry);
  const to = placePart(load.toCity, load.toRegion, load.toCountry);
  const weight = load.weightT == null ? "" : String(Math.round(load.weightT * 10) / 10);
  return [phones || "-", from, to, load.bodyType ?? "", weight].join("|");
}

// E'londagi barcha yuklarning kalitlari. Bitta e'londa bir xil yuk ikki marta yozilgan bo'lsa
// (masalan, Farg'ona → Toshkent ploshatka ikki qatorda), ikkinchisiga "#2" qo'shiladi:
// ular alohida yuk, lekin e'lon qayta tashlansa, yana o'sha kalitlar chiqadi.
// truck: true — yuk beruvchining o'z yuki: og'irlik yozilmagan bo'lishi mumkin (2026-12-23), shunda mashina turi farqlaydi
// (bitta yo'nalishga fura va isuzu — ikki xil yuk)
export function loadKeys(loads, { truck = false } = {}) {
  const count = new Map();
  return loads.map((load) => {
    const key = loadKey(load) + (truck && load.weightT == null && load.truckClass ? load.truckClass : "");
    const n = (count.get(key) ?? 0) + 1;
    count.set(key, n);
    return n === 1 ? key : `${key}#${n}`;
  });
}

// Yuk beruvchining O'Z e'loni (2026-12-24, Azimjon: «2 ta bir xil ishga 2 ta e'lon bersam 1 taga aylanmasin … 1 daqiqada
// faqat 2 ta bir xil e'lon»): takror deb rad etilmaydi, faqat sur'ati cheklanadi. Kalitda mashina turi ham bor
export const SAME_AD = { limit: 2, windowMs: 60_000 };
export const adKey = (loads) => (loads ?? []).map((load) => `${loadKey(load)}|${load.truckClass ?? ""}`).sort().join(" & ");
export const sameAdText = (waitMs) => `Bir xil e'lon 1 daqiqada ${SAME_AD.limit} tagacha — ${Math.max(1, Math.ceil(waitMs / 1000))} soniyadan keyin yuboring`;

// Xotirada ishlaydigan takror tekshiruvchi. Keyinroq kalitlar bazada saqlanadi, qoida esa shu.
export function createDeduper({ windowMs = DEFAULT_DEDUPE_WINDOW_MS, now = () => Date.now() } = {}) {
  const seenAt = new Map(); // kalit → birinchi ko'rilgan vaqt

  function forget(time) {
    for (const [key, at] of seenAt) if (time - at > windowMs) seenAt.delete(key);
  }

  // Yangi bo'lsa true (va eslab qoladi), oxirgi windowMs ichida ko'rilgan bo'lsa false
  function isNew(key, time = now()) {
    forget(time);
    if (seenAt.has(key)) return false;
    seenAt.set(key, time);
    return true;
  }

  return {
    isNew,
    // E'londagi yuklardan faqat yangilarini qaytaradi
    fresh(loads, time = now()) {
      const keys = loadKeys(loads);
      return loads.filter((_, i) => isNew(keys[i], time));
    },
    get size() {
      return seenAt.size;
    },
  };
}
