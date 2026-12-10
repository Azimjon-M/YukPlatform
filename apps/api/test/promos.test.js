import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openStore } from "@yuk/store";
import { createApp } from "../src/app.js";

let server, base, store, promoDir;
const processes = { list: () => [], logs: () => ({ lines: [], last: 0 }) };

before(async () => {
  store = openStore({ file: ":memory:" });
  store.saveDriver(7, { name: "Ali", role: "haydovchi", phone: "+998900000007", isAdmin: true });
  store.setPlanSettings({ prices: { pro: 49_000, max: 0 }, days: 30 });
  const dist = mkdtempSync(path.join(tmpdir(), "yuk-admin-"));
  writeFileSync(path.join(dist, "index.html"), "<!doctype html>");
  promoDir = mkdtempSync(path.join(tmpdir(), "yuk-promo-"));
  const app = createApp({ store, processes, env: {}, adminDist: dist, promoDir });
  await new Promise((resolve) => (server = app.listen(0, "127.0.0.1", resolve)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  store.close();
});

const admin = { "x-yuk-admin": "1", "content-type": "application/json" };
const call = (method, url, body, headers = admin) =>
  fetch(base + url, { method, headers, body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));

test("aksiyalar API: yaratish, xato sababi, rasm (faqat haqiqiy rasm), sinov, to'xtatish, o'chirish", async () => {
  const start = Date.now() + 3_600_000;
  const bad = await call("POST", "/api/promos", { kind: "gift", title: "", text: "x", startAt: start, giftDays: 7 });
  assert.deepEqual([bad.status, bad.body.error], [400, "Sarlavha yozilmagan"]);
  const made = await call("POST", "/api/promos", { kind: "gift", title: "Sovg'a", text: "7 kun Pro", startAt: start, giftDays: 7 });
  assert.equal(made.status, 201);
  const id = made.body.id;
  assert.deepEqual([made.body.items[0].state, made.body.items[0].waiting, made.body.base.prices.pro], ["wait", 1, 49_000]);

  const notImage = await call("PUT", `/api/promos/${id}/image`, Buffer.from("<html>salom dunyo</html>"), { "x-yuk-admin": "1", "content-type": "image/jpeg" });
  assert.equal(notImage.status, 400);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
  const up = await call("PUT", `/api/promos/${id}/image`, png, { "x-yuk-admin": "1", "content-type": "image/png" });
  assert.equal(up.status, 200);
  assert.match(up.body.items[0].image, /\.png$/);
  assert.equal(readdirSync(promoDir).length, 1);
  assert.equal((await fetch(`${base}/api/promos/${id}/image`)).status, 200);
  await call("PUT", `/api/promos/${id}/image`, png, { "x-yuk-admin": "1", "content-type": "image/png" });
  assert.equal(readdirSync(promoDir).length, 1, "eski rasm o'chiriladi");

  assert.deepEqual((await call("POST", `/api/promos/${id}/test`, {})).body, { ok: true, admins: 1 });
  assert.equal((await call("PATCH", `/api/promos/${id}`, { on: false })).body.items[0].state, "off");
  const edit = await call("PUT", `/api/promos/${id}`, { kind: "notice", title: "Yangi", text: "matn", startAt: start });
  assert.equal(edit.status, 400, "to'xtatilgan aksiya tahrirlanmaydi");
  const gone = await call("DELETE", `/api/promos/${id}`);
  assert.deepEqual(gone.body.items, []);
  assert.equal(existsSync(path.join(promoDir, up.body.items[0].image)), false);
  assert.equal((await call("DELETE", "/api/promos/999")).status, 404);
});

test("chegirma: /plan-settings odatdagi narxni beradi (tahrir uchun), discount — amaldagisi", async () => {
  const made = await call("POST", "/api/promos", { kind: "discount", title: "Yangi yil", text: "29 ming", startAt: Date.now() - 1000, endAt: Date.now() + 86_400_000, prices: { prices: { pro: 29_000 } } });
  assert.equal(made.status, 201);
  const settings = (await call("GET", "/api/plan-settings", undefined, {})).body;
  assert.deepEqual([settings.prices.pro, settings.discount.prices.pro, settings.discount.title], [49_000, 29_000, "Yangi yil"]);
  assert.equal(store.planSettings().prices.pro, 29_000);
});

test("promokod API: yaratish, takror kod — 400, to'xtatish, o'chirish", async () => {
  const made = await call("POST", "/api/promo-codes", { code: "yangi2027", maxUses: 10, prices: { prices: { pro: 25_000 } } });
  assert.equal(made.status, 201);
  const code = made.body.codes[0];
  assert.deepEqual([code.code, code.state, code.maxUses, code.activated], ["YANGI2027", "run", 10, 0]);
  assert.equal((await call("POST", "/api/promo-codes", { code: "YANGI2027", prices: { prices: { pro: 20_000 } } })).status, 400);
  assert.equal((await call("PATCH", `/api/promo-codes/${code.id}`, { on: false })).body.codes[0].state, "off");
  assert.deepEqual((await call("DELETE", `/api/promo-codes/${code.id}`)).body.codes, []);
  assert.equal((await call("DELETE", `/api/promo-codes/${code.id}`)).status, 404);
});
