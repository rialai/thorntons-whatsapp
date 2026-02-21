import { google, sheets_v4 } from 'googleapis';
import { getConfig } from '../config/env';

export type CompanyRow = {
  rowIndex: number; // 1-based row number in the sheet
  name: string;
  lat?: string;
  lng?: string;
  assignedTo?: string;
  startLat?: string;
  startLng?: string;
  status?: string; // e.g., SKIP
};

function isActiveStatus(status?: string): boolean {
  return status !== 'SKIP' && status !== 'DONT_KNOW';
}

function decodeServiceAccount(): string {
  const config = getConfig();
  if (config.serviceAccountJson) {
    // Support base64-encoded or raw JSON
    const trimmed = config.serviceAccountJson.trim();
    if (trimmed.startsWith('{')) {
      return trimmed;
    }
    try {
      return Buffer.from(trimmed, 'base64').toString('utf8');
    } catch (error) {
      throw new Error('Failed to decode GOOGLE_SERVICE_ACCOUNT_JSON');
    }
  }
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    return 'file:' + process.env.GOOGLE_APPLICATION_CREDENTIALS;
  }
  throw new Error('Google service account credentials are not configured');
}

function getSheetsClient(): sheets_v4.Sheets {
  const credentials = decodeServiceAccount();
  const auth = credentials.startsWith('file:')
    ? new google.auth.GoogleAuth({
        keyFile: credentials.replace('file:', ''),
        scopes: ['https://www.googleapis.com/auth/spreadsheets'],
      })
    : new google.auth.GoogleAuth({
        credentials: JSON.parse(credentials),
        scopes: ['https://www.googleapis.com/auth/spreadsheets'],
      });

  return google.sheets({ version: 'v4', auth });
}

async function getSheetId(sheetName: string): Promise<number> {
  const sheets = getSheetsClient();
  const { spreadsheetId } = getConfig();
  const meta = await sheets.spreadsheets.get({ spreadsheetId });
  const sheetsList = meta.data.sheets || [];
  const sheet = sheetsList.find((s) => s.properties?.title === sheetName)
    || sheetsList.find((s) => s.properties?.title?.trim().toLowerCase() === sheetName.trim().toLowerCase())
    || sheetsList[0];
  const sheetId = sheet?.properties?.sheetId;
  if (sheetId === undefined || sheetId === null) {
    throw new Error(`Sheet ${sheetName} not found`);
  }
  return sheetId;
}

async function sortSheetByOrderThenName(): Promise<void> {
  const { spreadsheetId, sheetName } = getConfig();
  const sheets = getSheetsClient();
  const sheetId = await getSheetId(sheetName);

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          sortRange: {
            range: {
              sheetId,
              startRowIndex: 1, // skip header
              startColumnIndex: 0,
              endColumnIndex: 8, // A:H inclusive (0-based end exclusive)
            },
            sortSpecs: [
              { dimensionIndex: 7, sortOrder: 'ASCENDING' }, // H only
            ],
          },
        },
      ],
    },
  });
}

export async function sortByOrder(): Promise<void> {
  await sortSheetByOrderThenName();
}

export async function fetchCompanies(): Promise<CompanyRow[]> {
  const { spreadsheetId, sheetName } = getConfig();
  const sheets = getSheetsClient();
  const range = `${sheetName}!A:H`;
  const res = await sheets.spreadsheets.values.get({ spreadsheetId, range });
  const rows = res.data.values || [];

  // Assume first row is header
  return rows.slice(1).map((row, idx) => ({
    rowIndex: idx + 2,
    name: row[0] || '',
    lat: row[1],
    lng: row[2],
    assignedTo: row[3],
    startLat: row[5],
    startLng: row[6],
    status: row[7],
  }));
}

export async function getProgress(): Promise<{ completed: number; total: number; percent: number }> {
  const companies = await fetchCompanies();
  const active = companies.filter((c) => isActiveStatus(c.status));
  const total = active.length;
  if (total === 0) {
    return { completed: 0, total: 0, percent: 100 };
  }
  const completed = active.filter((c) => c.lat && c.lng).length;
  const percent = Math.round((completed / total) * 100);
  return { completed, total, percent };
}

export async function getUserStart(phone: string): Promise<{ lat: number; lng: number } | null> {
  const companies = await fetchCompanies();
  const withStart = companies.find(
    (c) => c.assignedTo === phone && c.startLat && c.startLng,
  );
  if (!withStart) return null;
  const lat = Number(withStart.startLat);
  const lng = Number(withStart.startLng);
  if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
  return { lat, lng };
}

export async function assignCompanyToUser(phone: string): Promise<CompanyRow | null> {
  const companies = await fetchCompanies();
  const { spreadsheetId, sheetName } = getConfig();
  const sheets = getSheetsClient();

  const existing = companies.find((c) => c.assignedTo === phone && !c.lat && !c.lng && isActiveStatus(c.status));
  if (existing) {
    return existing;
  }

  const next = companies.find((c) => !c.lat && !c.lng && !c.assignedTo && isActiveStatus(c.status));
  if (!next) {
    return null;
  }

  const range = `${sheetName}!D${next.rowIndex}`;
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range,
    valueInputOption: 'RAW',
    requestBody: { values: [[phone]] },
  });

  return { ...next, assignedTo: phone };
}

export async function getAssignedCompany(phone: string): Promise<CompanyRow | null> {
  const companies = await fetchCompanies();
  return (
    companies.find((c) => c.assignedTo === phone && (!c.lat || !c.lng) && isActiveStatus(c.status)) || null
  );
}

export async function saveStartForUser(phone: string, lat: number, lng: number): Promise<CompanyRow | null> {
  const companies = await fetchCompanies();
  const { spreadsheetId, sheetName } = getConfig();
  const sheets = getSheetsClient();

  const assigned = companies.find((c) => c.assignedTo === phone && (!c.lat || !c.lng) && isActiveStatus(c.status));
  if (!assigned) {
    return null;
  }

  const range = `${sheetName}!F${assigned.rowIndex}:G${assigned.rowIndex}`;
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range,
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [[lat, lng]],
    },
  });

  return { ...assigned, startLat: String(lat), startLng: String(lng) };
}

export async function saveLocationForUser(
  phone: string,
  lat: number,
  lng: number,
): Promise<CompanyRow | null> {
  const companies = await fetchCompanies();
  const { spreadsheetId, sheetName } = getConfig();
  const sheets = getSheetsClient();

  const pending = companies.find((c) => c.assignedTo === phone && !c.lat && !c.lng && isActiveStatus(c.status));
  if (!pending) {
    return null;
  }

  const range = `${sheetName}!A${pending.rowIndex}:E${pending.rowIndex}`;
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range,
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [
        [
          pending.name,
          lat,
          lng,
          pending.assignedTo || phone,
          '',
        ],
      ],
    },
  });

  // Sort by optimization order (col H) if present, then by name
  try {
    await sortSheetByOrderThenName();
  } catch (err) {
    console.warn('Sorting failed', err);
  }

  return { ...pending, lat: String(lat), lng: String(lng), assignedTo: pending.assignedTo || phone };
}

export async function backfillHyperlinks(): Promise<number> {
  // Disabled to avoid generating route hyperlinks (cost control / optional feature)
  return 0;
}

export async function skipCurrentCompany(phone: string, status: 'SKIP' | 'DONT_KNOW' = 'SKIP'):
  Promise<CompanyRow | null> {
  const companies = await fetchCompanies();
  const { spreadsheetId, sheetName } = getConfig();
  const sheets = getSheetsClient();

  const target = companies.find((c) => c.assignedTo === phone && !c.lat && !c.lng && isActiveStatus(c.status));
  if (!target) {
    return null;
  }

  const range = `${sheetName}!D${target.rowIndex}:H${target.rowIndex}`;
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range,
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [['', '', '', '', status]],
    },
  });

  return { ...target, status, assignedTo: '', lat: undefined, lng: undefined };
}
