// Mashina rusumi → transport turi (2026-12-23, Azimjon: «transport turida ma'lum bir moshina nomi qo'llansa — Kia Bongo,
// xuddi shunday fura nomi ham — muammo bo'lmasin»). Faqat yuk beruvchining o'z e'loni uchun (shipperLoad.js readLoadText):
// guruh e'lonlari parseri (packages/parser rules) o'zgarmaydi — u yerda notanish so'z e'lonni ehtiyotkor yo'lga o'tkazadi.
// Matndagi rusum parser biladigan so'zga almashtiriladi («Volvo FH kerak» → «fura kerak»), aytilgan nomning o'zi esa
// yukda truckName bo'lib qoladi va haydovchiga ko'rinadi: «Fura (Volvo)».
// Yangi rusum — shu ro'yxatga bitta qator. Aniqrog'i (uzunrog'i) tepada: birinchi mos kelgani olinadi.
// answer: true — nomi oddiy so'zga ham o'xshaydi («man» = «men», «transit»), faqat «Qanday mashina?» ga javobda olinadi.
const WORD = { fura: "fura", mini_fura: "howo", isuzu: "isuzu", kamaz: "kamaz", kichik: "gazel", labo: "labo", yengil_avto: "yengil mashina" };
// Kamaz 5320, MAZ 5440: zavod raqami (narx, kilo yoki telefon emas)
const MODEL_NO = String.raw`(?:[\s-]+\d{4,5}(?![\s-]*(?:\d|kg|кг|kilo|кило|so|со|сў|сум|sum|ming|минг|\$)))?`;
const ROWS = [
  // Fura (tyagachlar)
  ["fura", "MAN", String.raw`(?:man|ман)[\s-]*(?:tg[xsalm]|тг[хсал])`],
  ["fura", "MAN", String.raw`(?:man|ман)(?=\s+(?:fura|фура|kerak|керак|tyagach|тягач|mashina|машина|moshina|мошина))`],
  ["fura", "MAN", "man|ман", { answer: true }],
  ["fura", "Volvo", String.raw`(?:volvo|valvo|вольво|волво|валво)(?:[\s-]*(?:fh|fm|фш)\d*)?`],
  ["fura", "DAF", String.raw`(?:daf|даф)(?:[\s-]*(?:xf|cf|lf|хф)\d*)?`],
  ["fura", "Scania", "scania|skania|skaniya|scaniya|скания|сканиа"],
  ["fura", "Mercedes Actros", String.raw`(?:(?:mercedes|mersedes|мерседес)[\s-]*)?(?:actros|aktros|актрос)`],
  ["fura", "Mercedes Axor", String.raw`(?:(?:mercedes|mersedes|мерседес)[\s-]*)?(?:axor|aksor|аксор)`],
  ["kichik", "Iveco Daily", String.raw`(?:iveco|iveko|ивеко)[\s-]*(?:daily|deyli|дейли)`],
  ["fura", "Iveco", String.raw`(?:iveco|iveko|ивеко)(?:[\s-]*(?:stralis|стралис))?`],
  ["fura", "Renault", String.raw`(?:renault|reno|рено)[\s-]*(?:magnum|premium|магнум|премиум)|renault|рено`],
  ["fura", "Freightliner", "freightliner|fredliner|фредлайнер|фрейтлайнер"],
  ["fura", "Sitrak", "sitrak|ситрак"],
  ["fura", "Sinotruk", "sinotruk|синотрук"],
  ["fura", "MAZ", `(?:maz|маз)${MODEL_NO}`],
  ["fura", null, "yevrofura|evrofura|yevro fura|evro fura|еврофура|евро фура"],
  ["mini_fura", "Howo", "howo|xovo|хово"],
  ["mini_fura", "Shacman", "shacman|shakman|chakman|шакман|чакман"],
  ["kamaz", null, `(?:kamaz|камаз)${MODEL_NO}`],
  // Isuzu o'lchamidagilar (3–10 t)
  ["isuzu", "Hyundai Mighty", String.raw`(?:(?:hyundai|xyundai|xundai|xunday|хундай|хендай|хюндай)[\s-]*)?(?:mighty|mayti|майти|hd[\s-]*(?:65|72|78))`],
  ["isuzu", "Isuzu", String.raw`(?:isuzu|исузу)[\s-]*(?:npr|nqr|nkr|nmr|elf|эльф)(?:[\s-]*\d{2}(?!\d))?`],
  ["isuzu", "Isuzu", "npr|nqr|elf|эльф"],
  ["isuzu", "Dongfeng", "dongfeng|dong feng|dunfeng|донгфенг|дунфенг|донфенг"],
  ["isuzu", "JAC", "jac|jak|джак|жак"],
  ["isuzu", "Forland", "forland|форланд"],
  ["isuzu", "Foton", "foton|фотон"],
  ["isuzu", "FAW", "faw|фав"],
  ["isuzu", "GAZ", String.raw`gazon(?:[\s-]*next)?|газон(?:[\s-]*(?:next|некст))?|(?:gaz|газ)[\s-]*(?:53|52|3307|3309)(?!\d)`],
  ["isuzu", "ZIL", String.raw`(?:zil|зил)(?:[\s-]*(?:130|131|5301)(?!\d))?`],
  // Kichik yuk mashinalari (1–3 t)
  ["kichik", "Kia Bongo", String.raw`(?:(?:kia|киа|кия)[\s-]*)?(?:bongo|bonga|бонго|бонга)(?:[\s-]*(?:3|iii)(?![\s\d]*(?:t|т|\d)))?`],
  ["kichik", "Kia Frontier", String.raw`(?:kia|киа|кия)[\s-]*(?:frontier|фронтиер)`],
  ["kichik", "Kia", "kia|киа|кия"],
  ["kichik", "Hyundai Porter", String.raw`(?:(?:hyundai|xyundai|xundai|xunday|хундай|хендай|хюндай)[\s-]*)?(?:porter|портер)`],
  ["kichik", "Hyundai", "hyundai|xyundai|xundai|xunday|хундай|хендай|хюндай"],
  ["kichik", "Mercedes Sprinter", String.raw`(?:(?:mercedes|mersedes|мерседес)[\s-]*)?(?:sprinter|спринтер)`],
  ["kichik", "Ford Transit", String.raw`(?:ford|форд)[\s-]*(?:transit|tranzit|транзит)`],
  ["kichik", "Ford Transit", "transit|tranzit|транзит", { answer: true }],
  ["kichik", "Gazel", String.raw`(?:gazelle|gazel|gazell|газель|газел)(?:[\s-]*(?:next|некст))?`],
  ["kichik", "Sobol", "sobol|соболь"],
  ["kichik", "Changan", "changan|чанган"],
  ["kichik", "Shineray", "shineray|шинерай"],
  ["labo", "Damas", "damas|дамас"],
  // Yengil avto nomi e'londa YUK ham bo'lishi mumkin («Nexia olib ketish kerak») — faqat javobda
  ["yengil_avto", "Cobalt", "cobalt|kobalt|кобальт", { answer: true }],
  ["yengil_avto", "Nexia", "nexia|neksiya|нексия", { answer: true }],
  ["yengil_avto", "Gentra", "gentra|jentra|джентра|жентра", { answer: true }],
  ["yengil_avto", "Lacetti", "lacetti|lasetti|ласетти", { answer: true }],
  ["yengil_avto", "Spark", "spark|спарк", { answer: true }],
  ["yengil_avto", "Matiz", "matiz|матиз", { answer: true }],
  ["yengil_avto", "Tico", "tiko|tico|тико", { answer: true }],
  ["yengil_avto", "Largus", "largus|ларгус", { answer: true }],
].map(([id, name, words, { answer = false } = {}]) => ({
  id,
  name,
  answer,
  // Oxirida qo'shimcha ham bo'lishi mumkin: «Volvolar», «Bongoga», «Porterli»
  re: new RegExp(String.raw`(?<![\p{L}\d])(?:${words})(?:lar|лар)?(?:ga|га|da|да|ni|ни|li|ли)?(?![\p{L}\d])`, "giu"),
}));

// answer — «Qanday mashina kerak?» savoliga javobmi. → { text (rusumlar tushunarli so'zga almashgan), names: [{ id, name }] }
export function readTruckNames(text, { answer = false } = {}) {
  let out = String(text ?? "");
  const names = [];
  for (const row of ROWS) {
    if (row.answer && !answer) continue;
    // \u0000N\u0000 — keyingi qatorlar almashgan so'zni qayta topib olmasin
    out = out.replace(row.re, () => `\u0000${names.push({ id: row.id, name: row.name }) - 1}\u0000`);
  }
  return { text: out.replace(/\u0000(\d+)\u0000/g, (_, i) => WORD[names[i].id]), names };
}
