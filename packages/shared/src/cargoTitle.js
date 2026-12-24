// Guruh nomida yuk tashishga oid so'z (lotin va kirill): «ISUZU 2020…», «Кукон ISUZU ва KIA юк ташиш», «… LABO CHANGAN».
// So'z chegarasi \b emas, (?<!\p{L}) … (?!\p{L}) bilan: JS'da \b faqat lotin harflarini taniydi («\bкия\b» hech qachon topilmasdi)
export const CARGO_TITLE =
  /yuk|юк|груз|gruz|fura|фура|isuz|исуз|labo|лабо|damas|дамас|kamaz|камаз|gazel|газел|dostavka|доставка|logist|логист|tashish|ташиш|perevoz|перевоз|tentofka|тентовк|sprint|спринт|porter|портер|bongo|бонго|hyundai|хундай|(?<!\p{L})(?:kia|кия)(?!\p{L})|haydovch|ҳайдовч|хайдовч|shofer|шофер|шофё|шафё|truck|cargo|petak|петак|reys|рейс/iu;
// Yo'lovchi taksisi — yuk guruhi emas (manzil + telefon bo'lgani uchun e'lonlari yukka o'xshab qolishi mumkin)
export const TAXI_TITLE = /taks|taxi|такси/i;

// Guruh nomidan: yuk guruhimi. «Yuksak Travel» — «yuk» emas; taksi guruhi — emas. NFKC — bezakli harflar («𝙄𝙎𝙐𝙕𝙐»)
export const isCargoTitle = (title) => {
  const text = String(title ?? "").normalize("NFKC").replace(/yuksa\p{L}*|юкса\p{L}*/giu, " ");
  return CARGO_TITLE.test(text) && !TAXI_TITLE.test(text);
};
