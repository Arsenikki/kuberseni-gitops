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
