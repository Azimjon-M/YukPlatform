import assert from "node:assert/strict";
import { test } from "node:test";
import { hasAdLink, stripAdLinks } from "../src/index.js";

test("e'londan @username va havolalar olib tashlanadi; raqam, vazn va narx joyida qoladi", () => {
  const ad = "📦 Toshkent → Buxoro\n20.5 t, 3.5 mln so'm\n📞 +998 90 123 45 67";
  assert.equal(stripAdLinks(ad), ad);
  assert.equal(stripAdLinks(`${ad}\n\n✅ Yuk Ekspert orqali berildi — @Yuk_bot\n👥 Guruhimiz — @Yuk_chat`), `${ad}\n\n✅ Yuk Ekspert orqali berildi`);
  assert.equal(stripAdLinks("Yozing @ali_99 yoki 901234567"), "Yozing yoki 901234567");
  for (const x of ["@ali", "@ ali", "https://a.b/c", "t.me/+abc", "T.ME/x", "www.sayt.uz", "sayt.com/yuk", "tg://user?id=1", "[bot](https://x.uz)", "wa.me/998"]) {
    assert.equal(hasAdLink(x), true, x);
    assert.equal(hasAdLink(stripAdLinks(`${ad}\n${x}`)), false, x);
  }
});
