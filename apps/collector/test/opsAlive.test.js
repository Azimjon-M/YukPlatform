import assert from "node:assert/strict";
import test from "node:test";
import { opsProcessAlive } from "../src/opsAlive.js";

const fail = (code) => () => {
  throw Object.assign(new Error(code), { code });
};
const opts = (over) => ({ self: 99, kill: () => true, cmdline: () => "node\0src/ops.js\0listen\0", ...over });

test("ishlab turgan ops.js — tirik", () => {
  assert.equal(opsProcessAlive(15, opts()), true);
  assert.equal(opsProcessAlive(15, opts({ kill: fail("EPERM") })), true);
});

test("raqam boshqa dasturga yoki o'zimizga tegib qolgan — eski lock", () => {
  assert.equal(opsProcessAlive(15, opts({ cmdline: () => "npm start\0" })), false);
  assert.equal(opsProcessAlive(99, opts()), false);
});

test("o'lik jarayon va buzuq fayl", () => {
  assert.equal(opsProcessAlive(15, opts({ kill: fail("ESRCH") })), false);
  assert.equal(opsProcessAlive(15, opts({ cmdline: fail("ENOENT") })), false);
  assert.equal(opsProcessAlive(0, opts()), false);
  assert.equal(opsProcessAlive(NaN, opts()), false);
});
