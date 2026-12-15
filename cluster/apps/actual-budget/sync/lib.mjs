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
// one transfer (otherwise the repayment counts as spending). The card side is
// recognised by the card's own wording ("Payment, Thank You", "Payment Received",
// "Payment by Direct Debit"), so no personal bank-side references are needed:
// a card credit whose payee contains a cardKeyword pairs with an unlinked bank
// debit of exactly the opposite amount within maxDays. Pairs are assigned
// closest-date-first; ties are reported, never guessed, and so are card payments
// with no matching debit.
//   cards: ["<card account name>", ...]
//   txByAccount: { [accountId]: transactions }, payeeNames: { [payeeId]: name }
export function findCardRepayments({ accounts, txByAccount, payeeNames, cards, cardKeywords = ["PAYMENT"], maxDays = 7 }) {
  const text = (t) => `${t.imported_payee || ""} ${payeeNames[t.payee] || ""}`.toUpperCase();
  const days = (a, b) => Math.abs((new Date(a) - new Date(b)) / 864e5);
  const banks = accounts.filter((a) => !a.closed && !a.offbudget && !cards.includes(a.name));
  const candidates = [];
  const credits = new Map();
  for (const card of accounts.filter((a) => !a.closed && cards.includes(a.name))) {
    for (const c of txByAccount[card.id] || []) {
      if (c.transfer_id || c.amount <= 0 || !cardKeywords.some((k) => text(c).includes(k.toUpperCase()))) continue;
      credits.set(c.id, { date: c.date, cardAccount: card.name });
      for (const bank of banks) {
        for (const b of txByAccount[bank.id] || []) {
          if (!b.transfer_id && b.amount === -c.amount && days(b.date, c.date) <= maxDays) {
            candidates.push({ bank: b, card: c, bankAccount: bank.name, cardAccount: card.name, gap: days(b.date, c.date) });
          }
        }
      }
    }
  }
  candidates.sort((x, y) => x.gap - y.gap || x.card.date.localeCompare(y.card.date));
  const usedBank = new Set();
  const doneCard = new Set();
  const pairs = [];
  const skipped = [];
  for (const p of candidates) {
    if (usedBank.has(p.bank.id) || doneCard.has(p.card.id)) continue;
    const tied = candidates.filter((q) => q.card.id === p.card.id && q.gap === p.gap && !usedBank.has(q.bank.id)).length;
    doneCard.add(p.card.id);
    if (tied > 1) {
      skipped.push({ date: p.card.date, cardAccount: p.cardAccount, candidates: tied });
      continue;
    }
    usedBank.add(p.bank.id);
    pairs.push({ bank: p.bank, card: p.card, bankAccount: p.bankAccount, cardAccount: p.cardAccount });
  }
  for (const [id, c] of credits) {
    if (!doneCard.has(id)) skipped.push({ ...c, candidates: 0 });
  }
  return { pairs, skipped };
}
