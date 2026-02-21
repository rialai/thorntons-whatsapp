import dotenv from 'dotenv';

dotenv.config();

type Config = {
  port: number;
  verifyToken: string;
  whatsappToken: string;
  phoneNumberId: string;
  apiVersion: string;
  spreadsheetId: string;
  sheetName: string;
  serviceAccountJson?: string;
};

let cachedConfig: Config | null = null;

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required env var ${key}`);
  }
  return value;
}

export function getConfig(): Config {
  if (cachedConfig) {
    return cachedConfig;
  }

  const port = Number(process.env.APP_PORT || process.env.PORT || 3000);
  if (Number.isNaN(port)) {
    throw new Error('APP_PORT must be a number');
  }

  cachedConfig = {
    port,
    verifyToken: requireEnv('VERIFY_TOKEN'),
    whatsappToken: requireEnv('WHATSAPP_TOKEN'),
    phoneNumberId: requireEnv('WHATSAPP_PHONE_ID'),
    apiVersion: process.env.WHATSAPP_API_VERSION || 'v19.0',
    spreadsheetId: requireEnv('GOOGLE_SHEETS_SPREADSHEET_ID'),
    sheetName: process.env.GOOGLE_SHEETS_SHEET_NAME || 'Sheet1',
    serviceAccountJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON,
  };

  return cachedConfig;
}

export function resetConfig(): void {
  cachedConfig = null;
}

export function getWhatsappApiBase(): string {
  const { apiVersion } = getConfig();
  return `https://graph.facebook.com/${apiVersion}`;
}
