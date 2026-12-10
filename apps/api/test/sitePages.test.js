// Qidiruv tizimlari uchun ochiq sahifalar (sitePages.js) — sof funksiyalar, tarmoqsiz
import assert from "node:assert/strict";
import { test } from "node:test";

import { REGION_PAGES, SITE_PATHS, loadsPage, logisticsPage, regionPage, robotsTxt, shipperPage, sitemapXml } from "../src/sitePages.js";

const site = { base: "https://sayt.test", google: "g-kod", yandex: "y-kod" };

test("viloyat sahifalari: manzil bo'lagi lotincha, takrorsiz; xorij yo'q", () => {
  const slugs = REGION_PAGES.map((r) => r.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const slug of slugs) assert.match(slug, /^[a-z-]+$/, slug);
  assert.equal(regionPage("toshkent").id, "toshkent_sh");
  assert.equal(regionPage("toshkent-viloyati").id, "toshkent");
  assert.equal(regionPage("fargona").from, "Farg'onadan");
  assert.equal(regionPage("xorij"), null);
});

test("robots.txt va sitemap.xml: API yopiq, hamma sahifa ro'yxatda", () => {
  const robots = robotsTxt(site.base);
  assert.match(robots, /Disallow: \/pub\//);
  assert.match(robots, /Sitemap: https:\/\/sayt\.test\/sitemap\.xml/);
  const map = sitemapXml(site.base, "2026-12-10");
  for (const path of SITE_PATHS) assert.ok(map.includes(`<loc>https://sayt.test${path}</loc>`), path);
  assert.match(map, /<lastmod>2026-12-10<\/lastmod>/);
});

test("yuk e'lonlari sahifasi: sarlavha, canonical, e'lonlar xavfsiz chiqadi, tasdiqlash teglari", () => {
  const loads = [{ from: "Andijon", to: "Toshkent", cargo: "<b>piyoz</b> · 20 tonna", vehicle: "Fura", price: null, ago: "5 daq oldin" }];
  const all = loadsPage({ loads, total: 4500, site, bot: "Bot_nomi", apk: true });
  assert.match(all, /<title>Yuk e&#39;lonlari bugun/);
  assert.ok(all.includes('<link rel="canonical" href="https://sayt.test/yuk-elonlari">'));
  assert.ok(all.includes("&lt;b&gt;piyoz&lt;/b&gt;"));
  assert.ok(all.includes('content="g-kod"') && all.includes('content="y-kod"'));
  assert.ok(all.includes("t.me/Bot_nomi?start=sayt"));
  assert.ok(all.includes("<b>4500</b>"));

  const region = regionPage("andijon");
  const one = loadsPage({ loads: [], region, site });
  assert.match(one, /<h1>Andijondan yuk e'lonlari<\/h1>/);
  assert.ok(one.includes('href="https://sayt.test/yuk-elonlari/andijon"'));
  assert.ok(one.includes("Hozircha bu yerda yangi e'lon yo'q"));
});

test("logistika va yuk berish sahifalari", () => {
  assert.match(logisticsPage({ site, stats: { sources: 120, posts: 9000 } }), /<h1>Logistika va yuk tashish O'zbekistonda<\/h1>/);
  const page = shipperPage({ site });
  assert.match(page, /<h1>Yuk e'lon berish/);
  assert.ok(page.includes('"@type":"FAQPage"'));
});
