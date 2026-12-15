// Run: node --test cluster/apps/actual-budget/sync/lib.test.mjs  (no npm install needed)
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  balanceImportedId,
  findCardRepayments,
  localDate,
  planBalanceAdjustment,
  readSecret,
  trading212AuthHeader,
} from "./lib.mjs";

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

test("findCardRepayments: pairs a bank debit with the single matching card credit", () => {
  const accounts = [
    { id: "bank", name: "Barclays", offbudget: false },
    { id: "card", name: "Barclaycard Avios", offbudget: false },
    { id: "amex", name: "Amex", offbudget: false },
  ];
  const txByAccount = {
    bank: [
      { id: "b1", date: "2026-12-07", amount: -5000, imported_payee: "Barclaycard" },
      { id: "b2", date: "2026-12-08", amount: -1200, imported_payee: "WAITROSE" },
      { id: "b3", date: "2026-12-09", amount: -3000, imported_payee: "BARCLAYCARD", transfer_id: "x" },
      { id: "b4", date: "2026-12-10", amount: -7000, imported_payee: "AMERICAN EXPRESS" },
    ],
    card: [
      { id: "c1", date: "2026-12-08", amount: 5000 },
      { id: "c2", date: "2026-12-30", amount: 5000 },
    ],
    amex: [
      { id: "a1", date: "2026-12-11", amount: 7000 },
      { id: "a2", date: "2026-12-12", amount: 7000 },
    ],
  };
  const { pairs, skipped } = findCardRepayments({
    accounts,
    txByAccount,
    payeeNames: {},
    cards: { "Barclaycard Avios": ["BARCLAYCARD"], Amex: ["AMERICAN EXPRESS"] },
  });
  assert.deepEqual(pairs.map((p) => [p.bank.id, p.card.id]), [["b1", "c1"]]);
  assert.deepEqual(skipped, [{ date: "2026-12-10", bankAccount: "Barclays", cardAccount: "Amex", candidates: 2 }]);
});

test("findCardRepayments: missing card account is ignored", () => {
  const { pairs, skipped } = findCardRepayments({
    accounts: [{ id: "bank", name: "Barclays" }],
    txByAccount: { bank: [{ id: "b1", date: "2026-12-07", amount: -5000, imported_payee: "BARCLAYCARD" }] },
    payeeNames: {},
    cards: { "Barclaycard Avios": ["BARCLAYCARD"] },
  });
  assert.deepEqual([pairs, skipped], [[], []]);
});
