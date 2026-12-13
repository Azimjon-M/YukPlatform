// yuk.gtpro.uz bosh sahifasi (2026-11-27, Azimjon: «loyihamiz haqida batafsil va Free, Pro, Max obunalari haqida … Sarvarga
// yozadigan, obunani tanlab pulni Click qilib chek tashlasa…»). Oddiy brauzerdan parametrsiz kelgan odamga ko'rsatiladi;
// Telegram Mini App (manzilida ?t=, ?v=… yoki #tgWebAppData) — ilovaning o'zi (public.js).
// Bitta HTML, tashqi fayllarsiz. Narx / muddat / rekvizit — boshqaruv markazidagi sozlamadan (store.planSettings),
// obuna tavsifi (kartadagi bandlar) ham o'sha sozlamadan (settings.features, 2026-12-12); bo'sh bo'lsa — @yuk/shared standarti.
import { PLANS, planFeatures } from "@yuk/shared";

export const esc = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const sum = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const short = (n) => (n >= 1000 ? `${Math.round(n / 100) / 10}`.replace(".", ",") + " ming" : String(n));

// Sayt sahifalarining umumiy ko'rinishi: bosh sahifa va sitePages.js dagi sahifalar shu bitta uslubdan foydalanadi
export const SITE_CSS = `:root{--bg:#fff;--soft:#f6f7f9;--card:#fff;--text:#0b1220;--muted:#5b6472;--line:#e8ebf0;--accent:#1d6fe0;--accent-2:#1557b8;--warm:#c2410c;--good:#178a4c;--star:#d08a00}
@media(prefers-color-scheme:dark){:root{--bg:#0c1016;--soft:#121821;--card:#121821;--text:#eef1f5;--muted:#97a1ae;--line:#222b37;--accent:#5aa2f5;--accent-2:#8bbdf8;--warm:#fb923c;--good:#4ac586;--star:#f2b53a}}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-text-size-adjust:100%;-webkit-font-smoothing:antialiased}
a{color:var(--accent);text-underline-offset:3px}
.wrap{max-width:1000px;margin:0 auto;padding:0 24px}
header.top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:22px 0}
.logo{font-weight:720;font-size:17px;letter-spacing:-.01em;text-decoration:none;color:var(--text)}
.top nav{display:flex;align-items:center;gap:22px;font-size:14.5px}
.top nav a{color:var(--muted);text-decoration:none}
.top nav a:hover{color:var(--text)}
.top nav a.in{color:var(--text);border:1px solid var(--line);border-radius:999px;padding:6px 14px}
.top nav a.in:hover{border-color:var(--text)}
.hero{padding:clamp(48px,9vw,104px) 0 clamp(40px,6vw,72px)}
.eyebrow{display:block;margin:0 0 14px;font-size:13px;font-weight:650;letter-spacing:.08em;text-transform:uppercase;color:var(--accent)}
.hero h1{font-size:clamp(34px,6.2vw,62px);line-height:1.06;letter-spacing:-.035em;font-weight:720;margin:0 0 20px;max-width:16ch;text-wrap:balance}
.hero p{font-size:clamp(16.5px,2vw,19px);color:var(--muted);max-width:56ch;margin:0 0 30px}
.cta{display:flex;flex-wrap:wrap;gap:10px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:0 22px;border-radius:999px;background:var(--text);color:var(--bg);font-weight:620;font-size:15.5px;text-decoration:none;border:1px solid var(--text);transition:opacity .15s,border-color .15s,color .15s}
.btn:hover{opacity:.86}
.btn.ghost{background:transparent;color:var(--text);border-color:var(--line)}
.btn.ghost:hover{opacity:1;border-color:var(--text)}
.nums{display:grid;grid-template-columns:repeat(3,1fr);margin:clamp(40px,6vw,64px) 0 0;border-top:1px solid var(--line)}
.nums div{padding:22px 20px 0 0}
.nums div+div{padding-left:20px;border-left:1px solid var(--line)}
.nums b{display:block;font-size:clamp(26px,4vw,38px);font-weight:700;letter-spacing:-.03em;line-height:1.1;font-variant-numeric:tabular-nums}
.nums span{display:block;margin-top:6px;color:var(--muted);font-size:14px;line-height:1.4}
section{padding:clamp(44px,7vw,76px) 0;border-top:1px solid var(--line)}
h2{font-size:clamp(25px,3.6vw,36px);line-height:1.15;letter-spacing:-.028em;font-weight:700;margin:0 0 10px;text-wrap:balance}
.lead{color:var(--muted);margin:0 0 34px;max-width:58ch;font-size:16.5px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:30px 36px}
.box h3{margin:0 0 6px;font-size:16.5px;font-weight:650;letter-spacing:-.01em}
.box p{margin:0;color:var(--muted);font-size:15px}
.steps{counter-reset:s}
.step{counter-increment:s;border-top:1px solid var(--line);padding-top:16px}
.step h3::before{content:counter(s,decimal-leading-zero);display:block;margin-bottom:10px;font-size:13px;font-weight:650;letter-spacing:.04em;color:var(--accent);font-variant-numeric:tabular-nums}
.plans{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:16px;align-items:stretch}
.plan{position:relative;display:flex;flex-direction:column;background:var(--card);border:1px solid var(--line);border-radius:20px;padding:26px 24px 24px}
.plan.is-main{border-color:var(--text);background:var(--soft)}
.plan .tag{position:absolute;top:-11px;left:22px;background:var(--text);color:var(--bg);font-size:12px;font-weight:620;padding:3px 11px;border-radius:999px}
.plan h3{margin:0;font-size:17px;font-weight:650}
.price{margin:14px 0 4px;font-size:32px;font-weight:720;letter-spacing:-.03em;line-height:1.1}
.price small{font-size:14px;font-weight:450;letter-spacing:0;color:var(--muted);white-space:nowrap}
.grid.four{grid-template-columns:repeat(4,1fr)}
@media(max-width:860px){.grid.four{grid-template-columns:repeat(2,1fr)}}
@media(max-width:480px){.grid.four{grid-template-columns:1fr}}
.price s,.alt s{font-size:15px;font-weight:450;color:var(--muted)}
.cut{display:inline-block;margin-top:8px;font-size:13px;font-weight:650;color:var(--warm)}
.alt{margin:0;color:var(--muted);font-size:14.5px}
.alt b{color:var(--text);font-weight:620}
.plan ul{margin:20px 0 24px;padding:18px 0 0;border-top:1px solid var(--line);list-style:none;flex:1}
.plan li{position:relative;padding:4px 0 4px 22px;font-size:14.5px;color:var(--muted)}
.plan li::before{content:"✓";position:absolute;left:0;color:var(--good);font-weight:700}
.plan .btn{width:100%}
.sub{margin:clamp(40px,6vw,60px) 0 22px;font-size:20px;font-weight:680;letter-spacing:-.02em}
.pay{background:var(--soft);border-radius:16px;padding:16px 20px;margin:26px 0 0}
.pay b{display:block;margin-bottom:2px;font-size:13px;font-weight:650;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.note{color:var(--muted);font-size:14.5px;margin:16px 0 0;max-width:70ch}
.stars{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px}
.scol{background:var(--soft);border-radius:20px;padding:24px}
.scol h3{margin:0 0 4px;font-size:17px;font-weight:650}
.scol>p{margin:0 0 14px;color:var(--muted);font-size:14.5px}
.rows{list-style:none;margin:0;padding:0}
.rows li{display:flex;align-items:baseline;justify-content:space-between;gap:14px;padding:10px 0;border-top:1px solid var(--line);font-size:15px}
.rows li b{font-weight:650;white-space:nowrap;font-variant-numeric:tabular-nums}
.rows li span{color:var(--muted)}
.star{color:var(--star)}
details{border-top:1px solid var(--line);padding:18px 0}
details:last-of-type{border-bottom:1px solid var(--line)}
summary{cursor:pointer;font-weight:620;font-size:16.5px;list-style:none;display:flex;justify-content:space-between;gap:16px}
summary::-webkit-details-marker{display:none}
summary::after{content:"+";color:var(--muted);font-weight:400;font-size:20px;line-height:1.2}
details[open] summary::after{content:"–"}
details p{margin:10px 0 0;color:var(--muted);max-width:68ch}
footer{border-top:1px solid var(--line);padding:26px 0 48px;color:var(--muted);font-size:14px;display:flex;flex-wrap:wrap;gap:8px 20px;justify-content:space-between}
footer a{color:var(--muted);text-decoration:none}
footer a:hover{color:var(--text)}
@media(max-width:620px){.wrap{padding:0 18px}.nums{grid-template-columns:1fr}.nums div,.nums div+div{padding:16px 0;border-left:0}.nums div+div{border-top:1px solid var(--line)}.top nav{gap:14px}.top nav a.hide{display:none}.cta .btn{width:100%}}
.crumbs{font-size:14px;color:var(--muted);margin:0 0 14px}
.crumbs a{color:var(--muted)}
.page{padding:34px 0 10px}
.page h1{font-size:clamp(28px,4.8vw,44px);line-height:1.1;letter-spacing:-.03em;font-weight:720;margin:0 0 14px;text-wrap:balance}
.page p,.page ul.plain{color:var(--muted);max-width:68ch}
.page h2{margin-top:34px;font-size:clamp(21px,3vw,27px)}
.page ul.plain{padding-left:20px}
.page section{border-top:0;padding:26px 0}
.tags{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 0}
.tags a{padding:7px 14px;border:1px solid var(--line);border-radius:999px;color:var(--text);text-decoration:none;font-size:14.5px}
.tags a:hover,.tags a.on{border-color:var(--text)}
.loads{list-style:none;margin:18px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}
.load{background:var(--soft);border-radius:16px;padding:16px 18px}
.load h3{margin:0 0 4px;font-size:16.5px}
.load p{margin:0;font-size:14.5px}
.load .when{font-size:13px;margin-top:6px}
.callout{background:var(--soft);border-radius:18px;padding:20px 22px;margin:24px 0 0}
.callout p{margin:0 0 14px;color:var(--text)}`;

// Qidiruv tizimlari (Google, Yandex) va havola ulashilgandagi ko'rinish uchun <head> teglari.
// site — { base: "https://yuk.gtpro.uz", google, yandex } (tasdiqlash kodlari .env dan, bo'lmasa teg yozilmaydi);
// jsonLd — schema.org tavsiflari (qidiruvda kengaytirilgan natija chiqishi uchun)
export function headTags({ title, description, path = "/", site = {}, jsonLd = [] }) {
  const base = site.base ?? "";
  const url = `${base}${path}`;
  const ld = jsonLd.map((item) => `<script type="application/ld+json">${JSON.stringify(item).replace(/</g, "\\u003c")}</script>`).join("\n");
  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
<meta name="robots" content="index,follow,max-snippet:-1,max-image-preview:large">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Yuk Ekspert">
<meta property="og:locale" content="uz_UZ">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(base)}/icon.png">
<meta name="twitter:card" content="summary">
<link rel="icon" type="image/png" href="/favicon.png">
<link rel="apple-touch-icon" href="/icon.png">
<meta name="theme-color" content="#2a78d6">
<meta name="color-scheme" content="light dark">${site.google ? `\n<meta name="google-site-verification" content="${esc(site.google)}">` : ""}${site.yandex ? `\n<meta name="yandex-verification" content="${esc(site.yandex)}">` : ""}${ld ? `\n${ld}` : ""}`;
}


// settings — store.planSettings(); stats — { sources, posts, sent } | null; bot / support — username'lar (@ siz); apk — ilova bormi
// stars — { offers: [{ plan, days, stars }], cash: { price, packs }, invite: { enabled, mode, joinStars, buyStars, needPhone }, sendMin } | null
export function landingPage({ settings, stats = null, bot = null, support = null, owner = null, apk = false, site = {}, regions = [], stars = null } = {}) {
  const days = settings?.days ?? 30;
  const price = (plan) => (plan === "free" ? "Bepul" : settings?.prices?.[plan] ? `${sum(settings.prices[plan])} so'm` : "Narxi tez orada");
  const per = (plan) => (plan !== "free" && settings?.prices?.[plan] ? `${days} kunga` : plan === "free" ? "doim" : "");
  // Haftalik narx (bo'lsa): «yoki haftasiga 15 000 so'm»; oylik yo'q bo'lsa — asosiy narx shu
  const weekly = (plan) => (plan !== "free" && settings?.week?.[plan] ? `${sum(settings.week[plan])} so'm` : null);
  const yearly = (plan) => (plan !== "free" && settings?.year?.[plan] ? `${sum(settings.year[plan])} so'm` : null);
  // Chegirma (boshqaruv markazi «Chegirmalar»): settings — chegirmali narx, discount.base — odatdagisi (ustidan chiziladi)
  const cut = settings?.discount ?? null;
  const was = (plan, group) => (plan !== "free" && cut?.base?.[group]?.[plan] > (settings?.[group]?.[plan] ?? 0) ? `<s>${esc(sum(cut.base[group][plan]))}</s> ` : "");
  const cutUntil = cut ? new Date(cut.until).toLocaleDateString("ru-RU", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit" }) : null;
  const botUrl = bot ? `https://t.me/${esc(bot)}` : null;
  const askUrl = (plan) => (support ? `https://t.me/${esc(support)}?text=${encodeURIComponent(`Assalomu alaykum! ${PLANS[plan].name} obunasini olmoqchiman.`)}` : null);
  const card = (plan) => `
      <article class="plan ${plan === "pro" ? "is-main" : ""}">
        ${plan === "pro" ? '<span class="tag">Ko\'pchilik tanlaydi</span>' : ""}
        <h3>${esc([PLANS[plan].icon, PLANS[plan].name].filter(Boolean).join(" "))}</h3>
        ${was(plan, "prices") || was(plan, "week") || was(plan, "year") ? `<span class="cut">🔥 Chegirma — ${esc(cutUntil)} gacha</span>` : ""}
        <p class="price">${was(plan, "prices")}${esc(price(plan))} <small>${esc(per(plan))}</small></p>
        ${weekly(plan) ? `<p class="alt">yoki 7 kunga — ${was(plan, "week")}<b>${esc(weekly(plan))}</b></p>` : ""}
        ${yearly(plan) ? `<p class="alt">yoki 1 yilga — ${was(plan, "year")}<b>${esc(yearly(plan))}</b></p>` : ""}
        <ul>${planFeatures(settings, plan).map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
        ${plan === "free" ? (botUrl ? `<a class="btn ghost" href="${botUrl}">Botni ochish</a>` : "") : askUrl(plan) ? `<a class="btn ${plan === "pro" ? "" : "ghost"}" href="${askUrl(plan)}">${esc(PLANS[plan].name)} olish</a>` : ""}
      </article>`;
  const numbers = stats
    ? `<div class="nums">
        <div><b>${esc(String(stats.sources))}</b><span>yuk guruhi kuzatiladi</span></div>
        <div><b>${esc(short(stats.posts))}</b><span>yangi e'lon bir kunda</span></div>
        <div><b>24/7</b><span>to'xtovsiz kuzatuv, e'lon soniyalarda yetadi</span></div>
      </div>`
    : "";
  // ⭐ Yulduz bo'limi (2026-12-13, Azimjon: «saytga yulduz va yulduzga obuna olish haqida ham ochiqla») — raqamlar sozlamadan
  const offers = (stars?.offers ?? []).filter((o) => o.stars > 0);
  const packs = stars?.cash?.price > 0 ? (stars.cash.packs ?? []) : [];
  const invite = stars?.invite?.enabled !== false && stars?.invite?.mode !== "days" ? stars?.invite ?? null : null;
  const buyUrl = support ? `https://t.me/${esc(support)}?text=${encodeURIComponent("Assalomu alaykum! Yulduz sotib olmoqchiman.")}` : null;
  const span = (d) => (d === 7 ? "7 kun" : d >= 365 ? "1 yil" : `${d} kun`);
  const earnRows = [
    invite?.joinStars > 0 ? ["Do'stingiz botga a'zo bo'lsa", `+${invite.joinStars}`] : null,
    invite?.buyStars > 0 ? ["Do'stingiz obuna sotib olsa", `+${invite.buyStars}`] : null,
    ["Missiyalarni bajarsangiz", ""],
    ["Promokod kiritsangiz", ""],
  ].filter(Boolean);
  const starSection = stars
    ? `<section id="yulduz">
      <span class="eyebrow">Yulduz</span>
      <h2>Yulduz yig'ing — obunaga almashtiring</h2>
      <p class="lead">Yulduz (<span class="star">⭐</span>) — Yuk Ekspert ichidagi ball. Uni bepul yig'asiz yoki sotib olasiz, keyin Pro yoki Max obunaga almashtirasiz — o'zingizga yoki do'stingizga sovg'a qilib.</p>
      <div class="stars">
        <div class="scol">
          <h3>Yig'ing</h3>
          <p>Pul sarflamasdan.</p>
          <ul class="rows">${earnRows.map(([what, n]) => `<li><span>${esc(what)}</span><b>${n ? `${esc(n)} ` : ""}<span class="star">⭐</span></b></li>`).join("")}</ul>
        </div>
        ${packs.length ? `<div class="scol">
          <h3>Sotib oling</h3>
          <p>Tayyor paketlarda.</p>
          <ul class="rows">${packs.map((n) => `<li><span>${esc(String(n))} <span class="star">⭐</span></span><b>${esc(sum(n * stars.cash.price))} so'm</b></li>`).join("")}</ul>
        </div>` : ""}
        ${offers.length ? `<div class="scol">
          <h3>Obunaga almashtiring</h3>
          <p>To'lovsiz, shu zahoti.</p>
          <ul class="rows">${offers.map((o) => `<li><span>${esc(PLANS[o.plan]?.name ?? o.plan)} · ${esc(span(o.days))}</span><b>${esc(String(o.stars))} <span class="star">⭐</span></b></li>`).join("")}</ul>
        </div>` : ""}
      </div>
      <p class="note">${invite?.needPhone !== false && invite ? "Taklif qilingan do'st kanal va guruhimizga a'zo bo'lishi va kontaktini ulashishi shart. " : ""}${packs.length ? "Sotib olishda aynan paket summasini to'lang — boshqa summa tushsa, farqi qaytariladi, lekin bu vaqt oladi. " : ""}Yulduzni boshqa foydalanuvchiga bir martalik kod orqali jo'natish ham mumkin${stars.sendMin ? ` (kamida ${esc(String(stars.sendMin))} ⭐)` : ""}.</p>
      <div class="cta" style="margin-top:24px">
        ${botUrl ? `<a class="btn" href="${botUrl}">Yulduzlarim — botda ochish</a>` : ""}
        ${packs.length && buyUrl ? `<a class="btn ghost" href="${buyUrl}">Yulduz sotib olish</a>` : ""}
      </div>
    </section>`
    : "";
  const faq = [
    ...(stars ? [["Yulduz nima va u nimaga kerak?", "Yulduz — Yuk Ekspert ichidagi ball. Do'st taklif qilib, missiyalarni bajarib yoki promokod bilan bepul yig'iladi, xohlasangiz sotib olinadi. Yig'ilgan yulduzga Pro yoki Max obuna olinadi yoki do'stga sovg'a qilinadi."]] : []),
    ["Free'da nimalar cheklangan?", `Yopiq guruhlardagi va ovozli e'lonlar kelmaydi, ${PLANS.free.maxSources} tadan ko'p guruh tanlab bo'lmaydi. Ochiq guruhlardagi matnli e'lonlar esa to'liq keladi.`],
    ["Yuk beruvchilar uchun ham bormi?", "Ha. Botda «Menda yuk bor» ni tanlang va yukni oddiy matn yoki ovozli xabar bilan yuboring — e'lon mos haydovchilarga boradi."],
  ];
  const base = site.base ?? "";
  const head = headTags({
    title: "Yuk Ekspert — yuk e'lonlari, yuk tashish va logistika O'zbekistonda",
    description: "Yuk Ekspert — O'zbekiston bo'ylab yuk e'lonlari bir joyda: yuzdan ortiq Telegram yuk guruhidagi e'lonlar haydovchiga soniyalarda yetadi. Yuk beruvchi e'lonni bepul joylaydi. Bot, sayt va Android ilova.",
    path: "/",
    site,
    jsonLd: [
      { "@context": "https://schema.org", "@type": "Organization", name: "Yuk Ekspert", url: `${base}/`, logo: `${base}/icon.png`, sameAs: bot ? [`https://t.me/${bot}`] : [] },
      { "@context": "https://schema.org", "@type": "WebSite", name: "Yuk Ekspert", alternateName: ["Yuk Expert", "Юк Эксперт"], url: `${base}/`, inLanguage: "uz" },
      ...(apk ? [{ "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Yuk Ekspert", operatingSystem: "Android", applicationCategory: "BusinessApplication", downloadUrl: `${base}/pub/app/android`, offers: { "@type": "Offer", price: "0", priceCurrency: "UZS" } }] : []),
      { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
    ],
  });
  return `<!doctype html>
<html lang="uz">
<head>
${head}
<script>if(location.hash.indexOf("tgWebAppData")>=0)location.replace("/?app=1"+location.hash)</script>
<style>${SITE_CSS}</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <a class="logo" href="/">Yuk Ekspert</a>
    <nav><a href="/yuk-elonlari">Yuk e'lonlari</a><a class="hide" href="#obunalar">Obunalar</a>${stars ? '<a class="hide" href="#yulduz">Yulduz</a>' : ""}<a class="in" href="/?web=1">Kirish</a></nav>
  </header>

  <main>
    <div class="hero">
      <span class="eyebrow">Yuk e'lonlari · O'zbekiston</span>
      <h1>Yuk guruhda chiqishi bilan — sizda</h1>
      <p>Yuk Ekspert yuk tashish guruhlarini kechayu kunduz kuzatadi va mos e'lonni bir necha soniyada Telegram botingizga yetkazadi. Transport va viloyatni belgilang — qolganini bot qiladi.</p>
      <div class="cta">
        ${botUrl ? `<a class="btn" href="${botUrl}">Telegram botni ochish</a>` : ""}
        ${apk ? '<a class="btn ghost" href="/pub/app/android">Android ilova</a>' : ""}
        <a class="btn ghost" href="/yuk-elonlari">Bugungi e'lonlar</a>
      </div>
      ${numbers}
    </div>

    <section id="qanday">
      <span class="eyebrow">Qanday ishlaydi</span>
      <h2>Bir daqiqada boshlaysiz</h2>
      <p class="lead">Yuk beruvchi ham shu botda e'lon beradi — matn yozib yoki ovozli xabar qilib.</p>
      <div class="grid steps">
        <div class="box step"><h3>Botni oching</h3><p>Telegram'da /start bosing va «Men haydovchiman» ni tanlang.</p></div>
        <div class="box step"><h3>Filtrni sozlang</h3><p>Transport turi, viloyatlar va xohlasangiz — aynan qaysi guruhlar.</p></div>
        <div class="box step"><h3>Yukni oling</h3><p>Mos e'lon chiqishi bilan botga keladi. Bir tugma bilan qo'ng'iroq qilasiz.</p></div>
      </div>
    </section>

    <section>
      <span class="eyebrow">Imkoniyatlar</span>
      <h2>Faqat keragi, kechikmasdan</h2>
      <p class="lead">Bitta hisob — botda, Telegram ichidagi Mini App'da va Android ilovada.</p>
      <div class="grid">
        <div class="box"><h3>Tez</h3><p>E'lon guruhga yozilgan zahoti yuboriladi. Takror e'lonlar bir marta keladi.</p></div>
        <div class="box"><h3>Aniq filtr</h3><p>Transport, yuklash viloyati va guruhlar bo'yicha. Reklama va quruq gap tashlanadi.</p></div>
        <div class="box"><h3>Yo'nalish bo'yicha</h3><p>Qayerdan qayerga kerakligini tanlang — faqat shu yo'nalishdagi yuklar keladi.</p></div>
        <div class="box"><h3>Sizning guruhlaringiz</h3><p>Telegram akkauntingizni ulang — siz a'zo bo'lgan guruhlar ham shu oqimga qo'shiladi.</p></div>
        <div class="box"><h3>Ovozli e'lonlar</h3><p>Ovozli xabar va dumaloq videolar matnga o'girilib keladi (Pro va Max).</p></div>
        <div class="box"><h3>Yordamchi 24/7</h3><p>Qiynalsangiz yordamchimizga yozing: tushuntiradi va muammoni hal qiladi.</p></div>
      </div>
    </section>

    ${regions.length ? `<section>
      <span class="eyebrow">Hududlar</span>
      <h2>Viloyatlar bo'yicha yuk e'lonlari</h2>
      <p class="lead">Yuk qayerdan ketishini tanlang — o'sha hududdan chiqqan bugungi e'lonlarni ko'rasiz. Yuk bermoqchi bo'lsangiz — <a href="/yuk-berish">yuk e'lon berish</a>; xizmat haqida — <a href="/logistika">logistika va yuk tashish</a>.</p>
      <div class="tags">${regions.map((r) => `<a href="/yuk-elonlari/${esc(r.slug)}">${esc(r.from)} yuk</a>`).join("")}</div>
    </section>` : ""}

    <section id="obunalar">
      <span class="eyebrow">Obunalar</span>
      <h2>Free bilan boshlang</h2>
      <p class="lead">Ochiq guruhlardagi e'lonlar bepul. Ko'proq kerak bo'lsa — Pro yoki Max.</p>
      <div class="plans">${["free", "pro", "max"].map(card).join("")}
      </div>

      <h3 class="sub">Obunani qanday olaman</h3>
      <div class="grid steps four">
        <div class="box step"><h3>Yordamchiga yozing</h3><p>${support ? `Telegram'da <a href="${askUrl("pro")}">@${esc(support)}</a> ga` : "Yordamchimizga"} qaysi obuna kerakligini ayting.</p></div>
        <div class="box step"><h3>To'lang</h3><p>Click, Payme yoki bank ilovasi orqali — aynan obuna narxini.</p></div>
        <div class="box step"><h3>Chekni yuboring</h3><p>To'lov cheki rasmini o'sha chatga tashlang.</p></div>
        <div class="box step"><h3>Obuna yoqiladi</h3><p>Chek tekshirilgach: haftalik — 7 kun, oylik — ${esc(String(days))} kun.${offers.length ? ' Yoki <a href="#yulduz">yulduzga</a> oling.' : ""}</p></div>
      </div>
      ${settings?.payInfo ? `<div class="pay"><b>To'lov rekvizitlari</b>${esc(settings.payInfo)}</div>` : ""}
      <p class="note">Obuna Telegram hisobingizga bog'lanadi: bot, Mini App va ilovada birdek ishlaydi. Aynan ko'rsatilgan summani to'lang — boshqa summa tushsa, farqi qaytariladi, lekin bu vaqt oladi. Soxta chek yuborgan hisob bloklanadi.${owner ? ` Yordamchi javob bermasa — <a href="https://t.me/${esc(owner)}">@${esc(owner)}</a> ga yozing.` : ""}</p>
    </section>

    ${starSection}

    <section>
      <span class="eyebrow">Savollar</span>
      <h2>Ko'p so'raladi</h2>
      <div style="margin-top:26px">
      <details><summary>Free'da nimalar cheklangan?</summary><p>Yopiq guruhlardagi va ovozli e'lonlar kelmaydi, ${PLANS.free.maxSources} tadan ko'p guruh tanlab bo'lmaydi. Ochiq guruhlardagi matnli e'lonlar esa to'liq va kechiktirmasdan keladi.</p></details>
      <details><summary>Pro va Max farqi nima?</summary><p>Pro'da faqat o'z Telegram akkauntingiz a'zo bo'lgan yopiq guruhlar o'qiladi. Max'da tizimga ulangan hamma yopiq guruhlar ochiladi, guruh tanlash limiti ${PLANS.max.maxSources} ta va e'lon sizga birinchi yuboriladi.</p></details>
      ${stars ? "<details><summary>Yulduz nima va u nimaga kerak?</summary><p>Yulduz — Yuk Ekspert ichidagi ball. Do'st taklif qilib, missiyalarni bajarib yoki promokod bilan bepul yig'iladi, xohlasangiz sotib olinadi. Yig'ilgan yulduzga Pro yoki Max obuna olinadi yoki do'stga sovg'a qilinadi. Hammasi botdagi «⭐ Yulduzlarim» bo'limida.</p></details>" : ""}
      <details><summary>Telegram akkauntni ulash xavfsizmi?</summary><p>Akkaunt faqat siz a'zo bo'lgan yuk guruhlaridagi e'lonlarni o'qish uchun ishlatiladi, nomingizdan hech narsa yozilmaydi. Istalgan payt Sozlamalardan uzib qo'yasiz. Ulash bepul.</p></details>
      <details><summary>Yuk beruvchilar uchun ham bormi?</summary><p>Ha. Botda «Menda yuk bor» ni tanlang va yukni oddiy matn yoki ovozli xabar bilan yuboring — e'lon mos haydovchilarga boradi. Bu bepul.</p></details>
      </div>
    </section>
  </main>

  <footer>
    <span>© ${new Date().getFullYear()} Yuk Ekspert</span>
    <span>${botUrl ? `<a href="${botUrl}">Bot</a> · ` : ""}${support ? `<a href="https://t.me/${esc(support)}">Yordamchi</a> · ` : ""}${owner ? `<a href="https://t.me/${esc(owner)}">Loyiha egasi</a> · ` : ""}<a href="/yuk-elonlari">Yuk e'lonlari</a> · <a href="/yuk-berish">Yuk berish</a> · <a href="/logistika">Logistika</a> · <a href="/?web=1">Web ilova</a></span>
  </footer>
</div>
</body>
</html>`;
}
