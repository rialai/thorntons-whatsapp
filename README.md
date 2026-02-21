# Thorntons WhatsApp Bot

WhatsApp Cloud API bot (Node.js + TypeScript) that collects locations for companies, stores them in Google Sheets, and computes an optimized route.

## Features
- Auto-start point: defaults to **Thorntons Recycling (Unit S3B Henry Road, Parkwest Business Park, Dublin 12, D12 AC2X)** if no start set.
- Interactive buttons: "Skip it" / "Don't know" flow for each company.
- Auto-optimization: triggers route optimization when all active companies have coordinates; writes order/link to sheet columns H/I.
- Supports WhatsApp location pins and text coords `lat,lng`.
- Google Sheets storage via service account.

## Quick start (local)
1) Install deps: `npm install`
2) Copy env: `cp .env.example .env` and fill tokens/keys.
3) Dev: `npm run dev`
4) Prod build: `npm run build && npm start`

## Deploy to Cloud Run
Build amd64 image and push:
```
docker buildx build --platform linux/amd64 \
  -t europe-west1-docker.pkg.dev/debraker-bot/whatsapp-bot/whatsapp-bot:latest . \
  --push
```
Deploy:
```
gcloud run deploy whatsapp-bot \
  --image europe-west1-docker.pkg.dev/debraker-bot/whatsapp-bot/whatsapp-bot:latest \
  --region europe-west1 --platform managed --allow-unauthenticated \
  --cpu 1 --memory 1Gi --max-instances 5 --port 8080 \
  --set-env-vars=APP_PORT=8080,WHATSAPP_API_VERSION=v19.0 \
  --set-secrets=WHATSAPP_TOKEN=whatsapp-token:latest,VERIFY_TOKEN=whatsapp-verify:latest,WHATSAPP_PHONE_ID=whatsapp-phone-id:latest,GOOGLE_SHEETS_SPREADSHEET_ID=sheets-id:latest,GOOGLE_SHEETS_SHEET_NAME=sheets-name:latest,GOOGLE_SERVICE_ACCOUNT_JSON=whatsapp-sa-json:latest,GOOGLE_MAPS_API_KEY=maps-key:latest
```

## Env vars
See `.env.example` for all keys: WhatsApp tokens/IDs, Google Sheets ID/name, service account JSON (or `GOOGLE_APPLICATION_CREDENTIALS`), Google Maps API key.

## Scripts
- `npm run dev` — ts-node-dev hot reload
- `npm run build` / `npm start` — compile & run
- `npm run lint`, `npm run format`, `npm run typecheck`, `npm test`

## Structure
- `src/` — Express webhook, WhatsApp helpers, Sheets helpers
- `scripts/` — `optimize_route.ts` (route order + link), `backfill_links.ts` (optional)
- `Dockerfile` — production image
- `.github/workflows/ci.yml` — lint/typecheck/tests on push/PR

## Notes
Additional operational notes in [NOTES.md](NOTES.md).
