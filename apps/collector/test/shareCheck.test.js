import assert from "node:assert/strict";
import test from "node:test";
import { removalReason } from "../src/shareCheck.js";

test("guruh boti nega o'chirdi: lotin, kirill va ruscha javoblar", () => {
  assert.equal(removalReason("Guruhga yozish uchun avval 5 ta odam qo\u2018shing!"), "odam qo'shishni so'rayapti");
  assert.equal(removalReason("Аввал 3 та одам қўшинг"), "odam qo'shishni so'rayapti");
  assert.equal(removalReason("Чтобы писать, добавьте 5 человек"), "odam qo'shishni so'rayapti");
  assert.equal(removalReason("Yozish uchun kanalimizga a'zo bo'ling"), "kanalga a'zo bo'lishni so'rayapti");
  assert.equal(removalReason("Подпишитесь на канал"), "kanalga a'zo bo'lishni so'rayapti");
  assert.equal(removalReason("Гуруҳга ёзиш пуллик, админга мурожаат қилинг"), "yozish pullik");
  assert.equal(removalReason("Toshkentdan Andijonga 20 tonna yuk bor"), null);
  assert.equal(removalReason(null), null);
});
