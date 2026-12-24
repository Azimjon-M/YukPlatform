import assert from "node:assert/strict";
import { test } from "node:test";
import { isCargoTitle } from "../src/index.js";

test("guruh nomidan: yuk guruhimi", () => {
  for (const t of ["YUK MARKAZI", "Самарканд юк маркази", "Узбек Транс Логистика", "NAMANGAN BONGO LABO", "TutGruz Перевозки", "𝐎𝐋𝐓𝐈𝐀𝐑𝐈𝐐 𝙄𝙎𝙐𝙕𝙐𝘾𝙃𝙄𝙇𝘼𝙍"]) assert.equal(isCargoTitle(t), true, t);
  for (const t of ["CHIROQCHI MOL QO‘Y BOZORI", "Kitob Shahrisabz Yakkabog‘ CHiroqchi Metan", "Работа в ресторане Уз", "YUKSAK TRAVEL RASMIY UMRA", "Samarqand Toshkent Taxi", "Dachalar bor", null]) assert.equal(isCargoTitle(t), false, String(t));
});
