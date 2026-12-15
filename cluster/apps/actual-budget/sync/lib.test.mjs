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

test("findCardRepayments: pairs card payments with the closest opposite bank debit", () => {
  const accounts = [
    { id: "bank", name: "Current" },
    { id: "visa", name: "Card A" },
    { id: "amex", name: "Card B" },
  ];
  const txByAccount = {
    bank: [
      { id: "b1", date: "2026-03-07", amount: -5000, imported_payee: "ANY REFERENCE" },
      { id: "b2", date: "2026-03-08", amount: -1200, imported_payee: "GROCER" },
      { id: "b30", date: "2026-04-30", amount: -10000, imported_payee: "REF 1" },
      { id: "b05", date: "2026-05-05", amount: -10000, imported_payee: "REF 2" },
      { id: "x1", date: "2026-06-25", amount: -7777, imported_payee: "REF 3" },
      { id: "x2", date: "2026-07-02", amount: -7777, imported_payee: "REF 3" },
    ],
    visa: [
      { id: "c1", date: "2026-03-08", amount: 5000, imported_payee: "Payment, Thank You" },
      { id: "c04", date: "2026-05-04", amount: 10000, imported_payee: "Payment by Direct Debit" },
      { id: "c30", date: "2026-04-30", amount: 10000, imported_payee: "Payment, Thank You" },
      { id: "r1", date: "2026-03-09", amount: 1200, imported_payee: "Refund GROCER" },
    ],
    amex: [
      { id: "a25", date: "2026-06-25", amount: 7777, imported_payee: "Payment Received - Thank You" },
      { id: "a99", date: "2026-08-25", amount: 4242, imported_payee: "Payment Received - Thank You" },
    ],
  };
  const { pairs, skipped } = findCardRepayments({ accounts, txByAccount, payeeNames: {}, cards: ["Card A", "Card B"] });
  assert.deepEqual(
    pairs.map((p) => [p.bank.id, p.card.id]).sort(),
    [["b05", "c04"], ["b1", "c1"], ["b30", "c30"], ["x1", "a25"]],
  );
  // the refund isn't a payment; the unmatched Amex payment is reported
  assert.deepEqual(skipped, [{ date: "2026-08-25", cardAccount: "Card B", candidates: 0 }]);
});

test("findCardRepayments: ties are reported, not guessed", () => {
  const { pairs, skipped } = findCardRepayments({
    accounts: [{ id: "b", name: "Current" }, { id: "s", name: "Saver" }, { id: "c", name: "Card A" }],
    txByAccount: {
      b: [{ id: "b1", date: "2026-03-07", amount: -5000 }],
      s: [{ id: "s1", date: "2026-03-07", amount: -5000 }],
      c: [{ id: "c1", date: "2026-03-07", amount: 5000, imported_payee: "Payment, Thank You" }],
    },
    payeeNames: {},
    cards: ["Card A"],
  });
  assert.deepEqual([pairs, skipped], [[], [{ date: "2026-03-07", cardAccount: "Card A", candidates: 2 }]]);
});
