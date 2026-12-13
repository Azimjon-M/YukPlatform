// Qidiruv tizimlari uchun ochiq sahifalar (2026-12-10, Azimjon: «saytimizni SEO sini ko'tarishimiz kerak … "Yuk e'lonlar",
// "Logistika" qidirilganda saytimiz ham chiqishi kerak»). Google/Yandex faqat tayyor HTML matnni o'qiydi — web ilova (React)
// ularga bo'sh sahifa bo'lib ko'rinadi. Shuning uchun bu sahifalarni server o'zi tayyor HTML qilib beradi:
//   /yuk-elonlari            — bugungi yuk e'lonlari (yo'nalish, yuk, mashina, narx; TELEFONSIZ — raqam faqat bot/ilovada)
//   /yuk-elonlari/<viloyat>  — shu viloyatdan ketadigan yuklar («Andijondan yuk»)
//   /yuk-berish              — yuk beruvchilar uchun («yuk mashinasi kerak», «fura kerak»)
//   /logistika               — xizmat haqida matnli sahifa
//   /robots.txt, /sitemap.xml
// Hammasi sof funksiya: ma'lumot tashqaridan beriladi (public.js), shu sabab test tarmoqsiz va bazasiz ishlaydi.
import { REGIONS } from "@yuk/shared";

import { SITE_CSS, esc, headTags } from "./landing.js";

// «Toshkent shahri» → manzil bo'lagi (slug) va «…dan» shakli. Xorij sahifasi yo'q — u yerda e'lon kam va turli davlat
const SHORT = (name) => name.replace(/ (viloyati|Respublikasi)$/, "");
export const REGION_PAGES = REGIONS.filter((r) => r.id !== "xorij").map((r) => {
  const city = r.id === "toshkent_sh";
  const title = r.id === "toshkent" ? r.name : city ? "Toshkent" : SHORT(r.name);
  return {
    id: r.id,
    slug: title.toLowerCase().replace(/['ʻ’`]/g, "").replace(/\s+/g, "-"),
    title, // «Andijon», «Toshkent», «Toshkent viloyati»
    from: `${title}dan`, // «Andijondan»
    cities: r.cities.slice(0, 8),
  };
});
export const regionPage = (slug) => REGION_PAGES.find((r) => r.slug === slug) ?? null;

export const SITE_PATHS = ["/", "/yuk-elonlari", ...REGION_PAGES.map((r) => `/yuk-elonlari/${r.slug}`), "/yuk-berish", "/logistika"];

export function robotsTxt(base) {
  return `User-agent: *
Allow: /
Disallow: /pub/
Disallow: /admin
Disallow: /api/
Disallow: /*?

Sitemap: ${base}/sitemap.xml
`;
}

// day — "2026-12-10": e'lon sahifalari har kuni yangilanadi, shuni qidiruv tizimiga aytamiz
export function sitemapXml(base, day) {
  const item = (path) => {
    const daily = path === "/" || path.startsWith("/yuk-elonlari");
    return `<url><loc>${esc(base + path)}</loc>${daily ? `<lastmod>${day}</lastmod><changefreq>hourly</changefreq>` : "<changefreq>monthly</changefreq>"}<priority>${path === "/" ? "1.0" : path === "/yuk-elonlari" ? "0.9" : "0.7"}</priority></url>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${SITE_PATHS.map(item).join("\n")}\n</urlset>\n`;
}

const crumbsLd = (base, items) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: items.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: base + path })),
});

// Sahifa qolipi: tepa menyu, «non uvoqlari», matn, pastki havolalar
function shell({ title, description, path, site, crumbs, body, bot, jsonLd = [] }) {
  const base = site?.base ?? "";
  const trail = [["Bosh sahifa", "/"], ...crumbs];
  return `<!doctype html>
<html lang="uz">
<head>
${headTags({ title, description, path, site, jsonLd: [crumbsLd(base, trail), ...jsonLd] })}
<style>${SITE_CSS}</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <a class="logo" href="/">Yuk Ekspert</a>
    <nav><a href="/yuk-elonlari">Yuk e'lonlari</a><a class="hide" href="/yuk-berish">Yuk berish</a><a class="hide" href="/logistika">Logistika</a><a class="in" href="/?web=1">Kirish</a></nav>
  </header>
  <main class="page">
    <p class="crumbs">${trail.map(([name, href], i) => (i === trail.length - 1 ? esc(name) : `<a href="${href}">${esc(name)}</a>`)).join(" › ")}</p>
${body}
  </main>
  <footer>
    <span>© ${new Date().getFullYear()} Yuk Ekspert</span>
    <span>${bot ? `<a href="https://t.me/${esc(bot)}">Telegram bot</a> · ` : ""}<a href="/yuk-elonlari">Yuk e'lonlari</a> · <a href="/yuk-berish">Yuk berish</a> · <a href="/logistika">Logistika</a> · <a href="/">Obunalar</a></span>
  </footer>
</div>
</body>
</html>`;
}

const cta = ({ bot, apk, text }) => `<div class="callout">
      <p>${text}</p>
      <div class="cta">
        ${bot ? `<a class="btn" href="https://t.me/${esc(bot)}?start=sayt">Telegram botni ochish</a>` : ""}
        ${apk ? '<a class="btn ghost" href="/pub/app/android">Android ilovani yuklab olish</a>' : ""}
        <a class="btn ghost" href="/?web=1">Saytda kirish</a>
      </div>
    </div>`;

const regionTags = (current) =>
  `<div class="tags"><a${current ? "" : ' class="on"'} href="/yuk-elonlari">Hammasi</a>${REGION_PAGES.map((r) => `<a${r.id === current ? ' class="on"' : ""} href="/yuk-elonlari/${r.slug}">${esc(r.title)}</a>`).join("")}</div>`;

// loads — [{ from, to, cargo, vehicle, price, ago }] (tayyor matnlar, telefonsiz; public.js `siteLoads`)
const loadList = (loads) =>
  loads.length
    ? `<ul class="loads">${loads
        .map(
          (l) => `<li class="load"><h3>${esc(l.from)} → ${esc(l.to)}</h3><p>${esc([l.cargo, l.vehicle, l.price].filter(Boolean).join(" · ") || "Yuk bor")}</p><p class="when">${esc(l.ago)}</p></li>`,
        )
        .join("")}</ul>`
    : `<p>Hozircha bu yerda yangi e'lon yo'q — e'lonlar kun davomida to'xtovsiz qo'shiladi. Botni oching: mos yuk chiqishi bilan o'zi yozadi.</p>`;

// Bugungi yuk e'lonlari. region — REGION_PAGES dagi yozuv yoki null (hammasi); total — 24 soatdagi jami e'lon (bo'lsa)
export function loadsPage({ loads = [], region = null, total = null, site = {}, bot = null, apk = false } = {}) {
  const where = region ? `${region.from} ` : "";
  const title = region ? `${region.from} yuk e'lonlari bugun — ${region.title}dan yuk bor | Yuk Ekspert` : "Yuk e'lonlari bugun — O'zbekiston bo'ylab yangi yuklar | Yuk Ekspert";
  const description = region
    ? `${region.from} ketadigan bugungi yuk e'lonlari: yo'nalish, yuk turi, og'irligi, kerakli mashina va narx. ${region.cities.join(", ")} va boshqa joylardan yuklar — har daqiqa yangilanadi.`
    : "O'zbekiston bo'ylab bugungi yuk e'lonlari bir joyda: fura, isuzu, labo uchun yuklar, yo'nalish va narxlar. Yuzdan ortiq Telegram yuk guruhidan yig'iladi, har daqiqa yangilanadi.";
  const count = total ? ` Oxirgi 24 soatda — <b>${esc(String(total))}</b> ta yuk e'loni.` : "";
  const body = `    <h1>${region ? `${esc(region.from)} yuk e'lonlari` : "Yuk e'lonlari — bugungi yangi yuklar"}</h1>
    <p>${
      region
        ? `${esc(region.title)} hududidan (${esc(region.cities.join(", "))} va boshqa joylar) ketadigan eng yangi yuklar. Fura, isuzu, labo va boshqa mashinalar uchun.`
        : "O'zbekiston bo'ylab va qo'shni davlatlarga ketadigan eng yangi yuklar: fura, isuzu, kamaz, labo uchun. E'lonlar yuzdan ortiq Telegram yuk guruhidan yig'iladi va takrorlari olib tashlanadi."
    }${count}</p>
    <h2>Yuk qayerdan ketadi?</h2>
    ${regionTags(region?.id ?? null)}
    <h2>${esc(where)}oxirgi e'lonlar</h2>
    ${loadList(loads)}
    ${cta({ bot, apk, text: "📞 <b>Yuk egasining telefon raqami</b> bot va ilovada ko'rinadi. U yerda mashina turi va hududni belgilaysiz — mos yuk chiqishi bilan sizga o'zi keladi." })}
    <h2>${region ? `${esc(region.from)} yuk qanday topiladi` : "Yukni qanday topaman"}</h2>
    <p>Yuk Ekspert haydovchilar uchun yuk qidirishni osonlashtiradi: o'nlab guruhni varaqlash shart emas. Botni oching, «Men haydovchiman» ni tanlang, mashinangiz va ${region ? `«${esc(region.title)}» hududini` : "kerakli viloyatlarni"} belgilang — yangi yuk e'loni guruhda chiqishi bilan sizga yuboriladi. Yukingiz bo'lsa — <a href="/yuk-berish">yuk e'lonini bepul bering</a>.</p>`;
  return shell({
    title,
    description,
    path: region ? `/yuk-elonlari/${region.slug}` : "/yuk-elonlari",
    site,
    bot,
    crumbs: region ? [["Yuk e'lonlari", "/yuk-elonlari"], [region.title, `/yuk-elonlari/${region.slug}`]] : [["Yuk e'lonlari", "/yuk-elonlari"]],
    body,
    jsonLd: loads.length
      ? [{ "@context": "https://schema.org", "@type": "ItemList", name: title, numberOfItems: loads.length, itemListElement: loads.slice(0, 20).map((l, i) => ({ "@type": "ListItem", position: i + 1, name: `${l.from} → ${l.to}${l.cargo ? `, ${l.cargo}` : ""}` })) }]
      : [],
  });
}

export function shipperPage({ site = {}, bot = null, apk = false, drivers = null } = {}) {
  const faq = [
    ["Yuk e'lon berish pullikmi?", "Yo'q, e'lon berish bepul. Kuniga beriladigan e'lonlar soni obunaga qarab cheklangan."],
    ["E'lonim kimlarga boradi?", "Yo'nalishi va mashina turi mos keladigan haydovchilarga shaxsiy xabar bo'lib boradi, shuningdek yuk guruhlariga tarqatiladi."],
    ["Qanday mashina topsa bo'ladi?", "Fura (tent, ref, plashatka), kamaz, isuzu, kichik yuk mashinasi, labo va damas — O'zbekiston bo'ylab va qo'shni davlatlarga."],
  ];
  const body = `    <h1>Yuk e'lon berish — yuk mashinasini tez toping</h1>
    <p>Yukingiz bormi va mashina kerakmi? Yuk Ekspert'da e'lon bering — u mos haydovchilarga darhol yetadi. Fura kerak, isuzu kerak yoki labo kerak bo'lsa ham: yozasiz, haydovchilar o'zi qo'ng'iroq qiladi.${drivers ? ` Hozir tizimda <b>${esc(String(drivers))}</b> dan ortiq haydovchi yuk kutmoqda.` : ""}</p>
    <h2>Qanday ishlaydi</h2>
    <div class="grid steps">
      <div class="box step"><h3>Botni yoki ilovani oching</h3><p>«Menda yuk bor — mashina kerak» ni tanlang.</p></div>
      <div class="box step"><h3>Yukni yozing</h3><p>Oddiy matn bilan: «Toshkentdan Samarqandga 20 tonna sement, fura kerak» — yoki ovozli xabar qiling.</p></div>
      <div class="box step"><h3>Haydovchi qo'ng'iroq qiladi</h3><p>E'lon mos haydovchilarga va yuk guruhlariga tarqatiladi. Sizga faqat telefonni ko'tarish qoladi.</p></div>
    </div>
    ${cta({ bot, apk, text: "📦 <b>Yuk e'lonini hozir bering</b> — ro'yxatdan o'tish bir daqiqa, e'lon bepul." })}
    <h2>Nima uchun Yuk Ekspert</h2>
    <ul class="plain">
      <li>E'lon bitta joyga yoziladi — o'nlab yuk guruhiga o'zi tarqaladi.</li>
      <li>Faqat mos mashinasi bor haydovchilarga boradi: ortiqcha qo'ng'iroq kam.</li>
      <li>O'zbekistonning hamma viloyati va qo'shni davlatlar: Qozog'iston, Qirg'iziston, Tojikiston, Turkmaniston.</li>
      <li>Bot, sayt va Android ilova — bitta hisob.</li>
    </ul>
    <h2>Savollar</h2>
    ${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("\n    ")}
    <p>Haydovchimisiz? <a href="/yuk-elonlari">Bugungi yuk e'lonlarini ko'ring</a>.</p>`;
  return shell({
    title: "Yuk e'lon berish — yuk mashinasi topish: fura, isuzu, labo kerak | Yuk Ekspert",
    description: "Yuk e'lonini bepul bering va yuk mashinasini tez toping: fura, kamaz, isuzu, labo. E'lon mos haydovchilarga va yuk guruhlariga darhol tarqatiladi. O'zbekiston bo'ylab yuk tashish.",
    path: "/yuk-berish",
    site,
    bot,
    crumbs: [["Yuk berish", "/yuk-berish"]],
    body,
    jsonLd: [{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }],
  });
}

export function logisticsPage({ site = {}, bot = null, apk = false, stats = null } = {}) {
  const body = `    <h1>Logistika va yuk tashish O'zbekistonda</h1>
    <p>Yuk Ekspert — yuk egasi bilan haydovchini bog'laydigan logistika xizmati. Yuk tashish bozoridagi e'lonlar yuzlab Telegram guruhiga sochilib ketgan: haydovchi yuk qidirib, yuk egasi mashina qidirib vaqt yo'qotadi. Biz hammasini bir joyga yig'amiz.${stats ? ` Hozir <b>${esc(String(stats.sources))}</b> ta yuk guruhi kuzatiladi, kuniga <b>${esc(String(stats.posts))}</b> dan ortiq yangi e'lon tushadi.` : ""}</p>

    <h2>Haydovchilar uchun — yuk topish</h2>
    <p>Furangiz, isuzungiz yoki labongiz bo'sh turmasin. Mashina turi va hududni bir marta belgilaysiz — mos <a href="/yuk-elonlari">yuk e'lonlari</a> guruhda chiqishi bilan Telegram'ingizga keladi. Qaytishda yuk kerak bo'lsa ham shu: yo'nalishni tanlang va «poputi» yukni kuting.</p>

    <h2>Yuk egalari uchun — mashina topish</h2>
    <p>Do'kon, zavod, fermer yoki ekspeditor bo'lsangiz — <a href="/yuk-berish">yuk e'lonini bepul bering</a>. E'lon mos haydovchilarga va yuk guruhlariga tarqatiladi, haydovchi o'zi qo'ng'iroq qiladi.</p>

    <h2>Qanday yuklar va mashinalar</h2>
    <ul class="plain">
      <li><b>Mashinalar:</b> fura (tent, ref, plashatka, konteyner), kamaz, samosval, isuzu, kichik yuk mashinasi, labo, damas.</li>
      <li><b>Yuklar:</b> qurilish mollari, sement, metall, meva-sabzavot, oziq-ovqat, mebel, uy ko'chirish va boshqalar.</li>
      <li><b>Ichki yo'nalishlar:</b> Toshkent, Samarqand, Buxoro, Andijon, Farg'ona, Namangan, Qashqadaryo, Surxondaryo, Xorazm, Navoiy, Jizzax, Sirdaryo, Qoraqalpog'iston.</li>
      <li><b>Xalqaro yuk tashish:</b> O'zbekiston ↔ Qozog'iston, Qirg'iziston, Tojikiston, Turkmaniston.</li>
    </ul>

    <h2>Viloyatlar bo'yicha yuk e'lonlari</h2>
    <div class="tags">${REGION_PAGES.map((r) => `<a href="/yuk-elonlari/${r.slug}">${esc(r.from)} yuk</a>`).join("")}</div>

    ${cta({ bot, apk, text: "🚛 <b>Yuk Ekspert</b> — Telegram bot, sayt va Android ilova. Boshlash bepul." })}
    <p>Юк Эксперт — Ўзбекистон бўйлаб юк эълонлари, юк ташиш ва логистика хизмати. Грузоперевозки по Узбекистану: грузы для фур, исузу и лабо, поиск машины для груза.</p>`;
  return shell({
    title: "Logistika va yuk tashish O'zbekistonda — yuk va mashina topish | Yuk Ekspert",
    description: "Logistika xizmati: O'zbekiston bo'ylab va qo'shni davlatlarga yuk tashish. Haydovchiga — yuk e'lonlari darhol, yuk egasiga — fura, isuzu, labo tez topiladi. Telegram bot, sayt va Android ilova.",
    path: "/logistika",
    site,
    bot,
    crumbs: [["Logistika", "/logistika"]],
    body,
  });
}
