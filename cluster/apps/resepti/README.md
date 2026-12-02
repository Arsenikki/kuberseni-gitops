# resepti

Self-hosted read-only recipe cookbook — Go API + embedded Preact PWA, with
external recipe sync (`/api/sync/*`) and a hands-free cooking assistant powered
by the shared `paseo-apps` daemon + read-only `resepti-mcp` server. Served at
**https://resepti.arsenikki.casa** behind Authentik forward-auth.

AI recipe import has been retired; recipes are managed externally and synced
into resepti via `/api/sync/*` protected by `SYNC_TOKEN`.

## Components

| Workload            | Kind        | What it does                                               |
|---------------------|-------------|------------------------------------------------------------|
| `resepti-postgres`  | StatefulSet | Postgres 16 (Longhorn PVC)                                 |
| `resepti-api`       | Deployment  | Read-only API + embedded PWA + `/api/sync/*`; drives `paseo-apps` for the cooking assistant |
| `resepti-mcp`       | Deployment  | resepti MCP server the cooking assistant calls (read-only cookbook access) |

Images: `ghcr.io/arsenikki/resepti` (API+MCP).

## One-time setup

1. **1Password** — shared items plus a dedicated `resepti` item for sync:
   Postgres ← **`coachi`**/postgres_password, Claude ← **`Jeeves Agent`**/claude_code_oauth_token,
   Paseo daemon auth ← **`paseo-apps-password`**/password,
   GHCR pull ← **`github-packages-ro`**, S3 ← **`seaweedfs-s3`**,
   Sync bearer token ← **`resepti`**/sync_token (protects `/api/sync/*`; fails closed with `503` if unset).
   ⚠️ Postgres is shared with coachi's DB password by request — if that item is
   rotated, update resepti's secret + DB together.

2. **SeaweedFS bucket** — the app auto-creates `resepti-media` on first start if
   the S3 creds allow it; otherwise create it once.

3. **Authentik** — the ingress references `authentik-forward-auth@kubernetescrd`.
   Configured via `cluster/apps/authentik/resources/blueprints/app-resepti.yaml`
   and bound in `embedded-outpost.yaml`.

## Deploy

Commit `cluster/apps/resepti/*` and `cluster/argocd/apps/resepti.yaml`; the
ArgoCD root-app discovers the new Application and syncs it. Then:

```
kubectl -n resepti get pods
kubectl -n argocd get application resepti
```

## Releasing a new version

Don't bump the tags by hand. A `feat:`/`fix:`/`perf:` merge in the resepti repo
cuts `vX.Y.Z` (semantic-release) and pushes `ghcr.io/arsenikki/resepti:X.Y.Z`.
Renovate then opens one PR moving `api.yaml` and `mcp.yaml` together (label
`own-app/resepti`, no automerge; rule in `.github/renovate.json5`). Merging it is
the deploy. Renovate only proposes a tag it can already see in ghcr, so the old
"merge before the image exists → ImagePullBackOff" race is gone.
