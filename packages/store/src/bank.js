// Bank kirimlari (2026-12-12, Azimjon: «@HUMOcardbot ga kartamni bog'ladim … Sarvarga bog'lab to'lovlarni tasdiqlay olamiz»).
// Collector asosiy akkauntda bank botining «To'ldirish» xabarlarini o'qiydi (apps/collector/src/bank.js) va shu yerga
// FAQAT summa, vaqt va «📍» qatorini (pul qaysi ilovadan keldi) yozadi — qoldiq va karta raqami saqlanmaydi.
// matchBankIncomes: ochiq to'lov (chek) ↔ ishlatilmagan kirim: summa + vaqt (+ ilova) mos kelsa — to'lov tasdiqlanadi.
// Mos kirim topilmasa hech narsa qilinmaydi (egasi hal qiladi): tizim o'zi rad etmaydi va bloklamaydi.
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const TASHKENT_MS = 5 * HOUR; // UTC+5, yozgi vaqt yo'q

export const BANK_MATCH = {
  nearMs: 10 * MINUTE, // chekdagi vaqt ma'lum: kirim shu oraliqda bo'lsin
  backMs: 3 * HOUR, // chekdagi vaqt noma'lum: chek yuborilishidan shuncha oldingi kirimlar (faqat bittagina bo'lsa)
  lateMs: 15 * MINUTE, // kirim chekdan keyinroq kelishi mumkin (bank boti kechiksa)
  feeShare: 0.03, // chekda komissiya bilan yozilgan bo'lishi mumkin: kirim shu ulushgacha kam bo'lsa ham mos
};

// To'lov ilovasi: chekdagi nom (Sarvar o'qiydi) va bank xabaridagi «📍 ZOOMRAD P2P …» qatori bir xil so'zga keltiriladi
const APPS = [
  ["zoomrad", /zoomrad|zumrad|zoom\s*rad/],
  ["click", /click|klik/],
  ["payme", /payme|pay\s*me/],
  ["uzum", /uzum|apelsin/],
  ["paynet", /paynet/],
  ["anor", /anor/],
  ["alif", /alif/],
  ["humans", /humans/],
  ["xazna", /xazna|hazna/],
  ["oson", /oson/],
  ["tbc", /tbc/],
  ["kapital", /kapital/],
  ["ipak", /ipak/],
  ["davr", /davr/],
  ["milliy", /milliy|nbu/],
];
export function payApp(text) {
  const t = String(text ?? "").toLowerCase();
  return APPS.find(([, re]) => re.test(t))?.[0] ?? null;
}

// Toshkent vaqti bo'yicha sana-vaqt → ms
export const tashkentMs = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - TASHKENT_MS;

// Chekdagi vaqt matni («12.12.2026 12:17», «2026-12-12 12:17:45», «12:17») → ms | null. Sana yo'q bo'lsa — chek
// yuborilgan kun (kelajakka tushib qolsa — kechagi kun)
export function receiptTime(text, createdAt) {
  const s = String(text ?? "");
  const hm = s.match(/(?<!\d)([01]?\d|2[0-3]):([0-5]\d)/);
  if (!hm) return null;
  const [h, mi] = [Number(hm[1]), Number(hm[2])];
  const iso = s.match(/(20\d\d)[-./](\d{1,2})[-./](\d{1,2})/);
  const dmy = s.match(/(?<!\d)(\d{1,2})[-./](\d{1,2})[-./](20\d\d|\d\d)(?!\d)/);
  if (iso) return tashkentMs(Number(iso[1]), Number(iso[2]), Number(iso[3]), h, mi);
  if (dmy) return tashkentMs(Number(dmy[3]) < 100 ? 2000 + Number(dmy[3]) : Number(dmy[3]), Number(dmy[2]), Number(dmy[1]), h, mi);
  const day = new Date(createdAt + TASHKENT_MS);
  let t = tashkentMs(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), h, mi);
  if (t > createdAt + BANK_MATCH.lateMs) t -= 24 * HOUR;
  return t;
}

export function migrateBank(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS bank_incomes (
    id INTEGER PRIMARY KEY,
    msg_id INTEGER NOT NULL UNIQUE,   -- bank botining xabari (bir xabar bir marta yoziladi)
    amount INTEGER NOT NULL,          -- so'm
    paid_at INTEGER NOT NULL,         -- xabardagi vaqt (ms)
    via TEXT,                         -- «📍» qatori: pul qaysi ilovadan keldi
    created_at INTEGER NOT NULL,
    payment_id INTEGER                -- shu kirim bilan tasdiqlangan to'lov (bir kirim — bitta to'lov)
  )`);
  db.exec("CREATE INDEX IF NOT EXISTS bank_incomes_free ON bank_incomes (amount, paid_at) WHERE payment_id IS NULL");
  const pay = db.prepare("PRAGMA table_info(payments)").all().map((c) => c.name);
  if (pay.length && !pay.includes("bank_income")) db.exec("ALTER TABLE payments ADD COLUMN bank_income INTEGER");
  if (pay.length && !pay.includes("pay_app")) db.exec("ALTER TABLE payments ADD COLUMN pay_app TEXT");
}

// Bitta to'lovga mos kirim (sof funksiya). payment — { amount, price, paidAt (matn), createdAt, app };
// incomes — ishlatilmagan kirimlar [{ id, amount, paidAt, via }]. → kirim | null
export function pickIncome(payment, incomes, rules = BANK_MATCH) {
  if (payment.amount == null || !payment.price || payment.amount < payment.price) return null;
  const app = payApp(payment.app);
  const fits = incomes.filter((i) => {
    if (i.amount > payment.amount || i.amount < payment.amount * (1 - rules.feeShare) || i.amount < payment.price) return false;
    if (i.paidAt > payment.createdAt + rules.lateMs) return false;
    const from = payApp(i.via);
    return !(app && from && app !== from); // chek bir ilovadan, kirim boshqasidan — mos emas
  });
  const t = receiptTime(payment.paidAt, payment.createdAt);
  if (t != null) {
    const near = fits.filter((i) => Math.abs(i.paidAt - t) <= rules.nearMs).sort((a, b) => Math.abs(a.paidAt - t) - Math.abs(b.paidAt - t));
    return near[0] ?? null;
  }
  // Chekdagi vaqt o'qilmagan: faqat bittagina nomzod bo'lsa (ikkita bo'lsa — qaysi biri ekanini bilib bo'lmaydi)
  const recent = fits.filter((i) => i.paidAt >= payment.createdAt - rules.backMs);
  return recent.length === 1 ? recent[0] : null;
}

const incomeRow = (r) => r && { id: r.id, msgId: r.msg_id, amount: r.amount, paidAt: r.paid_at, via: r.via ?? null, createdAt: r.created_at, paymentId: r.payment_id ?? null };

export function createBankQueries(db, now) {
  // To'lovga mos, hali ishlatilmagan kirim (pickIncome qoidalari bilan). p — payments qatori
  const incomeFor = (p) => {
    if (p.amount == null) return null;
    const incomes = db
      .prepare("SELECT * FROM bank_incomes WHERE payment_id IS NULL AND amount <= ? AND amount >= ? AND paid_at >= ? ORDER BY paid_at")
      .all(p.amount, Math.floor(p.amount * (1 - BANK_MATCH.feeShare)), p.created_at - 48 * HOUR)
      .map(incomeRow);
    return pickIncome({ amount: p.amount, price: p.price, paidAt: p.paid_at, createdAt: p.created_at, app: p.pay_app }, incomes);
  };
  // Shu chekning tranzaksiya raqami avvalroq (rad etilmagan) boshqa to'lovda ishlatilganmi — bitta chek ikki marta yuborilgan
  const reusedReceipt = (p) => Boolean(p.txn && db.prepare("SELECT 1 FROM payments WHERE txn = ? AND id < ? AND status <> 'rejected'").get(p.txn, p.id));

  return {
    // Egasi to'lovni QO'LDA tasdiqladi (decidePayment): shu to'lovning kirimi «ishlatilgan» deb belgilanadi — aks holda u
    // bo'sh qolib, keyin xuddi shu summa/vaqt yozilgan boshqa (soxta yoki takror) chekni o'zi tasdiqlab yuborishi mumkin edi.
    // payments.bank_income YOZILMAYDI: u faqat «bank xabari bilan tasdiqlandi» degani
    spendBankIncome(paymentId) {
      const p = db.prepare("SELECT id, amount, price, paid_at, created_at, pay_app FROM payments WHERE id = ?").get(paymentId);
      const income = p ? incomeFor(p) : null;
      return income ? db.prepare("UPDATE bank_incomes SET payment_id = ? WHERE id = ? AND payment_id IS NULL").run(p.id, income.id).changes > 0 : false;
    },
    // → true (yangi yozildi) | false (shu xabar avval yozilgan yoki ma'lumot yaroqsiz)
    addBankIncome({ msgId, amount, paidAt, via = null }) {
      if (!Number.isInteger(msgId) || !Number.isInteger(amount) || amount <= 0 || !Number.isFinite(paidAt)) return false;
      return db.prepare("INSERT OR IGNORE INTO bank_incomes (msg_id, amount, paid_at, via, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(msgId, amount, Math.round(paidAt), via ? String(via).slice(0, 80) : null, now()).changes > 0;
    },
    bankIncome(id) {
      return incomeRow(db.prepare("SELECT * FROM bank_incomes WHERE id = ?").get(id));
    },
    // Bank kuzatuvi ishlayaptimi: oxirgi shuncha vaqt ichida kirim yozilganmi
    bankSeenSince(since) {
      return Boolean(db.prepare("SELECT 1 FROM bank_incomes WHERE created_at >= ? LIMIT 1").get(since));
    },
    // Ochiq to'lovlar (held / asked) ↔ ishlatilmagan kirimlar. Mos kelgani tasdiqlanadi (decidePayment) → [to'lov, …]
    matchBankIncomes() {
      const done = [];
      const open = db.prepare("SELECT id, chat_id, amount, price, paid_at, created_at, pay_app, txn, stars, sure FROM payments WHERE status IN ('held', 'asked') AND bank_income IS NULL ORDER BY id").all();
      for (const p of open) {
        // Takror yuborilgan chek (tranzaksiya raqami avval ishlatilgan) hech qachon o'zi tasdiqlanmaydi — egasi hal qiladi
        if (reusedReceipt(p)) continue;
        // Yulduzcha — qaytarib bo'lmaydigan «pul»: yordamchi shubhali degan chek faqat egasi orqali (2026-12-12)
        if (p.stars != null && p.sure === 0) continue;
        // Oxirgi 30 kunda to'lovi rad etilgan odam (soxta chek yuborgan bo'lishi mumkin) — hech qachon o'zi tasdiqlanmaydi
        if (db.prepare("SELECT 1 FROM payments WHERE chat_id = ? AND status = 'rejected' AND created_at > ?").get(p.chat_id, now() - 30 * 24 * HOUR)) continue;
        const income = incomeFor(p);
        // Bitta kirimga ikki ochiq chek da'vogar (summa va vaqti bir xil): qaysi biri haqiqiy ekanini bilib bo'lmaydi —
        // ikkalasi ham egasiga qoladi (soxta chek haqiqiy to'lovchining pulini «egallab» olmasin)
        if (income && open.some((o) => o.id !== p.id && o.amount != null && !reusedReceipt(o) && pickIncome({ amount: o.amount, price: o.price, paidAt: o.paid_at, createdAt: o.created_at, app: o.pay_app }, [income]))) continue;
        if (!income) continue;
        // Nostandart summa (2026-12-13, Azimjon): kartaga narxdan KO'P pul tushgan — ortiqchasini qaytarish kerak, shuning
        // uchun bunday to'lov o'zi tasdiqlanmaydi, egasi hal qiladi. (Chekdagi komissiya bunga kirmaydi: unda kirim = narx)
        if (income.amount !== p.price) continue;
        // Kirim band qilinadi (boshqa jarayon olib ulgurgan bo'lsa — o'tkazib yuboriladi), keyin to'lov tasdiqlanadi
        if (!db.prepare("UPDATE bank_incomes SET payment_id = ? WHERE id = ? AND payment_id IS NULL").run(p.id, income.id).changes) continue;
        db.prepare("UPDATE payments SET bank_income = ? WHERE id = ?").run(income.id, p.id);
        const decided = this.decidePayment(p.id, true, null);
        if (decided) done.push(decided);
        else {
          db.prepare("UPDATE bank_incomes SET payment_id = NULL WHERE id = ?").run(income.id);
          db.prepare("UPDATE payments SET bank_income = NULL WHERE id = ?").run(p.id);
        }
      }
      return done;
    },
  };
}
