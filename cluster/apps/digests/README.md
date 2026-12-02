# digests

Daily personal AI digest. Source: <https://github.com/Arsenikki/digests>.

At 06:30 UK time the CronJob:
1. Reads personal Gmail (inbox only, last 24h, excluding promotions, social and forums), Google Calendar, Google Tasks and the configured news feeds.
2. Reads the work calendar through the **free/busy API only**, so it sees "Busy (work)" blocks with times and nothing else.
3. Hands each AI step to the shared **paseo-apps** daemon: one agent sorts all of the day's emails, then one each for news and the overview, plus one per reply draft. Each runs as a one-shot Gemini agent (`antigravity/gemini-3.8-flash-low` for triage, `-high` for writing). The JSON schema is embedded in the prompt (antigravity rejects `--output-schema`, removed in v0.3.3). The reply is read back with `paseo logs <agent> --filter assistant_message`, the last JSON object is parsed and validated, and the step is retried once if validation fails. Each step's auto-created Paseo workspace is archived, together with its agents, at the end of the run.
4. Adds a **🛠 Shipped** section listing PRs merged in the last 24h, from the Jeeves board activity log (`jeeves-board:8099`). Renovate bumps are collapsed into a count.
5. Commits `Daily/YYYY-MM-DD-digest.md` to the private `Arsenikki/daily-digests` repo (opened as an Obsidian vault and synced by the Obsidian Git plugin), then posts a short summary with a link to the note to Telegram (@CasaAlertingBot).

Work email is out of scope here. It's summarised on the work laptop by the `/good-morning` Claude Code skill (`digests collect --profile work`).

## Secrets: 1Password item `digests` (vault `homelab`)

| Field | What |
|---|---|
| `google_token_personal` | token JSON from `digests auth --profile personal` (OAuth app must be "In production", or the refresh token expires after 7 days) |
| `github_app_id`, `github_app_installation_id`, `github_app_private_key` | GitHub App with Contents read/write, installed on `Arsenikki/daily-digests` only. The job mints a 1-hour token per run. |

The Paseo password comes from `paseo-apps-password` (same as resepti), Telegram from the existing `CasaBot (Telegram)` item, `ACTUAL_PASSWORD` from the `actual-budget` item (`password` field only via `spec.data`, so Trading 212 keys on the same item are never exposed to `digests`), and `PARCEL_API_KEY` from the `Parcel` item (`api_key` field only via `spec.data`). Gemini quota is your AI Pro plan's, shared with everything else on paseo-apps.

## Operations

- Run now: `kubectl create job --from=cronjob/digests manual-$(date +%s) -n digests`
- Upgrade: merge a `feat:`/`fix:`/`perf:` change in the digests repo. Its CI cuts `vX.Y.Z` (semantic-release) and pushes `ghcr.io/arsenikki/digests:X.Y.Z`; Renovate then opens a PR bumping `cronjob.yaml` (label `own-app/digests`, no automerge). Merging that PR is the deploy. Don't edit the tag by hand.

## Rollout checklist

These values are personal, so the owner fills them in `configmap.yaml`. After each change, trigger a test run with `kubectl create job --from=cronjob/digests manual-$(date +%s) -n digests`.

- [ ] **`about_me`**: a line or two about you, used for reply tone and news relevance. Check: the next digest's drafts and news picks reflect it.
- [ ] **`vip_senders`**: a list of addresses or `@domains`, e.g. `["mum@example.com", "@mybank.com"]`. Check: mail from a VIP is flagged or prioritised in the note.
- [ ] **`busy_only_calendars`**: first share the work calendar with the personal Google account as "See only free/busy", then add its address. Check: the note shows "Busy (work)" blocks with times and no titles.
- [ ] **Turn on Gmail drafts and Google Tasks (`actions.enabled: true`)**: only after the Google Tasks and thread-dedupe improvements ship in `Arsenikki/digests` (merge the Renovate `own-app/digests` PR for that release first), and after about a week of proposed replies and tasks in the notes look right. Check: drafts appear in Gmail Drafts, tasks appear in the "AI suggested" list, and `.digests/state.json` in `daily-digests` stops duplicates.
- [ ] **Turn on the Actual Budget Money section (`actual.enabled: true`)**: `actual.server_url` and `ACTUAL_PASSWORD` are wired up, with `actual.enabled: false` until the `Arsenikki/digests` release that reads `actual:` is deployed.
- [ ] **Turn on the Parcel tracking section (`parcel.enabled: true`)**: `parcel.api_base` and `PARCEL_API_KEY` are wired up, with `parcel.enabled: false` until the `Arsenikki/digests` release that reads `parcel:` is deployed.
