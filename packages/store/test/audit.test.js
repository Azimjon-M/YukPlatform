import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { backupCritical, openStore } from "../src/index.js";

const DAY = 86_400_000;

test("yulduz hisob-kitobi: halol harakatlar toza; qo'lda yozilgan begona yulduz ushlanadi", () => {
  let time = 1_800_000_000_000;
  const store = openStore({ file: ":memory:", now: () => time });
  for (const id of [1, 2, 3]) store.saveDriver(id, { name: `U${id}`, phone: `+99890000000${id}` });
  store.setStarSettings({ cash: { price: 1500, packs: [10, 30, 100] } });
  // naqd xarid, promokod, kod orqali jo'natish (ishlatilgan, bekor qilingan, kutayotgan), qo'lda berish
  const pay = store.claimStarPayment?.({ chatId: 1, amount: 45_000 }) ?? store.claimPayment({ chatId: 1, plan: "stars", amount: 45_000 });
  store.decidePayment(pay.payment.id, true);
  store.savePromoCode({ code: "SINOV", stars: 25, maxUses: 2 });
  assert.equal(store.redeemStarGift(2, "SINOV").ok, true);
  const sent = store.createStarCode(1, 10);
  assert.equal(store.redeemStarGift(3, sent.code).ok, true);
  const back = store.createStarCode(1, 10);
  store.cancelStarGift(1, back.code);
  store.createStarCode(2, 10);
  store.addStars(3, 7, "admin");

  const clean = store.starAudit();
  assert.deepEqual(clean.problems, []);
  assert.equal(clean.ok, true);
  assert.deepEqual([clean.created.cash, clean.created.promo, clean.created.admin, clean.inCodes], [30, 25, 7, 10]);
  assert.equal(clean.held + clean.inCodes, 30 + 25 + 7, "yaratilgan = hisoblarda + kodlarda");

  // Begona yozuvlar: asossiz naqd, ikkinchi marta promokod, yo'q koddan kelgan yulduz, noma'lum tur
  store.addStars(2, 500, "cash", "999");
  store.addStars(2, 25, "promo", "SINOV");
  store.addStars(3, 40, "receive", "YOQKODYOQKODYOQK");
  store.addStars(3, 5, "sehr");
  const bad = store.starAudit();
  assert.equal(bad.ok, false);
  const types = bad.problems.map((p) => p.type);
  for (const t of ["cash", "promo", "receive", "kind", "transfer"]) assert.ok(types.includes(t), `${t} topilishi kerak: ${JSON.stringify(bad.problems)}`);
});

test("zaxira nusxa: muhim jadvallar alohida faylga ko'chadi, eski nusxalar tozalanadi", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "yuk-backup-"));
  try {
    // Fayldagi baza kerak (ATTACH); bu — vaqtinchalik papkadagi sinov bazasi, jonli baza emas
    const src = new DatabaseSync(path.join(dir, "src.db"));
    src.exec("CREATE TABLE drivers (chat_id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE star_tx (id INTEGER PRIMARY KEY, amount INTEGER); CREATE TABLE posts (id INTEGER PRIMARY KEY, text TEXT);");
    src.exec("INSERT INTO drivers VALUES (1, 'A'), (2, 'B'); INSERT INTO star_tx VALUES (1, 10); INSERT INTO posts VALUES (1, 'katta jadval');");
    src.close();
    const out = path.join(dir, "zaxira");
    let now = Date.UTC(2026, 11, 1, 6);
    for (let i = 0; i < 4; i++) {
      const r = backupCritical({ file: path.join(dir, "src.db"), dir: out, now, keep: 3 });
      assert.deepEqual([r.tables, r.rows, r.counts.drivers], [2, 3, 2]);
      now += DAY;
    }
    const files = readdirSync(out).sort();
    assert.deepEqual(files, ["yuk-muhim-2026-12-02.db", "yuk-muhim-2026-12-03.db", "yuk-muhim-2026-12-04.db"]);
    assert.equal(statSync(path.join(out, files[0])).mode & 0o777, 0o600);
    // Shu kuni qayta olinsa — yangi fayl qo'shilmaydi (ustidan yoziladi); yarim qolgan fayllar tozalanadi
    writeFileSync(path.join(out, "yuk-muhim-2026-11-01.db.tmp"), "yarim");
    const again = backupCritical({ file: path.join(dir, "src.db"), dir: out, now: now - DAY, keep: 3 });
    assert.equal(again.kept, 3);
    assert.deepEqual(readdirSync(out).sort(), files);
    // Hajm chegarasi: jami maxBytes dan oshsa eskilari o'chadi, eng yangisi doim qoladi
    const tight = backupCritical({ file: path.join(dir, "src.db"), dir: out, now: now - DAY, keep: 3, maxBytes: 1 });
    assert.deepEqual([tight.kept, readdirSync(out)], [1, ["yuk-muhim-2026-12-04.db"]]);
    // Diskda joy kam — nusxa olinmaydi, mavjud nusxa joyida qoladi, yarim fayl qolmaydi
    assert.throws(() => backupCritical({ file: path.join(dir, "src.db"), dir: out, now, freeBytes: 10 }), /joy kam/);
    assert.deepEqual(readdirSync(out), ["yuk-muhim-2026-12-04.db"]);
    const copy = new DatabaseSync(path.join(out, "yuk-muhim-2026-12-04.db"), { readOnly: true });
    assert.deepEqual(copy.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r.name), ["drivers", "star_tx"]);
    assert.equal(copy.prepare("SELECT name FROM drivers WHERE chat_id = 2").get().name, "B");
    copy.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
