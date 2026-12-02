# coachi

Personal workout & health tracking data plane. Logs workouts, derives
progress (e1RM, calisthenics hold PRs, pace/volume trends), accepts Apple
Health ingest (`/api/health/*`), and exposes template/session sync endpoints
(`/api/sync/*`) for external jobs.

The in-cluster AI coaching plane (`coachi-paseo`, `coachi-mcp`, Freddy proxy,
and Telegram scheduler) has been retired; coachi now runs purely as a data
plane + PWA.

Source: <https://github.com/Arsenikki/coachi> (Go API + embedded React PWA).

## Components (namespace `coachi`)

| Workload           | Kind        | Role |
|--------------------|-------------|------|
| `coachi-postgres`  | StatefulSet | Postgres 16 (workouts, templates, health snapshots). Longhorn PVC. |
| `coachi-api`       | Deployment  | API + embedded PWA. Serves `/api/health/*`, `/api/sync/*`, and the UI behind Authentik forward-auth. |
| `coachi-db-backup` | CronJob     | Nightly `pg_dump` to SeaweedFS S3 (`coachi-media/backups/`, 30-day retention). |

## Secrets — 1Password item `coachi` (vault `homelab`)

`externalsecret.yaml` pulls these fields into the `coachi-secrets` k8s secret via
the `onepassword` ClusterSecretStore. **Create the item before first sync:**

| Field | Purpose |
|-------|---------|
| `postgres_password`   | DB password (`coachi-postgres`, `coachi-api`, `coachi-db-backup`). |
| `health_ingest_token` | Static bearer token activating `/api/health/*` (Apple Health ingest). |
| `sync_token`          | Static bearer token activating `/api/sync/*` (template/session sync). |

S3 credentials (`S3_ACCESS_KEY`, `S3_SECRET_KEY`) come from the shared
`seaweedfs-s3` 1Password item.

## Image (GHCR, built by coachi CI)

- `ghcr.io/arsenikki/coachi:<tag>` — single binary (`serve`/`migrate`) with the embedded PWA.

The tag is pinned inline in `api.yaml` (never `latest`). Don't bump it by hand:
a `feat:`/`fix:`/`perf:` merge in the coachi repo cuts `vX.Y.Z`
(semantic-release) and pushes the image as `X.Y.Z`, then Renovate opens a PR
here moving `api.yaml` to it (label `own-app/coachi`, no 3-day wait, no
automerge; rule in `.github/renovate.json5`). Merging that PR is the deploy.

The package is **private**; the cluster pulls it via the `ghcr-credentials`
image-pull secret (`ghcr-secret.yaml` — a dockerconfigjson ESO renders from the
shared 1Password `github-packages-ro` item), referenced by `imagePullSecrets` on
`coachi-api`.

## Security — internet exposure

`ingress.yaml` is **internal by default** (`external-dns/is-public: "false"`)
and protected by Authentik forward-auth
(`traefik.ingress.kubernetes.io/router.middlewares: authentik-forward-auth@kubernetescrd`,
configured via `cluster/apps/authentik/resources/blueprints/app-coachi.yaml` and
bound in `embedded-outpost.yaml`). In-cluster Service callers (such as
`/api/health/*` ingest and `/api/sync/*` sync jobs) connect directly to
`coachi-api` and do not traverse the ingress; both endpoint groups enforce
static bearer tokens and fail closed (`503`) if unset.

## Deploy

1. Ensure the `coachi` 1Password item has the fields above.
2. Ensure CI has published `ghcr.io/arsenikki/coachi` at the tag pinned in `api.yaml`.
3. Merge this directory + `cluster/argocd/apps/coachi.yaml` to `main` (PR only).
   ArgoCD syncs; `CreateNamespace=true`.
4. Verify: `kubectl -n coachi get pods` all Ready; open `https://coachi.arsenikki.casa`
   (from LAN/Tailscale), sign in via Authentik, and log a set.

> ArgoCD self-heals — don't hand-fix drift, commit it (see repo CLAUDE.md).
