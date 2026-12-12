import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore, tashkentMs } from "@yuk/store";
import { isBankBot, parseBankIncome, takeBankMessage } from "../src/bank.js";

// Namuna — to'qima raqamlar bilan (haqiqiy karta va qoldiq testga yozilmaydi)
const SAMPLE = ["🎉 To'ldirish", "➕ 10.000,00 UZS", "📍 ZOOMRAD P2P VISA2HUM", "💳 HUMOCARD *0000", "🕓 12:17 12.12.2026", "💰 123.456,00 UZS"].join("\n");

test("bank xabari: summa, vaqt va ilova olinadi; qoldiq va karta olinmaydi; chiqim va boshqa xabar — kirim emas", () => {
  const income = parseBankIncome(SAMPLE);
  assert.deepEqual(income, { amount: 10_000, paidAt: tashkentMs(2026, 12, 12, 12, 17), via: "ZOOMRAD P2P VISA2HUM" });
  assert.equal(parseBankIncome(SAMPLE.replace("10.000,00", "1.250.000,00")).amount, 1_250_000);
  assert.equal(parseBankIncome(SAMPLE.replace("➕", "➖")), null, "chiqim");
  assert.equal(parseBankIncome("Salom, pul tashladim 10 000"), null);
  assert.equal(parseBankIncome(SAMPLE.replace("UZS", "USD")), null, "faqat so'm");
  assert.equal(JSON.stringify(income).includes("123"), false);
});

test("bank xabari faqat bank botining o'zidan qabul qilinadi (soxta xabar yozgan odam — yo'q)", () => {
  const store = openStore({ file: ":memory:" });
  const bot = { bot: true, username: "HUMOcardbot" };
  assert.equal(isBankBot(bot, "@humocardbot"), true);
  assert.equal(isBankBot({ bot: false, username: "HUMOcardbot" }, "HUMOcardbot"), false);
  assert.equal(takeBankMessage({ id: 5, text: SAMPLE, sender: { bot: false, username: "aldoqchi" } }, { store, bot: "HUMOcardbot" }), null);
  assert.equal(takeBankMessage({ id: 6, text: SAMPLE, sender: { bot: true, username: "HUMOcard_fake_bot" } }, { store, bot: "HUMOcardbot" }), null);
  assert.equal(takeBankMessage({ id: 7, text: SAMPLE, sender: bot, out: true }, { store, bot: "HUMOcardbot" }), null);
  assert.equal(store.bankSeenSince(0), false);
  const logs = [];
  assert.equal(takeBankMessage({ id: 8, text: SAMPLE, sender: bot }, { store, bot: "HUMOcardbot", log: (l) => logs.push(l) }), "saved");
  assert.equal(takeBankMessage({ id: 8, text: SAMPLE, sender: bot }, { store, bot: "HUMOcardbot" }), "known");
  assert.equal(logs.length, 1);
  assert.equal(/123456|HUMOCARD|\*0000/.test(logs[0]), false, "logda qoldiq va karta yo'q");
});
