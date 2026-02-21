import { spawn } from 'child_process';
import express, { Request, Response } from 'express';
import { getConfig } from '../config/env';
import { sendButtonsMessage, sendTextMessage } from '../lib/whatsapp';
import {
  assignCompanyToUser,
  CompanyRow,
  getAssignedCompany,
  getProgress,
  getUserStart,
  saveLocationForUser,
  saveStartForUser,
  skipCurrentCompany,
} from '../lib/sheets';

let isOptimizing = false;

const THORNTONS_START = {
  lat: 53.3307,
  lng: -6.3730,
  label: 'Thorntons Recycling (Unit S3B Henry Road, Parkwest Business Park, Dublin 12, D12 AC2X)',
};

async function ensureStartForUser(phone: string, assigned: CompanyRow | null): Promise<string | null> {
  if (!assigned) return null;
  if (assigned.startLat && assigned.startLng) return null;

  const existingStart = await getUserStart(phone);
  if (existingStart) {
    await saveStartForUser(phone, existingStart.lat, existingStart.lng);
    return null;
  }

  await saveStartForUser(phone, THORNTONS_START.lat, THORNTONS_START.lng);
  return `Start set to ${THORNTONS_START.label}.`;
}

function maybeRunOptimization(progress: { completed: number; total: number }): void {
  if (progress.completed !== progress.total) return;
  if (isOptimizing) return;
  isOptimizing = true;
  console.log('Triggering optimization (completed == total)', progress);
  const child = spawn(
    'node',
    ['--max-old-space-size=1024', 'node_modules/ts-node/dist/bin.js', 'scripts/optimize_route.ts'],
    {
      cwd: process.cwd(),
      stdio: 'inherit',
      env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=1024' },
    },
  );
  child.on('exit', (code, signal) => {
    console.log('Optimization process exited', { code, signal });
    isOptimizing = false;
  });
  child.on('error', (err) => {
    console.error('Optimize run failed', err);
    isOptimizing = false;
  });
}

function parseCoords(text?: string): { lat: number; lng: number } | null {
  if (!text) return null;
  const match = text.trim().match(/(-?\d+(?:\.\d+)?)[ ,;]+(-?\d+(?:\.\d+)?)/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
  return { lat, lng };
}

const router = express.Router();
const config = getConfig();

router.get('/webhook', (req: Request, res: Response) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && typeof token === 'string' && token === config.verifyToken) {
    return res.status(200).send(challenge);
  }

  return res.sendStatus(403);
});

router.post('/webhook', async (req: Request, res: Response) => {
  // TODO: verify X-Hub-Signature-256 using your app secret when available.
  if (req.body.object !== 'whatsapp_business_account') {
    return res.sendStatus(404);
  }

  try {
    const entry = req.body.entry?.[0];
    const change = entry?.changes?.[0];
    const message = change?.value?.messages?.[0];
    const from = message?.from;
    const text = message?.text?.body;
    const buttonId = message?.interactive?.button_reply?.id;

    if (!from) {
      return res.sendStatus(200);
    }

    if (buttonId === 'skip_company' || buttonId === 'dont_know') {
      const status = buttonId === 'dont_know' ? 'DONT_KNOW' : 'SKIP';
      const skipped = await skipCurrentCompany(from, status);
      const progress = await getProgress();
      maybeRunOptimization(progress);
      if (skipped) {
        const next = await assignCompanyToUser(from);
        if (next) {
          await sendButtonsMessage({
            to: from,
            body: `Company ${skipped.name} marked as ${status === 'DONT_KNOW' ? "don't know" : 'skipped'}.

Progress ${progress.percent}% (${progress.completed}/${progress.total}).
Next: ${next.name}.
Send location or tap "Skip it" / "Don't know" to skip again.`,
            buttons: [
              { id: 'skip_company', title: 'Skip it' },
              { id: 'dont_know', title: "Don't know" },
            ],
          });
        } else {
          await sendTextMessage({
            to: from,
            message: `Company ${skipped.name} marked as ${status === 'DONT_KNOW' ? "don't know" : 'skipped'}.

Progress ${progress.percent}% (${progress.completed}/${progress.total}).
No more tasks — thank you!`,
          });
        }
      } else {
        await sendTextMessage({
          to: from,
          message: 'No active company to skip. Send any message — I will assign the next one.',
        });
      }
      return res.sendStatus(200);
    }

    if (buttonId === 'use_thorntons_start') {
      let assigned = await getAssignedCompany(from);
      if (!assigned) {
        assigned = await assignCompanyToUser(from);
      }

      if (!assigned) {
        await sendTextMessage({
          to: from,
          message: 'All companies already have coordinates. Thank you!'
        });
        return res.sendStatus(200);
      }

      await saveStartForUser(from, THORNTONS_START.lat, THORNTONS_START.lng);
      await sendTextMessage({
        to: from,
        message: `Start set to ${THORNTONS_START.label}. Now send location for company ${assigned.name}.`,
      });
      return res.sendStatus(200);
    }

    if (message?.type === 'location' && message.location) {
      const { latitude, longitude } = message.location;

      let assigned = await getAssignedCompany(from);
      if (!assigned) {
        assigned = await assignCompanyToUser(from);
      }

      if (!assigned) {
        await sendTextMessage({ to: from, message: 'All companies already have coordinates. Thank you!' });
        return res.sendStatus(200);
      }
      const startNotice = await ensureStartForUser(from, assigned);
      const updated = await saveLocationForUser(from, latitude, longitude);

      if (updated) {
        const progress = await getProgress();
        const next = await assignCompanyToUser(from);
        maybeRunOptimization(progress);
        if (next) {
          await sendButtonsMessage({
            to: from,
            body: `${startNotice ? `${startNotice}\n\n` : ''}Saved location for: ${updated.name}.

Progress ${progress.percent}% (${progress.completed}/${progress.total}).
Next: ${next.name}.
Send location or tap "Skip it" / "Don't know" to skip.`,
            buttons: [
              { id: 'skip_company', title: 'Skip it' },
              { id: 'dont_know', title: "Don't know" },
            ],
          });
        } else {
          await sendTextMessage({
            to: from,
            message: `${startNotice ? `${startNotice}\n\n` : ''}Saved location for: ${updated.name}.

Progress ${progress.percent}% (${progress.completed}/${progress.total}).
All companies collected — thank you!`,
          });
        }
      } else {
        await sendTextMessage({
          to: from,
          message: 'No active company assigned. Send any message — I will assign the next one.',
        });
      }

      return res.sendStatus(200);
    }

    if (text) {
      const coords = parseCoords(text);

      if (coords) {
        let assigned = await getAssignedCompany(from);
        if (!assigned) {
          assigned = await assignCompanyToUser(from);
        }

        if (!assigned) {
          await sendTextMessage({ to: from, message: 'All companies already have coordinates. Thank you!' });
          return res.sendStatus(200);
        }
        const startNotice = await ensureStartForUser(from, assigned);
        const updated = await saveLocationForUser(from, coords.lat, coords.lng);
        if (updated) {
          const progress = await getProgress();
          const next = await assignCompanyToUser(from);
          maybeRunOptimization(progress);
          if (next) {
            await sendButtonsMessage({
              to: from,
              body: `${startNotice ? `${startNotice}\n\n` : ''}Saved coordinates ${coords.lat},${coords.lng} for: ${updated.name}.

Progress ${progress.percent}% (${progress.completed}/${progress.total}).
Next: ${next.name}.
Send location or tap "Skip it" / "Don't know" to skip.`,
              buttons: [
                { id: 'skip_company', title: 'Skip it' },
                { id: 'dont_know', title: "Don't know" },
              ],
            });
          } else {
            await sendTextMessage({
              to: from,
              message: `${startNotice ? `${startNotice}\n\n` : ''}Saved coordinates ${coords.lat},${coords.lng} for: ${updated.name}.

Progress ${progress.percent}% (${progress.completed}/${progress.total}).
All companies collected — thank you!`,
            });
          }
        } else {
          await sendTextMessage({
            to: from,
            message: 'No active company assigned. Send any message — I will assign the next one.',
          });
        }
        return res.sendStatus(200);
      }

      const company = await assignCompanyToUser(from);
      if (company) {
        const startNotice = await ensureStartForUser(from, company);
        await sendButtonsMessage({
          to: from,
          body: `${startNotice ? `${startNotice}\n\n` : ''}Send location pin for: ${company.name}.\n\nOr tap "Skip it" / "Don't know" if this company should be skipped.`,
          buttons: [
            { id: 'skip_company', title: 'Skip it' },
            { id: 'dont_know', title: "Don't know" },
          ],
        });
      } else {
        await sendTextMessage({
          to: from,
          message: 'All companies already have coordinates. Thank you!',
        });
      }
    }

    return res.sendStatus(200);
  } catch (error) {
    console.error('Error handling webhook', error);
    return res.sendStatus(500);
  }
});

export default router;
