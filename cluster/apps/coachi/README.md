# coachi

Personal fitness coaching / workout & health tracking app. Log workouts, track
progress (e1RM, calisthenics hold PRs, pace/volume trends), and get interactive AI
coaching with **Paseo as the single surface to Claude + MCP** (the coaching
scheduler is off with `SCHEDULE_ENABLED: "false"`).

Source: <https://github.com/Arsenikki/coachi> (Go API + embedded React PWA).

## Components (namespace `coachi`)

| Workload           | Kind        | Role |
|--------------------|-------------|------|
| `coachi-postgres`  | StatefulSet | Postgres 16 (workouts, health, coaching, conversations). Longhorn PVC. |
| `coachi-mcp`       | Deployment  | coachi MCP server — agents read workouts/progress + `save_feedback`/`save_health_snapshot`. |
| `coachi-paseo`     | StatefulSet | Self-hosted Paseo daemon running the Claude coaching agents (image `coachi-paseo`, workspace baked in). Longhorn PVC for `/data/paseo`. |
| `coachi-api`       | Deployment  | API + PWA. Drives the daemon over TCP `coachi-paseo:6767`; coaching scheduler disabled (`SCHEDULE_ENABLED: "false"`). Fronted by the Authentik-protected ingress. |

```
PWA ──▶ coachi-api ──drives──▶ coachi-paseo (Claude agents)
              │                     ├─ freddy MCP  (Apple Health, read-only)
              └─ Postgres           └─ coachi MCP (coachi-mcp: workouts read + writes)
```

The API and daemon are mutually reachable in-cluster: the API dials
`coachi-paseo:6767`; the agents on the daemon call `http://coachi-mcp:9090`
(from `COACHI_MCP_URL`) and Apple Health via the in-app OAuth proxy (`FREDDY_PROXY_URL` -> `coachi-mcp/freddy`, which injects the token stored by the Connect flow).

## Secrets — 1Password item `coachi` (vault `homelab`)

`externalsecret.yaml` pulls these fields into the `coachi-secrets` k8s secret via
the `onepassword` ClusterSecretStore. **Create the item before first sync:**

| Field | Purpose |
|-------|---------|
| `postgres_password`       | DB password (db + api + mcp). |
| `claude_code_oauth_token` | Claude credential for the agents — **same one jeeves uses**; copy it. |
| `freddy_token`            | Permanent Freddy token (the `/mcp/<token>` tail from freddy.coach). Empty ⇒ no Apple Health. |
| `telegram_bot_token`      | BotFather token for Telegram delivery (unused while the scheduler is off with `SCHEDULE_ENABLED: "false"`). **Rotate the previously-leaked token.** Empty ⇒ no Telegram. |
| `telegram_chat_id`        | Target chat/group id. |

## Images (GHCR, built by coachi CI)

- `ghcr.io/arsenikki/coachi:<tag>`       — API + MCP (one binary, `serve`/`mcp` commands).
- `ghcr.io/arsenikki/coachi-paseo:<tag>` — Paseo daemon + baked coaching-workspace.

Tags are pinned inline in `mcp.yaml` / `api.yaml` / `paseo.yaml` (never `latest`).
Don't bump them by hand: a `feat:`/`fix:`/`perf:` merge in the coachi repo cuts
`vX.Y.Z` (semantic-release) and pushes the images as `X.Y.Z`, then Renovate opens
one PR here moving every coachi image to it (label `own-app/coachi`, no 3-day
wait, no automerge; rule in `.github/renovate.json5`). Merging that PR is the deploy.

The packages are **private**; the cluster pulls them via the `ghcr-credentials`
image-pull secret (`ghcr-secret.yaml` — a dockerconfigjson ESO renders from the
1Password `coachi` item fields `ghcr_username` + `ghcr_pat`, a `read:packages`
PAT), referenced by `imagePullSecrets` on the mcp/paseo/api workloads (same
pattern as captain-core). No need to make the GHCR packages public.

## Security — internet exposure

`ingress.yaml` is **internal by default** (`external-dns/is-public: "false"`)
and protected by Authentik forward-auth
(`traefik.ingress.kubernetes.io/router.middlewares: authentik-forward-auth@kubernetescrd`,
configured via `cluster/apps/authentik/resources/blueprints/app-coachi.yaml` and
bound in `embedded-outpost.yaml`). In-cluster Service callers (such as
`/api/health/*` ingest) connect directly to `coachi-api` and do not traverse
the ingress.

## Deploy

1. Create the `coachi` 1Password item (above).
2. Ensure CI has published the two images at the tags pinned here.
3. Merge this directory + `cluster/argocd/apps/coachi.yaml` to `main` (PR only).
   ArgoCD syncs; `CreateNamespace=true`.
4. Verify: `kubectl -n coachi get pods` all Ready; open `https://coachi.arsenikki.casa`
   (from LAN/Tailscale), sign in via Authentik, and log a set.

> ArgoCD self-heals — don't hand-fix drift, commit it (see repo CLAUDE.md).
