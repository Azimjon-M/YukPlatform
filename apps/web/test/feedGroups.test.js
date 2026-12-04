// Obuna va guruh ro'yxati yordamchi funksiyalari testi
import { test } from "node:test";
import assert from "node:assert/strict";
import { CLOSED_PRO_HINT, OWN_NO_ACCOUNT_HINT, PLANS_SITE_URL, SITE_URL, buyUrl, formatPlanUntil, selectGroupScope } from "../src/feedGroups.js";

test("selectGroupScope: Telegram akkaunt ulanmagan bo'lsa «Akkauntimdagi» ochilmaydi va ogohlantirish chiqadi", () => {
  assert.deepEqual(selectGroupScope("own", false), { scope: "all", needsAccount: true, message: OWN_NO_ACCOUNT_HINT });
  assert.match(OWN_NO_ACCOUNT_HINT, /Telegram akkaunt.*ulaganingizdan so'ng ochiladi/i);
  assert.deepEqual(selectGroupScope("own", true), { scope: "own", needsAccount: false, message: null });
  assert.deepEqual(selectGroupScope("all", false), { scope: "all", needsAccount: false, message: null });
});

test("formatPlanUntil: muddat bo'lsa sana, null bo'lsa Muddatsiz, undefined bo'lsa null", () => {
  assert.equal(formatPlanUntil(Date.UTC(2026, 11, 27)), "27.12.2026 gacha");
  assert.equal(formatPlanUntil(null), "Muddatsiz");
  assert.equal(formatPlanUntil(undefined), null);
  assert.equal(formatPlanUntil(0), null);
});

test("obuna havolalari: sayt obuna bo'limi va yordamchi xati", () => {
  assert.equal(PLANS_SITE_URL, `${SITE_URL}/#obunalar`);
  assert.match(buyUrl("pro"), /https:\/\/t\.me\/YukExperti\?text=.*Pro/);
  assert.match(buyUrl("max"), /https:\/\/t\.me\/YukExperti\?text=.*Max/);
  assert.match(CLOSED_PRO_HINT, /⭐ Obuna/);
});
