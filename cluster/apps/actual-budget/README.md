# actual-budget — Actual Budget (personal finance)

[Actual Budget](https://actualbudget.org/) sync server (`actual-server`), the base
for automated bank sync through its **Enable Banking** integration.

**This app holds personal financial data.** It is locked down:

- **URL:** <https://actual.arsenikki.casa>. Internal only (LAN / Tailscale,
  `external-dns/is-public: "false"`), behind authentik forward-auth
  (`app-actual-budget` blueprint + outpost binding in
  `cluster/apps/authentik/resources/blueprints/`). Actual's own server password
  is the second layer.
- **NetworkPolicy** (`networkpolicy.yaml`): ingress only from the `traefik`
  namespace on 5006; egress only DNS and HTTPS (443) to public IPs (Enable
  Banking API). No other namespace (paseo-*, jeeves-*, arc-runners, …) can reach
  it. The backup job may only talk to DNS and SeaweedFS S3.
- Runs as UID 1001, read-only root filesystem, all capabilities dropped, no
  service-account token. One replica with `Recreate` (SQLite is single-writer).

## Files

| File | What |
| --- | --- |
| `deployment.yaml` | Deployment + ClusterIP Service (80 → 5006) |
| `pvc.yaml` | 1Gi Longhorn PVC mounted at `/data` (Actual's data is a few MB) |
| `ingress.yaml` | `actual.arsenikki.casa`, authentik forward-auth |
| `networkpolicy.yaml` | server + backup isolation |
| `externalsecret.yaml` | SeaweedFS S3 creds (1Password `seaweedfs-s3`) for the backup |
| `backup.yaml` | nightly backup CronJob |

`/data` holds `server-files/` (`account.sqlite`: server password, Enable Banking
credentials) and `user-files/` (the budget files). Enable Banking credentials are
entered in the UI and stored here, so there is no Kubernetes secret for them.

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
2. Register an **Enable Banking** application (free "restricted production" tier
   for personal use). In Actual: *Settings → Experimental → Enable Banking*, enter
   the app ID and private key.
3. Link the banks via bank sync (first check each is in Enable Banking's list):
   First Direct, Barclays, Revolut, Amex UK, Barclaycard Avios. **PSD2 consent
   expires every 90 days**; re-consent in Actual when it asks.
4. Set up payee rules, transfer tagging and schedules (rent, direct debits, card
   payoffs).
