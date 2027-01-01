# CLAUDE.md — kuberseni-gitops

Homelab GitOps: **Talos Linux** Kubernetes on **Proxmox**, managed by **ArgoCD**.

## Git Rules

- **Never push directly to `main`** — always open a PR, even for one-liners.
- **Never use `git reset --hard`** — use `git pull --rebase` or `git merge --ff-only` instead.

## Working alongside other sessions

Several agent sessions (and Jeeves) change this repo at the same time, and a merge
here is a deploy. Past collisions: duplicate fixes for the same problem (#774/#800,
#776/#798) and PRs built on an outdated `main`.

- **Before you start**, run `gh pr list --state open` and look for PRs touching the
  same app or paths (`cluster/apps/<ns>/…`, `infra/…`). If one exists, build on it
  or comment there instead of opening a second fix.
- **Branch from current `main`** (`git fetch origin`, then branch off `origin/main`).
  Before opening a PR, `git rebase origin/main` and re-run the checks; once the PR is
  pushed, merge `origin/main` into it instead of rebasing.
- **If your PR supersedes another**, close the old one with a link to yours.
- **Use the board activity log** (`http://jeeves-board.jeeves-board.svc.cluster.local:8099/api/v1/activity`,
  also visible in the Jeeves board UI). It shows merges, ArgoCD deploys and failures,
  Jeeves' tickets, manual changes and other agents' intents. It is advisory: nothing
  blocks on it.
  - **Before you start**, read the last day for this repo:
    ```bash
    curl -s "http://jeeves-board.jeeves-board.svc.cluster.local:8099/api/v1/activity?repo=Arsenikki/kuberseni-gitops&since=$(date -u -d -1day +%FT%TZ)" \
      | jq -r '.activity[] | "\(.at[:16]) \(.kind) \(.source): \(.summary)"'
    ```
  - **Before multi-step work**, post an `intent` naming the paths you'll touch. It
    lapses after 2h unless you set `expiresAt` (max 24h).
  - **After a change made outside a PR** (kubectl, a secret, 1Password, a UI
    setting), post a `change.manual` entry saying what you changed and why.
  - To post:
    ```bash
    curl -s -X POST http://jeeves-board.jeeves-board.svc.cluster.local:8099/api/v1/activity \
      -H 'Content-Type: application/json' -H 'X-Jeeves-Actor: <your session name>' \
      -d '{"kind":"intent","repo":"Arsenikki/kuberseni-gitops","summary":"…","paths":["cluster/apps/…"]}'
    ```
    Kinds: `intent`, `change.manual`, `note`, `failure`. The summary is one line, at
    most 200 characters.

## Tooling

- **IaC: OpenTofu** (`tofu`), not terraform. Providers from `registry.opentofu.org`. Secrets in `infra/tofu/secrets.tfvars` are sops-encrypted — inject via `sops exec-file secrets.tfvars 'tofu <cmd> -var-file={}'`.
- **mise** manages tool versions (pin, never `latest`); **go-task** runs workflows (`infra/Taskfile.yml`); **topf** renders and applies Talos config (`infra/talos/topf.yaml` + patch folders; `task talos:diff` / `talos:apply`).
- **ha-mcp**: controls Home Assistant via `.mcp.json` → `op run -- uvx ha-mcp`.

## Common commands

- `cd infra && task tofu:plan` / `task tofu:apply` — Proxmox VMs + OPNSense DHCP
- `task argocd:bootstrap` / `task argocd:password` / `task argocd:port-forward`
- `task up` (apply) / `task down` (destroy ALL VMs — data loss)
- **kubectl context**: set in `kubeconfig` at repo root. Put flags **after** the subcommand (`kubectl get pods -n foo --context ...`).

## Infra

- **Proxmox** cluster with control-plane and worker VMs. worker-01 has Intel iGPU passthrough (Plex). CP-01 has SONOFF Zigbee USB passthrough.
- **Network**: OPNSense (WAN + DHCP). DNS via Cloudflare external-dns. Apps behind Cilium LoadBalancer.
- **Storage**: ZFS pool `main` (2-disk mirror) imported on the `nas` Proxmox host, which serves the media share over NFS on 192.168.1.2 (`/etc/exports`, sanoid snapshots). TrueNAS VM 202 is stopped and kept only as a rollback.
- **SSH to Proxmox nodes**: requires `IdentityAgent=none` — the 1Password SSH agent intercepts otherwise and signing fails.
- **Proxmox host access is paseo-generic only.** Only the paseo-generic agent has the SSH key (`/var/run/secrets/ssh`, 1Password `paseo-ssh`, root on every node) and the Proxmox API token (`/var/run/secrets/proxmox`). Jeeves, paseo-jeeves and paseo-apps have neither, on purpose: they act on untrusted content. If a change needs anything on the hosts (`task tofu:apply`, `ssh`, `apt` upgrades, reboots, `qm`/`pvesh`, editing `/etc/pve`), don't try to do it. Commit the code and list the host steps in the PR body under **"Manual steps (owner or paseo-generic)"**, as exact commands with the node they run on. The owner or paseo-generic runs them after review.

## Repo layout

- `cluster/` — ArgoCD apps: `bootstrap/`, `argocd/`, `core/` (cilium, cert-manager, traefik, longhorn, eso, authentik), `apps/` (user apps by namespace).
- `infra/tofu/` — OpenTofu (Proxmox VMs, OPNSense). `infra/talos/` — topf config (`topf.yaml`, patch folders, SOPS `secrets.yaml`).
- `infra/nixos/` — NixOS router `gw` (VM 101 on `router`; replaced OPNSense on 2026-11-23). See its README.

## Gotchas

- ArgoCD selfHeals — **don't fix drift manually; commit it**. To pause: set `spec.syncPolicy.automated.selfHeal=false` on the Application.
- `op` returns empty in `$(...)` subshells (TTY detection) — fetch secrets by item ID to a temp file instead.
- **No Cilium L7 proxy on this cluster** — never put an L7 `rules: dns:` block in a `CiliumNetworkPolicy`. It makes the WHOLE policy `Valid=False` and **silently unenforced** (egress isolation gone). Use L4-only DNS (port 53 → kube-dns) + IP `toCIDR`. (Bit `media/qbittorrent` + `monitoring/alloy-jeeves` — unenforced for months before it was caught.)
- **A new app behind `authentik-forward-auth`** needs more than the ingress middleware: also add an `app-<name>` blueprint **and** its provider binding in `embedded-outpost.yaml` under `cluster/apps/authentik/resources/`, or the host 404s with Authentik "Not Found". Use the existing `app-*.yaml` as templates.
- **Don't hand-bump our own apps' image tags** (`ghcr.io/arsenikki/{digests,resepti,coachi,coachi-paseo,paseo-homelab}`). Their repos release with semantic-release (`feat:`/`fix:`/`perf:` on main → `vX.Y.Z` tag → image `X.Y.Z`), and Renovate opens one PR per app per release (label `own-app/<app>`, rule in `.github/renovate.json5`). Merging that PR is the deploy; it never auto-merges. If a release has no PR after the next hourly Renovate run, check the Renovate Dashboard issue instead of editing the tag.

## Handing work to Jeeves (autonomous maintenance)

[Jeeves](https://github.com/Arsenikki/jeeves) is the in-cluster bot that turns a
**ticket** into a PR: it plans the ticket, codes it in an isolated worktree, runs
the quality gate, and opens a PR. Use it to hand off maintenance instead of doing
it by hand.

**Hand-off is via the Jeeves board**: a kanban ticket system that is part of Jeeves
(source: `internal/board` in [Arsenikki/jeeves](https://github.com/Arsenikki/jeeves), API reference
`docs/board/API.md`; formerly the separate `Arsenikki/flock` repo, now archived). File
**one card per deliverable**; Jeeves picks cards up from the board.

- **UI:** <https://jeeves.arsenikki.casa> (authentik login). **In-cluster API:**
  `http://jeeves-board.jeeves-board.svc.cluster.local:8099/api/v1` (k8s name `jeeves-board`,
  formerly `flock`; the old `flock.flock.svc` URL still resolves for now).
- **File a card:** `POST /api/v1/cards` with JSON `{"project":"Arsenikki/kuberseni-gitops",
  "title":"…","body":"…","column":"backlog","owner":"jeeves"}`.
- **Jeeves only works cards in a `managed` project, in the `ready` column, owned by
  its instance** (`jeeves` = prod, `jeeves-dev` = dev). The `Arsenikki/kuberseni-gitops`
  project is **managed** (since 2026-11-02) with `autoMerge: medium` (since 2026-11-07):
  Jeeves merges a PR itself only when it is rated low or medium risk, every check is
  green and the review advisor approves; anything high-risk or flagged extra-risky
  waits for you to review and merge on GitHub.

> **Do NOT file GitHub issues for Jeeves.** The old GitHub-issue + `jeeves`-label
> trigger is retired.

**Write the ticket for an agent, not a human.** A vague ticket stalls on a
clarifying question. Give it:
- the desired **end state and acceptance criteria**, not just the symptom;
- the **files/paths** to change (e.g. `cluster/apps/<ns>/…`, `infra/terraform/…`, `infra/talos/…`);
- the repo rules that apply — sops-encrypted secrets, pin versions (never `latest`),
  and **don't hand-fix ArgoCD drift, commit it** (see Gotchas). Keep each ticket to one PR's worth.

**Merges are gated, not blind:** Jeeves opens the PR, but anything touching
`cluster/**` (ArgoCD self-heals on merge) or any higher-risk / behavioral change is
left for **you to review and merge on GitHub**. Low-risk, non-behavioral changes
outside `cluster/**` may auto-merge once the gate is green (`prek` hooks + required
checks `yaml` + `Render ArgoCD diff` + `yamllint ./cluster/`).
