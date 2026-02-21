import axios from 'axios';
import { google } from 'googleapis';
import { getConfig } from '../src/config/env';
import { fetchCompanies, sortByOrder } from '../src/lib/sheets';

const MAX_POINTS = 100;
const MATRIX_LIMIT = 25;
const WAYPOINT_LIMIT = 23; // Google Maps directions limit for waypoints

function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

type Point = {
  idx: number;
  rowIndex: number;
  name: string;
  lat: number;
  lng: number;
  startLat?: number;
  startLng?: number;
  status?: string;
};

async function fetchPoints(): Promise<{ points: Point[]; start: { lat: number; lng: number } | null }> {
  const companies = await fetchCompanies();
  const points: Point[] = companies
    .map((c, idx) => {
      const lat = c.lat ? Number(c.lat) : NaN;
      const lng = c.lng ? Number(c.lng) : NaN;
      return {
        idx,
        rowIndex: c.rowIndex,
        name: c.name,
        lat,
        lng,
        startLat: c.startLat ? Number(c.startLat) : undefined,
        startLng: c.startLng ? Number(c.startLng) : undefined,
        status: c.status,
      };
    })
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.status !== 'SKIP');

  if (points.length === 0) {
    throw new Error('No points with coordinates found');
  }

  const startCandidate = points.find((p) => Number.isFinite(p.startLat) && Number.isFinite(p.startLng));
  const start = startCandidate ? { lat: startCandidate.startLat!, lng: startCandidate.startLng! } : null;

  return { points: points.slice(0, MAX_POINTS), start };
}

async function distanceMatrix(origins: Array<Point | { lat: number; lng: number }>, destinations: Point[], key: string): Promise<number[][]> {
  const rows: number[][] = Array.from({ length: origins.length }, () => Array(destinations.length).fill(0));

  for (let i = 0; i < origins.length; i += MATRIX_LIMIT) {
    const originBatch = origins.slice(i, i + MATRIX_LIMIT);
    for (let j = 0; j < destinations.length; j += MATRIX_LIMIT) {
      const destBatch = destinations.slice(j, j + MATRIX_LIMIT);

      const originsParam = originBatch.map((o) => `${(o as any).lat},${(o as any).lng}`).join('|');
      const destinationsParam = destBatch.map((d) => `${d.lat},${d.lng}`).join('|');

      const url = 'https://maps.googleapis.com/maps/api/distancematrix/json';
      const params = {
        key,
        origins: originsParam,
        destinations: destinationsParam,
        mode: 'driving',
        departure_time: 'now',
        traffic_model: 'best_guess',
      };

      const resp = await axios.get(url, { params });
      const dmRows = resp.data.rows as Array<{ elements: Array<{ duration_in_traffic?: { value: number }; duration?: { value: number }; status: string }> }>;

      dmRows.forEach((r, rIdx) => {
        r.elements.forEach((el, cIdx) => {
          const row = i + rIdx;
          const col = j + cIdx;
          let v = 0;
          if (el && el.status === 'OK') {
            v = el.duration_in_traffic?.value || el.duration?.value || 0;
          } else {
            const o = originBatch[rIdx];
            const d = destBatch[cIdx];
            v = haversine((o as any).lat, (o as any).lng, d.lat, d.lng) / 15; // rough fallback
          }
          rows[row][col] = v;
        });
      });
    }
  }

  return rows;
}

function buildRouteOrder(start: { lat: number; lng: number }, points: Point[], matrixFromStart: number[], matrix: number[][]): number[] {
  const n = points.length;
  const visited = Array(n).fill(false);
  const order: number[] = [];

  // nearest neighbor from start
  let current = -1;
  for (let step = 0; step < n; step += 1) {
    let best = -1;
    let bestCost = Infinity;
    for (let i = 0; i < n; i += 1) {
      if (visited[i]) continue;
      const cost = current === -1 ? matrixFromStart[i] : matrix[current][i];
      if (cost < bestCost) {
        bestCost = cost;
        best = i;
      }
    }
    if (best === -1) break;
    visited[best] = true;
    order.push(best);
    current = best;
  }

  // simple 2-opt improvement
  const improved = order.slice();
  let improvedFlag = true;
  while (improvedFlag) {
    improvedFlag = false;
    for (let i = 0; i < improved.length - 2; i++) {
      for (let k = i + 2; k < improved.length; k++) {
        const a = improved[i];
        const b = improved[i + 1];
        const c = improved[k];
        const d = improved[k + 1];
        const distAB = i === 0 ? matrixFromStart[b] : matrix[a][b];
        const distCD = k + 1 === improved.length ? 0 : matrix[c][d];
        const distAC = i === 0 ? matrixFromStart[c] : matrix[a][c];
        const distBD = k + 1 === improved.length ? 0 : matrix[b][d];
        if (distAC + distBD < distAB + distCD) {
          const segment = improved.slice(i + 1, k + 1).reverse();
          improved.splice(i + 1, segment.length, ...segment);
          improvedFlag = true;
        }
      }
    }
  }

  return improved;
}

function buildDirectionsLinks(start: { lat: number; lng: number }, ordered: Point[]): string {
  if (ordered.length === 0) return '';
  const chunks: Point[][] = [];
  let idx = 0;
  while (idx < ordered.length) {
    chunks.push(ordered.slice(idx, idx + WAYPOINT_LIMIT + 1)); // destination + waypoints
    idx += WAYPOINT_LIMIT + 1;
  }

  const links = chunks.map((chunk, chunkIdx) => {
    const origin = chunkIdx === 0 ? `${start.lat},${start.lng}` : `${chunk[0].lat},${chunk[0].lng}`;
    const dest = `${chunk[chunk.length - 1].lat},${chunk[chunk.length - 1].lng}`;
    const waypoints = chunkIdx === 0 ? chunk.slice(0, -1) : chunk.slice(1, -1);
    const wp = waypoints.map((p) => `${p.lat},${p.lng}`).join('|');
    const params = new URLSearchParams({
      api: '1',
      origin,
      destination: dest,
    });
    if (wp) params.append('waypoints', wp);
    params.append('travelmode', 'driving');
    return `https://www.google.com/maps/dir/?${params.toString()}`;
  });

  return links.join(' | ');
}

async function main(): Promise<void> {
  const config = getConfig();
  const key = process.env.GOOGLE_MAPS_API_KEY || '';

  if (!key) {
    throw new Error('GOOGLE_MAPS_API_KEY is not set');
  }

  const { points, start } = await fetchPoints();
  if (!start) {
    throw new Error('No start coordinates found (columns F/G). Send start location first.');
  }

  const originsForMatrix = points;
  const matrix = await distanceMatrix(originsForMatrix, points, key);
  const startRow = await distanceMatrix([{ lat: start.lat, lng: start.lng }], points, key);
  const orderIdx = buildRouteOrder(start, points, startRow[0], matrix);
  const orderedPoints = orderIdx.map((i) => points[i]);

  const routeLink = buildDirectionsLinks(start, orderedPoints);

  const updates = orderedPoints.map((p, idx) => ({
    range: `Sheet1!H${p.rowIndex}:I${p.rowIndex}`,
    values: [[idx + 1, routeLink]],
  }));

  const authJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  const auth = authJson && authJson.trim().startsWith('{')
    ? new google.auth.GoogleAuth({
        credentials: JSON.parse(authJson),
        scopes: ['https://www.googleapis.com/auth/spreadsheets'],
      })
    : new google.auth.GoogleAuth({
        keyFile: process.env.GOOGLE_APPLICATION_CREDENTIALS,
        scopes: ['https://www.googleapis.com/auth/spreadsheets'],
      });

  const sheetsClient = google.sheets({ version: 'v4', auth });

  await sheetsClient.spreadsheets.values.batchUpdate({
    spreadsheetId: config.spreadsheetId,
    requestBody: {
      valueInputOption: 'USER_ENTERED',
      data: updates,
    },
  });

  await sortByOrder();

  console.log(`Route computed. Points: ${orderedPoints.length}. Link written to I, order to H.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
