// Pure helpers for sync.mjs, kept separate so lib.test.mjs can test them
// without @actual-app/api or the network.
import { readFile } from "node:fs/promises";

// Secret file contents, trimmed; undefined if the file is missing or empty.
export async function readSecret(path) {
  try {
    const value = (await readFile(path, "utf8")).trim();
    return value === "" ? undefined : value;
  } catch (err) {
    if (err.code === "ENOENT") return undefined;
    throw err;
  }
}

// Trading 212 Public API auth: newer keys come with a secret and use HTTP Basic
// (key:secret); older keys go bare in the Authorization header.
export function trading212AuthHeader(key, secret) {
  if (!key) throw new Error("trading212-api-key is missing");
  if (!secret) return key;
  return "Basic " + Buffer.from(`${key}:${secret}`).toString("base64");
}

// YYYY-MM-DD for `now` in the given time zone.
export function localDate(now = new Date(), timeZone = "Europe/London") {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export const balanceImportedId = (date) => `trading212-balance-${date}`;

// Decide how to make the account balance equal `target` (integer minor units)
// with at most one adjustment transaction per day. `existing` is today's
// adjustment (if a run already happened today); `current` is the account
// balance including it. Returns one of:
//   { action: "none" }
//   { action: "add", amount }
//   { action: "update", id, amount }
//   { action: "delete", id }
export function planBalanceAdjustment({ current, target, existing }) {
  if (existing) {
    const amount = target - (current - existing.amount);
    if (amount === existing.amount) return { action: "none" };
    if (amount === 0) return { action: "delete", id: existing.id };
    return { action: "update", id: existing.id, amount };
  }
  const amount = target - current;
  return amount === 0 ? { action: "none" } : { action: "add", amount };
}

// Credit-card repayments arrive twice through bank sync: a debit in the bank
// account and a credit in the card account. Pair them so they can be linked as
// one transfer (otherwise the repayment counts as spending). A bank debit pairs
// with an unlinked card credit of the opposite amount within maxDays, only when
// exactly one candidate exists; ambiguous cases are reported, never guessed.
//   cards: { "<card account name>": ["PAYEE KEYWORD", ...] }
//   txByAccount: { [accountId]: transactions }, payeeNames: { [payeeId]: name }
export function findCardRepayments({ accounts, txByAccount, payeeNames, cards, maxDays = 7 }) {
  const pairs = [];
  const skipped = [];
  const text = (t) => `${t.imported_payee || ""} ${payeeNames[t.payee] || ""}`.toUpperCase();
  const days = (a, b) => Math.abs((new Date(a) - new Date(b)) / 864e5);
  const used = new Set();
  for (const [cardName, keywords] of Object.entries(cards)) {
    const card = accounts.find((a) => a.name === cardName && !a.closed);
    if (!card) continue;
    for (const bank of accounts.filter((a) => !a.closed && !a.offbudget && !cards[a.name])) {
      for (const b of txByAccount[bank.id] || []) {
        if (b.transfer_id || b.amount >= 0 || !keywords.some((k) => text(b).includes(k.toUpperCase()))) continue;
        const candidates = (txByAccount[card.id] || []).filter(
          (c) => !c.transfer_id && !used.has(c.id) && c.amount === -b.amount && days(c.date, b.date) <= maxDays,
        );
        if (candidates.length === 1) {
          used.add(candidates[0].id);
          pairs.push({ bank: b, card: candidates[0], bankAccount: bank.name, cardAccount: cardName });
        } else {
          skipped.push({ date: b.date, bankAccount: bank.name, cardAccount: cardName, candidates: candidates.length });
        }
      }
    }
  }
  return { pairs, skipped };
}
