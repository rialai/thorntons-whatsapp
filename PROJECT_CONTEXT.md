# ERPNext helpers.ie – Project Context

## What’s running
- Local ERPNext via Docker Compose in this folder.
- Production ERPNext on GCP VM `erpnext-vm` (zone `europe-west1-b`).
- Domain: https://helpers.ie (Caddy reverse proxy, TLS by Let’s Encrypt).

## GCP
- Project ID: `helpers-ie-prod-260210`
- VM: `erpnext-vm`
- External IP (static): `35.241.133.80`
- Firewall: 80/443 open (8080 closed)

## GitHub
- Repo: https://github.com/rialai/helpers-website
- App name: `helpers_website`
- Purpose: version control for website code + fixtures
- Deploy key on server: `/opt/erpnext/.ssh/helpers_website`

## Local folder
- Path: `~/erpnext-docker`
- Custom app path: `~/erpnext-docker/apps/helpers_website`

## Production folder (VM)
- Path: `/opt/erpnext`
- Custom app path: `/opt/erpnext/apps/helpers_website`

## Commands
### Local publish (content -> Git)
- `./publish_helpers_website.sh`

### Deploy to production (Git -> VM)
- `./deploy_helpers_website.sh`

## Update flow (step-by-step)
1) Make changes locally in ERPNext (pages, themes, settings).
2) Run `./publish_helpers_website.sh` to export fixtures and push to GitHub.
3) Run `./deploy_helpers_website.sh` to pull on VM, run migrations, rebuild assets.

## Access / endpoints
- Website: https://helpers.ie
- VM SSH: `gcloud compute ssh erpnext-vm --zone=europe-west1-b`
- Static IP: `35.241.133.80`

## Server Git access
- Deploy key stored on VM: `/opt/erpnext/.ssh/helpers_website`
- Git pull uses: `GIT_SSH_COMMAND="ssh -i /opt/erpnext/.ssh/helpers_website -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/opt/erpnext/.ssh/known_hosts"`

## Autostart after reboot
- Services enabled: `docker`, `caddy`, `erpnext-compose`
- Unit file: `/etc/systemd/system/erpnext-compose.service`

## Website content versioning
Fixtures exported via:
- `bench --site frontend export-fixtures`

Fixtures configured in:
- `helpers_website/hooks.py`

## Notes
- Caddy config: `/etc/caddy/Caddyfile`
- ERPNext login: Administrator / admin
