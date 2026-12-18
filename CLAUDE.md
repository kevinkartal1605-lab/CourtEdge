# CourtEdge – Hinweise für Claude

**Das ist Kevins aktive App.** Alle Änderungen gehören in dieses Repo (`kevinkartal1605-lab/courtedge`).
**Am Repo `courtvision-nba` (CourtVision) darf niemals etwas geändert werden.**

## Was CourtEdge ist
- Sport-Wett-Analyse-App (Deutsch): NBA, Fußball, Eishockey (NHL), NFL, Favoriten, Top-Tipps.
- Next.js (App Router) auf **Cloudflare Workers** (kostenlos) über OpenNext – nicht Vercel.
- Live: https://courtedge.kevinkartal1605.workers.dev
- Daten: Snapshots in Cloudflare KV (Binding `DATA`), gebaut von GitHub Actions (`*-snapshot.yml`),
  angestoßen per Cloudflare-Cron (`custom-worker.ts`).
- Echte Quoten: PropLine (`scripts/build-odds.ts`, `scripts/propline.ts`).
- Android-App: Expo-WebView-Hülle in `mobile-src/`, gebaut mit `.github/workflows/android-app.yml`.
- TikTok: Teilen-Bilder in der App (`src/components/courtvision/shareTiktok.ts`),
  `scripts/tiktok-tips.ts`, Stimmen-Tests in `.github/workflows/tiktok-voice.yml`
  (edge-tts-Stimmen gefielen nicht; bisher wird die TikTok-eigene Vorlesestimme genutzt).

## Arbeitsweise
1. Auf Branch `nfl-tief` pushen, Build-Check abwarten.
2. Dann auf `main` pushen → `cloudflare-deploy.yml` stellt live.
- Cloudflare-Free-Limits beachten: 10 ms CPU, 50 Unteranfragen pro Aufruf.

## Geheimnisse
Nur als GitHub-Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `GH_DISPATCH_TOKEN`,
`EXPO_TOKEN`, `PROPLINE_API_KEY`. Nie ins Repo schreiben, nie im Chat wiederholen.
