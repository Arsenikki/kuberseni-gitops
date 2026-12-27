# reels-app

Google Photos selection to Instagram Reel ([source](https://github.com/Arsenikki/reel-app)):
pick photos or an album with the Google Photos Picker, Gemini cuts a 9:16 reel, edit it in
a photo grid, download it or save it back to Google Photos. https://reels.arsenikki.casa

## Before the first sync

1. **Google Cloud OAuth client** (testing mode, see the app README): enable the Photos
   Picker API and the Photos Library API, add the test users, create a *Web application*
   client with redirect URI `https://reels.arsenikki.casa/auth/callback`.
2. **Gemini API key** from AI Studio, with billing enabled (the free tier may use the
   photos sent to it to improve Google's products).
3. **1Password** item `reels-app` in the `homelab` vault with fields `google_client_id`,
   `google_client_secret`, `gemini_api_key`, `session_secret` (`openssl rand -hex 32`) and
   `allowed_emails` (comma-separated Google accounts; kept out of this public repo).

## Notes

- One replica, `Recreate`: the job queue is in-process and the volume is RWO. A restart
  resumes interrupted imports, cuts and renders.
- Data (picked originals, renders, SQLite) is on the 60Gi Longhorn volume; a trip is a few
  GB. Deleting a reel in the app deletes its files; unused cached clips go after 30 days.
- Refresh tokens of OAuth apps in testing mode expire after 7 days: sign in again weekly.
- Renovate tracks `ghcr.io/arsenikki/reel-app` (label `own-app/reels-app`, manual merge = deploy).
