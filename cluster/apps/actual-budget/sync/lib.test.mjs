// Run: node --test cluster/apps/actual-budget/sync/lib.test.mjs  (no npm install needed)
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { balanceImportedId, localDate, planBalanceAdjustment, readSecret, trading212AuthHeader } from "./lib.mjs";

test("readSecret: trims, treats missing and empty as absent", async () => {
  const dir = await mkdtemp(join(tmpdir(), "abs-"));
  await writeFile(join(dir, "a"), "  value\n");
  await writeFile(join(dir, "empty"), " \n");
  assert.equal(await readSecret(join(dir, "a")), "value");
  assert.equal(await readSecret(join(dir, "empty")), undefined);
  assert.equal(await readSecret(join(dir, "missing")), undefined);
});

test("trading212AuthHeader: legacy key vs key + secret", () => {
  assert.equal(trading212AuthHeader("KEY"), "KEY");
  assert.equal(trading212AuthHeader("KEY", "SECRET"), "Basic " + Buffer.from("KEY:SECRET").toString("base64"));
  assert.throws(() => trading212AuthHeader(undefined, "SECRET"));
});

test("localDate uses Europe/London", () => {
  // 23:30 UTC on 30 June is 00:30 BST on 1 July.
  assert.equal(localDate(new Date("2026-06-30T23:30:00Z")), "2026-07-01");
  assert.equal(localDate(new Date("2026-12-31T23:30:00Z")), "2026-12-31");
  assert.equal(balanceImportedId("2026-11-30"), "trading212-balance-2026-11-30");
});

test("planBalanceAdjustment: first run of the day", () => {
  assert.deepEqual(planBalanceAdjustment({ current: 1000, target: 1500 }), { action: "add", amount: 500 });
  assert.deepEqual(planBalanceAdjustment({ current: 1000, target: 1000 }), { action: "none" });
});

test("planBalanceAdjustment: re-runs on the same day never add a second transaction", () => {
  const existing = { id: "t1", amount: 500 };
  // Same value as the first run: nothing to do.
  assert.deepEqual(planBalanceAdjustment({ current: 1500, target: 1500, existing }), { action: "none" });
  // Value moved since the first run: resize today's adjustment.
  assert.deepEqual(planBalanceAdjustment({ current: 1500, target: 1700, existing }), {
    action: "update",
    id: "t1",
    amount: 700,
  });
  // Back to the pre-adjustment balance: drop it.
  assert.deepEqual(planBalanceAdjustment({ current: 1500, target: 1000, existing }), { action: "delete", id: "t1" });
});
