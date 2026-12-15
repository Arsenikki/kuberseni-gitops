# actual-budget — Actual Budget (personal finance)

[Actual Budget](https://actualbudget.org/) sync server (`actual-server`). Bank
accounts are linked through **Synci via Actual's SimpleFIN bank sync**, configured
per budget ("For this budget only"). Enable Banking was dropped: it has no UK
coverage. A daily job (`actual-budget-sync`) triggers bank sync and keeps the
brokerage accounts current, so Actual shows total net worth.

**This app holds personal financial data.** It is locked down:

- **URL:** <https://actual.arsenikki.casa>. Internal only (LAN / Tailscale,
  `external-dns/is-public: "false"`), behind authentik forward-auth
  (`app-actual-budget` blueprint + outpost binding in
  `cluster/apps/authentik/resources/blueprints/`). Actual's own server password
  is the second layer.
- **NetworkPolicy** (`networkpolicy.yaml`): ingress only from the `traefik`
  namespace, the `actual-budget-sync` job pods, and the `digests` CronJob pods
  (`app: digests` in namespace `digests`) on 5006; egress only DNS and
  HTTPS (443) to public IPs (SimpleFIN / Synci). No other namespace (paseo-*,
  jeeves-*, arc-runners, …) can reach it. The backup job may only talk to DNS and
  SeaweedFS S3. The sync job has no ingress and may only talk to DNS, the server
  and HTTPS on public IPs (npm registry, Trading 212 API).
- Runs as UID 1001, read-only root filesystem, all capabilities dropped, no
  service-account token. One replica with `Recreate` (SQLite is single-writer).

## Files

| File | What |
| --- | --- |
| `deployment.yaml` | Deployment + ClusterIP Service (80 → 5006) |
| `pvc.yaml` | 1Gi Longhorn PVC mounted at `/data` (Actual's data is a few MB) |
| `ingress.yaml` | `actual.arsenikki.casa`, authentik forward-auth |
| `networkpolicy.yaml` | server, backup and sync isolation |
| `externalsecret.yaml` | SeaweedFS S3 creds (1Password `seaweedfs-s3`) for the backup; sync job secrets (1Password `actual-budget`) |
| `backup.yaml` | nightly backup CronJob |
| `sync.yaml` | daily bank sync + Trading 212 balance CronJob |
| `sync/` | the sync job's code (`sync.mjs`, `lib.mjs`) and pinned npm deps (`package.json`, `package-lock.json`) |
| `kustomization.yaml` | lists every manifest (Argo CD prunes anything missing) and builds the `actual-budget-sync` ConfigMap from `sync/` |

`/data` holds `server-files/` (`account.sqlite`: server password, bank sync
credentials) and `user-files/` (the budget files). The SimpleFIN access token is
entered in the UI and stored in the budget, so there is no Kubernetes secret for it.

## Daily sync (`actual-budget-sync`)

Runs at **05:30 Europe/London**, before the 06:30 digest. It installs the pinned
`@actual-app/api` (`sync/package-lock.json`) into an emptyDir, logs in to the
server with the server password, downloads the one budget (it fails if the server
has 0 or more than 1), then:

1. **Bank sync:** runs Actual's bank sync for every linked account. Synci refreshes
   from the banks every 6h, but Actual only pulls when a sync runs. The log shows
   how many accounts synced and how many transactions were new or matched.
2. **Card repayments:** a card repayment arrives twice (a debit in the bank account
   and a credit in the card account). The job links each such pair as one transfer
   so it doesn't count as spending: a card credit described as a payment ("Payment,
   Thank You", "Payment Received", "Payment by Direct Debit") pairs with the bank
   debit of exactly the opposite amount within 7 days, closest date first. Ties and
   payments with no matching debit are logged and left alone. Card accounts are
   listed in `CARD_ACCOUNTS` in `sync.mjs`.
3. **Trading 212:** reads the account value (`totalValue` of
   `GET /api/v0/equity/account/summary`: cash + investments, in the account's
   primary currency) and sets the off-budget account **"Trading 212 Stocks ISA"** to it (the key belongs to the Stocks & Shares ISA; an account named "Trading 212" from before 2026-11-30 is renamed on the next run). The
   account is created if missing. Each day gets at most one balance-adjustment
   transaction (payee "Trading 212", `imported_id` `trading212-balance-<date>`); a
   re-run the same day resizes that transaction instead of adding another.

If bank sync or repayment linking fails, the later steps still run and the job exits non-zero.
Amounts are never logged unless `DEBUG=1` is set on the container; secrets never.
`-app/api` prints whole transactions and raw bank data to the console, so the
job silences all `console` output unless `DEBUG=1` (pod logs go to Loki). Only use
`DEBUG=1` for a one-off manual run.

Keep `@actual-app/api` in `sync/package.json` on the same version as the
`actual-server` image in `deployment.yaml` when Renovate bumps either.

Run it by hand (a second run the same day must not add a transaction):

```bash
kubectl create job -n actual-budget --from=cronjob/actual-budget-sync actual-budget-sync-manual
kubectl logs -n actual-budget job/actual-budget-sync-manual -f
```

Tests for the pure logic (no install needed): `node --test cluster/apps/actual-budget/sync/lib.test.mjs`.

### Secrets: 1Password item `actual-budget` (vault `homelab`)

Synced by the ExternalSecret `actual-budget-sync` with `dataFrom.extract`, so every
field becomes a key of the Secret `actual-budget-sync`, mounted at `/secrets`.

| Field | What |
| --- | --- |
| `password` | Actual server password (same as the web login) |
| `trading212-api-key` | Trading 212 Public API key, read-only |
| `trading212-api-secret` | optional: only newer Trading 212 keys come with a secret. If present, the job uses HTTP Basic (key:secret); if absent, the legacy key-only `Authorization` header |

### Rotating the Trading 212 key

1. Trading 212 app → *Settings → API (Beta)* → generate a key with only the
   **Account data** scope (no history, orders or pies scopes). Delete the old key.
2. Update `trading212-api-key` (and `trading212-api-secret`, if the new key came with
   one; delete the field if it didn't) in the 1Password item `actual-budget`.
3. ESO refreshes within 1h. To force it now:
   `kubectl annotate externalsecret -n actual-budget actual-budget-sync force-sync=$(date +%s) --overwrite`
4. Run the job by hand (above) and check the log says `Trading 212: …` without
   `FAILED`.

### Trading 212 Cash ISA: manual monthly entry

Trading 212's Public API only covers Invest and Stocks & Shares ISA accounts, not the Cash ISA.
Keep the off-budget account **"Trading 212 Cash ISA"** current by hand: once a month,
*Reconcile* it to the balance shown in the Trading 212 app.

### Nordnet: manual monthly entry

Nordnet has no supported read-only personal API for retail customers: its External
API v2 is a full-access trading API, paid, and closed to new subscribers. The job
does not scrape it. Instead, once a month:

1. In Actual, open the off-budget account **"Nordnet"** (create it once as an
   off-budget account if it doesn't exist).
2. Click *Reconcile*, enter the total account value shown in Nordnet (cash +
   holdings, in the budget currency), and let Actual create the balance-adjustment
   transaction.

## Backups

`actual-budget-backup` runs daily at 03:15 UTC. It copies every `*.sqlite` file
with SQLite's online backup API (consistent while the server runs), copies the
other files, and uploads `actual-budget-<ts>.tar.gz` to the SeaweedFS bucket
`actual-budget` under `backups/` (30-day retention). The offsite job in
`cluster/apps/backup/` copies `actual-budget/backups/` to Google Drive
(rclone crypt) at 05:00 UTC.

Run one by hand:

```bash
kubectl create job -n actual-budget --from=cronjob/actual-budget-backup actual-budget-backup-manual
kubectl logs -n actual-budget job/actual-budget-backup-manual -c backup-data
kubectl logs -n actual-budget job/actual-budget-backup-manual -c upload
```

## Restore

1. Fetch an archive: `rclone copy store:actual-budget/backups/actual-budget-<ts>.tar.gz .`
   (S3 remote as in `backup.yaml`), or from offsite:
   `rclone --config <conf> copy gdrive-crypt:actual-budget/backups/actual-budget-<ts>.tar.gz .`
2. Pause Argo CD self-heal on the `actual-budget` Application
   (`spec.syncPolicy.automated.selfHeal=false`), then stop the server so nothing
   writes to `/data`: `kubectl scale deploy/actual-budget -n actual-budget --replicas=0`.
3. Start a helper pod that mounts the `actual-budget-data` PVC as UID 1001
   (the NetworkPolicies don't select it), copy the archive in, and replace the
   contents of `/data` with the archive's `data/` directory:
   `rm -rf /data/server-files /data/user-files && tar xzf actual-budget-<ts>.tar.gz -C /tmp && cp -a /tmp/data/. /data/`.
   Delete the helper pod.
4. Scale back to 1 (`--replicas=1`) and re-enable self-heal. Log in and check the
   budget opens. If the budget files changed, clients may ask to reset their
   local copy; accept it.

## Owner checklist after the first deploy

1. Open <https://actual.arsenikki.casa>, log in through authentik, and set the
   Actual **server password** on the setup page.
2. Link the banks with SimpleFIN bank sync (Synci), "For this budget only":
   First Direct, Barclays, Revolut, Amex UK, Barclaycard Avios. **PSD2 consent
   expires every 90 days**; re-consent in Synci when it asks.
3. Create the 1Password item `actual-budget` (fields above) so the daily sync can
   run.
4. Set up payee rules, transfer tagging and schedules (rent, direct debits, card
   payoffs).
