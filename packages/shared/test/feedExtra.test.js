// «🌐 Hamma guruhlar» + tanlangan guruhlar birga (feed.extra, 2026-12-23)
import { test } from "node:test";
import assert from "node:assert/strict";
import { allWanted, feedModeTitle, feedOf, feedTakesAll, feedUsesGroups, sanitizeFeed, scopeWanted, toggleFeedPart } from "../src/index.js";

test("sanitize → feedOf: extra, scopes va guruhlar birga saqlanadi; guruhsiz — xato", () => {
  const { feed } = sanitizeFeed({ mode: "tezkor", extra: "guruh_hammasi", sources: ["-1001234567"], scopes: ["ochiq"], trucks: ["fura"] });
  assert.deepEqual(feed, { mode: "tezkor", sources: ["-1001234567"], trucks: ["fura"], scopes: ["ochiq"], extra: "guruh_hammasi" });
  assert.equal(feedOf({ feed }).extra, "guruh_hammasi");
  assert.equal(feedUsesGroups({ feed }), true);
  assert.match(feedModeTitle({ feed }), /Ochiq guruhlar \+ 📣/);
  assert.equal(sanitizeFeed({ mode: "tezkor", extra: "guruhlarim", sources: [] }).field, "groups");
  assert.deepEqual(sanitizeFeed({ mode: "tezkor", extra: "xato", sources: ["@guruh"] }).feed, { mode: "tezkor", sources: [] });
});

test("yetkazish: tanlangan yopiq guruh turi belgilanmagan bo'lsa ham keladi; 📣 — hamma xabari", () => {
  const user = (extra) => ({ chatId: 1, plan: "max", profile: { feed: { mode: "tezkor", extra, sources: ["-1001"  + "234567"], scopes: ["ochiq"] } } });
  const wanted = (u, source) => scopeWanted(u, u.profile, source, () => []);
  assert.deepEqual([wanted(user("guruhlarim"), "-1001234567"), wanted(user("guruhlarim"), "-1009999999"), wanted(user("guruhlarim"), "@ochiq")], [true, false, true]);
  const all = user("guruh_hammasi").profile;
  assert.deepEqual([allWanted(all, "-1001234567"), allWanted(all, "@ochiq"), allWanted(user("guruhlarim").profile, "-1001234567")], [true, false, false]);
  assert.equal(feedTakesAll(all), false, "qolgan guruhlardan yuk e'lonlari ham keladi");
});

test("toggleFeedPart: birga belgilanadi, oxirgisi olinmaydi", () => {
  const base = { mode: "tezkor", extra: null };
  assert.deepEqual(toggleFeedPart(base, "guruhlarim"), { mode: "tezkor", extra: "guruhlarim" });
  assert.deepEqual(toggleFeedPart({ mode: "guruh_hammasi" }, "tezkor"), { mode: "tezkor", extra: "guruh_hammasi" });
  assert.deepEqual(toggleFeedPart({ mode: "tezkor", extra: "guruhlarim" }, "tezkor"), { mode: "guruhlarim", extra: null });
  assert.equal(toggleFeedPart(base, "tezkor"), null);
  assert.equal(toggleFeedPart({ mode: "guruhlarim" }, "guruhlarim"), null);
});
