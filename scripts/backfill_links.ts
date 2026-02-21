import { backfillHyperlinks } from '../src/lib/sheets';

async function main(): Promise<void> {
  const updated = await backfillHyperlinks();
  console.log(`Updated hyperlinks for ${updated} rows.`);
}

main().catch((err) => {
  console.error('Backfill failed', err);
  process.exit(1);
});
