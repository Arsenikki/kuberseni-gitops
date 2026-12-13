// actual-budget-sync (CronJob, see ../sync.yaml):
//   1. trigger Actual's bank sync for every linked account (Synci / SimpleFIN);
//   2. link credit-card repayments (bank debit + card credit) as transfers, so they
//      don't count as spending;
//   3. set the off-budget "Trading 212 Stocks ISA" account to the Trading 212 account value
//      with at most one balance-adjustment transaction per day (idempotent).
// Secrets come from /secrets (ExternalSecret actual-budget-sync). Never log them;
// amounts are only logged with DEBUG=1 or LOG_LEVEL=debug.
import * as api from "@actual-app/api";
import {
  balanceImportedId,
  findCardRepayments,
  localDate,
  planBalanceAdjustment,
  readSecret,
  trading212AuthHeader,
} from "./lib.mjs";

const SERVER_URL = process.env.ACTUAL_SERVER_URL ?? "http://actual-budget.actual-budget.svc.cluster.local";
const DATA_DIR = process.env.ACTUAL_DATA_DIR ?? "/data";
const SECRETS_DIR = process.env.SECRETS_DIR ?? "/secrets";
const T212_URL = process.env.TRADING212_URL ?? "https://live.trading212.com/api/v0/equity/account/summary";
// The API key belongs to the Stocks & Shares ISA (Trading 212's API doesn't cover the
// Cash ISA, which is a manual off-budget account "Trading 212 Cash ISA").
const T212_ACCOUNT = "Trading 212 Stocks ISA";
// Name the account had before 2026-11-30; renamed in place on the next run.
const T212_LEGACY_ACCOUNT = "Trading 212";
// Card account name -> payee keywords seen on the bank side of a repayment.
const CARD_REPAYMENTS = {
  "Barclaycard Avios": ["BARCLAYCARD"],
  Amex: ["AMERICAN EXPRESS", "AMEX"],
};
const DEBUG = process.env.DEBUG === "1" || process.env.LOG_LEVEL === "debug";

// @actual-app/api writes its own debug output to the console, including whole
// transactions (payees, amounts, notes) and raw bank-sync data with balances. Pod
// logs go to Loki, so silence every console method unless DEBUG is set, and write
// this job's own (amount-free) lines straight to stdout.
if (!DEBUG) {
  for (const method of ["log", "info", "debug", "warn", "error", "trace", "dir", "table"]) {
    console[method] = () => {};
  }
}
const log = (msg) => process.stdout.write(`[actual-budget-sync] ${msg}\n`);
const debug = (msg) => DEBUG && log(`debug: ${msg}`);

async function fetchTrading212Summary(auth) {
  const res = await fetch(T212_URL, {
    headers: { Authorization: auth, Accept: "application/json" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Trading 212 API returned HTTP ${res.status}`);
  const summary = await res.json();
  if (typeof summary.totalValue !== "number") throw new Error("Trading 212 response has no numeric totalValue");
  return summary;
}

async function bankSync() {
  try {
    const res = await api.runBankSync();
    log(
      `bank sync done: ${res.updatedAccounts.length} account(s) synced, ` +
        `${res.newTransactions.length} new and ${res.matchedTransactions.length} matched transaction(s)`,
    );
    return true;
  } catch (err) {
    // runBankSync throws on the first account error; keep going so the
    // brokerage update still runs, and fail the job at the end.
    log(`bank sync FAILED: ${err.message}`);
    return false;
  }
}

async function transferPayee(accountId) {
  return (await api.getPayees()).find((p) => p.transfer_acct === accountId)?.id;
}

async function linkCardRepayments() {
  const accounts = await api.getAccounts();
  const payeeNames = Object.fromEntries((await api.getPayees()).map((p) => [p.id, p.name]));
  const txByAccount = {};
  for (const a of accounts.filter((x) => !x.closed && !x.offbudget)) {
    txByAccount[a.id] = await api.getTransactions(a.id, "2000-01-01", "2100-01-01");
  }
  const { pairs, skipped } = findCardRepayments({ accounts, txByAccount, payeeNames, cards: CARD_REPAYMENTS });
  for (const { bank, card } of pairs) {
    // Setting the transfer payee on a transaction that already has transfer_id makes
    // Actual update the linked side instead of inserting a duplicate counterpart.
    await api.updateTransaction(bank.id, { payee: await transferPayee(card.account), transfer_id: card.id });
    await api.updateTransaction(card.id, { payee: await transferPayee(bank.account), transfer_id: bank.id });
  }
  for (const s of skipped) {
    log(`card repayment ${s.date} ${s.bankAccount} -> ${s.cardAccount}: ${s.candidates} candidates, not linked`);
  }
  log(`card repayments: ${pairs.length} linked, ${skipped.length} left for review`);
}

async function syncTrading212(auth) {
  const summary = await fetchTrading212Summary(auth);
  const target = api.utils.amountToInteger(summary.totalValue);
  debug(`Trading 212 totalValue ${summary.totalValue} ${summary.currency}`);

  const accounts = await api.getAccounts();
  let account = accounts.find((a) => !a.closed && a.name === T212_ACCOUNT);
  if (!account) {
    const legacy = accounts.find((a) => !a.closed && a.offbudget && a.name === T212_LEGACY_ACCOUNT);
    if (legacy) {
      await api.updateAccount(legacy.id, { name: T212_ACCOUNT });
      account = { ...legacy, name: T212_ACCOUNT };
      log(`renamed account "${T212_LEGACY_ACCOUNT}" to "${T212_ACCOUNT}"`);
    }
  }
  if (!account) {
    const id = await api.createAccount({ name: T212_ACCOUNT, offbudget: true }, 0);
    account = { id, name: T212_ACCOUNT };
    log(`created off-budget account "${T212_ACCOUNT}"`);
  }

  const today = localDate();
  const importedId = balanceImportedId(today);
  const existing = (await api.getTransactions(account.id, today, today)).find((t) => t.imported_id === importedId);
  const current = await api.getAccountBalance(account.id);
  debug(`current balance ${current}, target ${target}, existing adjustment ${existing?.amount ?? "none"}`);

  const plan = planBalanceAdjustment({ current, target, existing });
  switch (plan.action) {
    case "add":
      await api.addTransactions(account.id, [
        {
          date: today,
          amount: plan.amount,
          payee_name: "Trading 212",
          notes: "Daily balance sync",
          imported_id: importedId,
          cleared: true,
        },
      ]);
      break;
    case "update":
      await api.updateTransaction(plan.id, { amount: plan.amount });
      break;
    case "delete":
      await api.deleteTransaction(plan.id);
      break;
  }
  log(`Trading 212: ${plan.action === "none" ? "already up to date" : `${plan.action} adjustment for ${today}`}`);
}

async function main() {
  const password = await readSecret(`${SECRETS_DIR}/password`);
  const t212Key = await readSecret(`${SECRETS_DIR}/trading212-api-key`);
  const t212Secret = await readSecret(`${SECRETS_DIR}/trading212-api-secret`);
  if (!password) throw new Error("secret 'password' is missing");
  const t212Auth = trading212AuthHeader(t212Key, t212Secret);
  log(`Trading 212 auth: ${t212Secret ? "key + secret (Basic)" : "legacy API key"}`);

  await api.init({ dataDir: DATA_DIR, serverURL: SERVER_URL, password });
  let ok = true;
  try {
    // A fresh data dir only knows the server's budgets; dedupe in case a local copy shows up too.
    const budgets = [...new Map((await api.getBudgets()).map((b) => [b.groupId, b])).values()];
    if (budgets.length !== 1) {
      throw new Error(`expected exactly 1 budget on the server, found ${budgets.length}`);
    }
    await api.downloadBudget(budgets[0].groupId);
    log("budget downloaded");

    ok = (await bankSync()) && ok;

    try {
      await linkCardRepayments();
    } catch (err) {
      log(`card repayment linking FAILED: ${err.message}`);
      ok = false;
    }

    try {
      await syncTrading212(t212Auth);
    } catch (err) {
      log(`Trading 212 FAILED: ${err.message}`);
      ok = false;
    }

    await api.sync();
  } finally {
    await api.shutdown();
  }
  return ok;
}

main().then(
  (ok) => {
    log(ok ? "done" : "finished with errors");
    process.exit(ok ? 0 : 1);
  },
  (err) => {
    log(`FAILED: ${err.message}`);
    process.exit(1);
  },
);
