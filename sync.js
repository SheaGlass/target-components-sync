const ftp = require('basic-ftp');
const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');
const path = require('path');

// ── Config ────────────────────────────────────────────────────────────────────
const FTP_HOST = 'ftp.targetcomponents.co.uk';
const FTP_USER = 'ITE00018';
const FTP_PASS = 't#XJJt_X51rF';

const SUPABASE_URL = 'https://lqnfdfsdlxmiakavlksc.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxxbmZkZnNkbHhtaWFrYXZsa3NjIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc1NTA4MTA5MCwiZXhwIjoyMDcwNjU3MDkwfQ.BEe0SMdNAftiUdALVzgg4vSi9u_UscWO9oUq395y3kU';

const FEED_FILES = [
  'Lenovo_Laptops.csv',
  'GraphicsCards.csv',
  'Monitors.csv',
  'PCsandPrebuilds.csv',
  'EcotankPrinters.csv',
];

const SYNC_INTERVAL_MS = 12 * 60 * 1000; // 12 minutes
const OUTPUT_DIR = __dirname;
const LOG_FILE = path.join(OUTPUT_DIR, 'sync.log');
// ─────────────────────────────────────────────────────────────────────────────

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  fs.appendFileSync(LOG_FILE, line + '\n');
}

// ── CSV parsing ───────────────────────────────────────────────────────────────
function parseCSVLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (char === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

function parseCSV(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];

  const headers = parseCSVLine(lines[0]).map(h => h.toLowerCase().replace(/[^a-z0-9_]/g, '_').trim());

  const skuIdx = headers.findIndex(h => ['stock_code', 'stockcode', 'sku'].includes(h));
  const stockIdx = headers.findIndex(h => ['stock', 'quantity', 'qty'].includes(h));
  const nameIdx = headers.findIndex(h => ['description', 'name', 'product_name'].includes(h));

  if (skuIdx === -1 || stockIdx === -1) return [];

  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCSVLine(lines[i]);
    const sku = cols[skuIdx]?.trim();
    const stock = parseInt(cols[stockIdx]?.trim() || '0') || 0;
    const name = nameIdx >= 0 ? cols[nameIdx]?.trim() : '';
    if (sku) rows.push({ sku, stock, name });
  }
  return rows;
}
// ─────────────────────────────────────────────────────────────────────────────

// ── FTP download ──────────────────────────────────────────────────────────────
async function downloadFeeds() {
  const client = new ftp.Client();
  client.ftp.verbose = false;

  const results = {};

  try {
    await client.access({
      host: FTP_HOST,
      user: FTP_USER,
      password: FTP_PASS,
      secure: false,
    });

    log(`Connected to FTP: ${FTP_HOST}`);

    for (const filename of FEED_FILES) {
      const localPath = path.join(OUTPUT_DIR, filename);
      try {
        await client.downloadTo(localPath, filename);
        const text = fs.readFileSync(localPath, 'utf8');
        const rows = parseCSV(text);
        results[filename] = rows;
        log(`Downloaded ${filename} — ${rows.length} products`);
      } catch (err) {
        log(`WARNING: Could not download ${filename}: ${err.message}`);
      }
    }
  } finally {
    client.close();
  }

  return results;
}
// ─────────────────────────────────────────────────────────────────────────────

// ── Supabase sync ─────────────────────────────────────────────────────────────
async function syncToSupabase(allRows) {
  // Build a single map of SKU → stock from all feed files combined
  const feedMap = new Map();
  for (const rows of Object.values(allRows)) {
    for (const row of rows) {
      if (row.sku) feedMap.set(row.sku.toUpperCase(), row);
    }
  }

  log(`Total unique SKUs from feeds: ${feedMap.size}`);

  // Fetch all variants from Supabase
  const { data: variants, error } = await supabase
    .from('product_variants')
    .select('id, sku, stock, product_id');

  if (error) {
    log(`ERROR fetching variants: ${error.message}`);
    return;
  }

  log(`Fetched ${variants.length} product variants from Supabase`);

  let updated = 0;
  let unchanged = 0;
  let notFound = 0;
  const productStockMap = new Map(); // product_id → array of new stock values

  for (const variant of variants) {
    if (!variant.sku) { notFound++; continue; }

    const feedRow = feedMap.get(variant.sku.toUpperCase());
    if (!feedRow) { notFound++; continue; }

    const newStock = feedRow.stock;

    // Track per-product stock for parent status update
    if (!productStockMap.has(variant.product_id)) {
      productStockMap.set(variant.product_id, []);
    }
    productStockMap.get(variant.product_id).push(newStock);

    if (newStock === variant.stock) { unchanged++; continue; }

    const { error: updateErr } = await supabase
      .from('product_variants')
      .update({ stock: newStock })
      .eq('id', variant.id);

    if (updateErr) {
      log(`ERROR updating variant ${variant.sku}: ${updateErr.message}`);
    } else {
      updated++;
    }
  }

  log(`Variants — updated: ${updated}, unchanged: ${unchanged}, no feed match: ${notFound}`);

  // Update parent product status
  let hidden = 0;
  let restored = 0;

  for (const [productId, stocks] of productStockMap.entries()) {
    const allZero = stocks.every(s => s === 0);
    const newStatus = allZero ? 'Draft' : 'Active';

    const { data: current } = await supabase
      .from('new_products')
      .select('status')
      .eq('id', productId)
      .single();

    if (!current) continue;
    if (current.status === newStatus) continue;

    await supabase
      .from('new_products')
      .update({ status: newStatus })
      .eq('id', productId);

    if (allZero) hidden++;
    else restored++;
  }

  log(`Products — hidden (Draft): ${hidden}, restored (Active): ${restored}`);
}
// ─────────────────────────────────────────────────────────────────────────────

async function runSync() {
  log('─── Starting sync run ───');
  try {
    const allRows = await downloadFeeds();
    const totalProducts = Object.values(allRows).reduce((sum, rows) => sum + rows.length, 0);

    if (totalProducts === 0) {
      log('No products found in feeds — skipping Supabase update.');
      return;
    }

    await syncToSupabase(allRows);
    log('─── Sync complete ───');
  } catch (err) {
    log(`ERROR during sync: ${err.message}`);
  }
}

async function run() {
  log('Target Components stock sync starting...');
  log(`Feeds: ${FEED_FILES.join(', ')}`);
  log(`Interval: every ${SYNC_INTERVAL_MS / 60000} minutes`);

  async function loop() {
    await runSync();
    log(`Next sync in ${SYNC_INTERVAL_MS / 60000} minutes.`);
    setTimeout(loop, SYNC_INTERVAL_MS);
  }

  await loop();
}

run().catch(err => {
  log(`FATAL: ${err.message}`);
  process.exit(1);
});
