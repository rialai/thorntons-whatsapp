# WhatsApp Bot – Work Snapshot (Feb 21, 2026)

## Done
- Default start auto-set to Thorntons Recycling (Unit S3B Henry Road, Parkwest Business Park, Dublin 12, D12 AC2X) when no start is present.
- Prompt text updated: two-line ask — "Send location pin for: <company>" then "Or tap \"Skip it\" / \"Don't know\" if this company should be skipped."
- Deploy: Cloud Run revision whatsapp-bot-00010-krf at https://whatsapp-bot-788440035442.europe-west1.run.app
- Image: europe-west1-docker.pkg.dev/debraker-bot/whatsapp-bot/whatsapp-bot:latest (linux/amd64).

## To Verify Later
- First message flow shows Thorntons start note and new prompt formatting.
- Optimization script writes H/I columns and sorts after 100% completion.

## How to Resume
1) Pull latest: `git pull`
2) Service URL: https://whatsapp-bot-788440035442.europe-west1.run.app
3) Deploy command (for next changes):
```
gcloud run deploy whatsapp-bot \
  --image europe-west1-docker.pkg.dev/debraker-bot/whatsapp-bot/whatsapp-bot:latest \
  --region europe-west1 --platform managed --allow-unauthenticated \
  --cpu 1 --memory 1Gi --max-instances 5 --port 8080 \
  --set-env-vars=APP_PORT=8080,WHATSAPP_API_VERSION=v19.0 \
  --set-secrets=WHATSAPP_TOKEN=whatsapp-token:latest,VERIFY_TOKEN=whatsapp-verify:latest,WHATSAPP_PHONE_ID=whatsapp-phone-id:latest,GOOGLE_SHEETS_SPREADSHEET_ID=sheets-id:latest,GOOGLE_SHEETS_SHEET_NAME=sheets-name:latest,GOOGLE_SERVICE_ACCOUNT_JSON=whatsapp-sa-json:latest,GOOGLE_MAPS_API_KEY=maps-key:latest
```

## Pending (optional)
- Add a quick smoke test checklist after deploy (send pin, skip, don't know, verify sheet H/I).
