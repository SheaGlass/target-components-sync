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

const INTERVAL_MS = 12 * 60 * 1000;
const LOG_FILE = path.join(__dirname, 'auto-import.log');

// File → category config
const FILE_CONFIG = {
  'Lenovo_Laptops.csv':   { productType: 'laptop',  dbCategory: 'Laptops',         format: 'laptop',   excludeBrands: ['acer', 'asus'] },
  'GraphicsCards.csv':    { productType: 'gpu',      dbCategory: 'Graphics Cards',  format: 'gpu',      excludeBrands: [] },
  'Monitors.csv':         { productType: 'monitor',  dbCategory: 'Monitors',        format: 'monitor',  excludeBrands: [] },
  'PCsandPrebuilds.csv':  { productType: 'pc',       dbCategory: 'PCs & Prebuilds', format: 'pc',       excludeBrands: [] },
  'EcotankPrinters.csv':  { productType: 'printer',  dbCategory: 'Printers',        format: 'raw',      excludeBrands: [] },
};
// ─────────────────────────────────────────────────────────────────────────────

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  fs.appendFileSync(LOG_FILE, line + '\n');
}

// ── Name formatters (mirrors FeedImportManager.tsx) ──────────────────────────
function formatLaptopName(raw) {
  const parts = raw.split(',').map(p => p.trim());
  if (parts.length <= 1) return raw;
  const model = parts[0].replace(/\s+(Laptop|Notebook)\s*/i, ' ').trim();
  const specs = [];
  for (let i = 1; i < parts.length; i++) {
    let part = parts[i];
    const screenMatch = part.match(/(\d+\.?\d*)\s*Inch/i);
    if (screenMatch) { specs.push(`${screenMatch[1]}"`); continue; }
    if (/processor|intel core|amd ryzen/i.test(part)) {
      part = part.replace(/\d+\w*\s*Gen(eration)?\s*/i, '').replace(/\s*Processor\s*/i, '').replace(/Intel Core\s*/i, '').replace(/AMD\s*/i, '').trim();
      if (part) specs.push(part); continue;
    }
    const ramMatch = part.match(/(\d+GB)\s*(?:DDR\d?[- ]?\d*)?\s*RAM/i);
    if (ramMatch) { specs.push(`${ramMatch[1]} RAM`); continue; }
    const storageMatch = part.match(/(\d+(?:GB|TB)\s*SSD)/i);
    if (storageMatch) { specs.push(storageMatch[1]); continue; }
    const winMatch = part.match(/Windows\s*(\d+)\s*(Home|Pro)?/i);
    if (winMatch) { specs.push(`Win ${winMatch[1]}${winMatch[2] ? ` ${winMatch[2]}` : ''}`); continue; }
    if (/Graphics|WUXGA|IPS|Screen|Display|Intel (Iris|UHD)|AMD Radeon|1920x1200/i.test(part)) continue;
  }
  return specs.length > 0 ? `${model} - ${specs.join(' - ')}` : model;
}

function formatPCName(raw) {
  const parts = raw.split(',').map(p => p.trim());
  if (parts.length <= 1) return raw;
  const model = parts[0]
    .replace(/^PREMIUM\s+REFURBISHED\s*/i, '')
    .replace(/\b(Small Form Factor|Micro Form Factor|Mini Form Factor|Form Factor|Mini PC|Tower PC|All.in.One|AIO|SFF)\b/gi, '')
    .replace(/\s+PC\b/gi, '').replace(/\s{2,}/g, ' ').trim();
  const specs = [];
  for (let i = 1; i < parts.length; i++) {
    const part = parts[i];
    const chipMatch = part.match(/(?:Intel Core|AMD Ryzen|AMD Athlon|AMD)\s+([\w-]+)/i);
    if (chipMatch) { specs.push(chipMatch[1]); continue; }
    const ramMatch = part.match(/(\d+GB)\s*(?:DDR\d?[- ]?\d*)?\s*RAM/i);
    if (ramMatch) { specs.push(`${ramMatch[1]} RAM`); continue; }
    const storageMatch = part.match(/(\d+(?:GB|TB)\s*SSD)/i);
    if (storageMatch) { specs.push(storageMatch[1]); continue; }
    const winMatch = part.match(/Windows\s*(\d+)\s*(Home|Pro)?/i);
    if (winMatch) { specs.push(`Win ${winMatch[1]}${winMatch[2] ? ` ${winMatch[2]}` : ''}`); continue; }
  }
  return specs.length > 0 ? `${model} - ${specs.join(' - ')}` : model;
}

function formatGPUName(raw) {
  let modelStr = raw.split(',')[0].trim()
    .replace(/\bGraphics Card\b/gi, '').replace(/\bGraphics\b/gi, '').replace(/\bCard\b/gi, '')
    .replace(/\bLow Profile( Option)?\b/gi, '').replace(/\s{2,}/g, ' ').trim();
  const memMatch = modelStr.match(/(\d+GB\s+\w+\d+)/i);
  const memory = memMatch ? memMatch[1] : '';
  if (memMatch) modelStr = modelStr.replace(memMatch[0], '').replace(/\s{2,}/g, ' ').trim();
  modelStr = modelStr.replace(/[-\s]+$/, '').trim();
  return memory ? `${modelStr} - ${memory}` : modelStr;
}

function formatMonitorName(raw) {
  const parts = raw.split(',').map(p => p.trim());
  let modelStr = parts[0];
  let screenSize = '';
  const screenInModel = modelStr.match(/(\d+\.?\d*)\s*["-]?\s*Inch/i);
  if (screenInModel) { screenSize = `${screenInModel[1]}"`; modelStr = modelStr.replace(screenInModel[0], '').trim(); }
  let panelType = '';
  const panelInModel = modelStr.match(/\b(IPS|VA|TN|OLED|QLED|Nano IPS|AHVA)\b/i);
  if (panelInModel) { panelType = panelInModel[1].toUpperCase(); modelStr = modelStr.replace(panelInModel[0], '').trim(); }
  const model = modelStr.replace(/\b(Monitor|Display|Screen|Frameless|Curved|Gaming|Widescreen)\b/gi, '').replace(/\s{2,}/g, ' ').trim();
  let resolution = '', refreshHz = '';
  for (let i = 1; i < parts.length; i++) {
    const part = parts[i];
    if (!resolution) {
      if (/\bFull\s*HD\b/i.test(part)) { resolution = 'FHD'; continue; }
      if (/\b(4K|UHD)\b/i.test(part)) { resolution = '4K'; continue; }
      if (/\bQHD\b/i.test(part)) { resolution = 'QHD'; continue; }
      if (/\bFHD\b/i.test(part)) { resolution = 'FHD'; continue; }
    }
    if (!panelType) { const m = part.match(/\b(IPS|VA|TN|OLED|QLED|AHVA)\b/i); if (m) { panelType = m[1].toUpperCase(); continue; } }
    if (!refreshHz) { const m = part.match(/(\d+)\s*Hz/i); if (m && parseInt(m[1]) > 60) { refreshHz = `${m[1]}Hz`; continue; } }
  }
  const specParts = [screenSize, panelType, resolution, refreshHz].filter(Boolean);
  return specParts.length > 0 ? `${model} - ${specParts.join(' - ')}` : model;
}

function formatName(raw, format) {
  if (format === 'laptop') return formatLaptopName(raw);
  if (format === 'pc') return formatPCName(raw);
  if (format === 'gpu') return formatGPUName(raw);
  if (format === 'monitor') return formatMonitorName(raw);
  return raw; // raw = printers, no formatting
}

/**
 * Classify a PC into Gaming PCs, Branded PCs, or Custom Builds based on
 * its SKU, name, brand, and key features text.
 */
function classifyPC(sku, name, brand, features) {
  const haystack = (name + ' ' + features).toLowerCase();
  const skuUpper = (sku || '').toUpperCase();

  // Gaming: dedicated GPU present, or "gaming" keyword, or gaming-build SKU prefix
  const hasGamingGPU =
    /\brtx\s*\d/i.test(haystack) ||
    /\bgtx\s*\d/i.test(haystack) ||
    /\brx\s*[5-9]\d{3}/i.test(haystack) ||   // RX 5500, RX 6600, RX 7900 etc.
    /\bradeon\s+rx\s+[5-9]/i.test(haystack);
  const hasGamingKeyword = /gaming/i.test(haystack);
  const isGamingSKU = skuUpper.startsWith('SBBUS-GM-');

  if (hasGamingGPU || hasGamingKeyword || isGamingSKU) return 'Gaming PCs';

  // Branded: major manufacturer pre-built (SKU starts PB) or known brand name
  const isBrandedSKU = skuUpper.startsWith('PB');
  const isBrandedMfr = /\b(HP|Dell|Lenovo|ASUS|Acer|MSI|Intel NUC)\b/i.test(brand + ' ' + name);

  if (isBrandedSKU || isBrandedMfr) return 'Branded PCs';

  // Fallback: custom builds that aren't gaming or major brand
  return 'Custom Builds';
}

function generateSlug(name, brand) {
  return `${brand}-${name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
// ─────────────────────────────────────────────────────────────────────────────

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
    } else if (char === ',' && !inQuotes) { result.push(current.trim()); current = ''; }
    else current += char;
  }
  result.push(current.trim());
  return result;
}

function parseCSV(text, config) {
  const lines = text.replace(/^\uFEFF/, '').split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];

  const headers = parseCSVLine(lines[0]).map(h => h.toLowerCase().trim());

  const idx = {
    sku:       headers.findIndex(h => ['stock_code','stockcode','sku'].includes(h)),
    name:      headers.findIndex(h => ['description','name','product_name'].includes(h)),
    features:  headers.findIndex(h => ['key_features','features'].includes(h)),
    extended:  headers.findIndex(h => ['extended','extended_description','long_description'].includes(h)),
    brand:     headers.findIndex(h => ['manufacturer','brand','make'].includes(h)),
    price:     headers.findIndex(h => ['1_4','price','cost'].includes(h)),
    sellPrice: headers.findIndex(h => ['product_sell_price','sell_price','rrp'].includes(h)),
    weight:    headers.findIndex(h => h === 'weight'),
    stock:     headers.findIndex(h => ['stock','quantity','qty'].includes(h)),
    image:     (() => {
      const huge = headers.findIndex(h => h === 'image_url_(huge)');
      if (huge >= 0) return huge;
      const pic = headers.findIndex(h => h === 'picurl');
      if (pic >= 0) return pic;
      const plain = headers.findIndex(h => h === 'image_url');
      if (plain >= 0) return plain;
      return headers.findIndex(h => h === 'image');
    })(),
    mpn:       headers.findIndex(h => ['manupartcode','part_code','mpn'].includes(h)),
    category:  (() => {
      const specific = headers.findIndex(h => h === 'category_name');
      return specific >= 0 ? specific : headers.findIndex(h => h === 'category');
    })(),
  };

  const extraImageIdxs = [];
  for (let n = 1; n <= 5; n++) {
    extraImageIdxs.push(headers.findIndex(h => h === `image_url_(extra_${n})`));
  }

  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCSVLine(lines[i]);

    const rawName = idx.name >= 0 ? cols[idx.name] || '' : '';
    const brand = idx.brand >= 0 ? cols[idx.brand] || '' : '';

    if (config.excludeBrands.includes(brand.toLowerCase())) continue;

    const sku = idx.sku >= 0 ? cols[idx.sku]?.trim() : '';
    if (!sku) continue;

    // Skip anything with "Newline" in the name or description
    const features = idx.features >= 0 ? cols[idx.features] || '' : '';
    const extended = idx.extended >= 0 ? cols[idx.extended] || '' : '';
    if (/newline/i.test(rawName) || /newline/i.test(features) || /newline/i.test(extended)) continue;

    // Skip specific SKUs that are uncategorised and should never be imported
    const BLOCKED_SKUS = ['SKDIN-KF436C18B2'];
    if (BLOCKED_SKUS.includes(sku.toUpperCase())) continue;

    const sellPriceStr = idx.sellPrice >= 0 ? cols[idx.sellPrice] || '' : '';
    const wholesalePriceStr = idx.price >= 0 ? cols[idx.price] || '0' : '0';
    const price = parseFloat(sellPriceStr) || parseFloat(wholesalePriceStr) || 0;
    const stock = parseInt(idx.stock >= 0 ? cols[idx.stock] || '0' : '0') || 0;

    const name = formatName(rawName, config.format);
    const condition = rawName.toLowerCase().includes('refurbished') ? 'Refurbished' : 'New';
    const rawImageUrl = idx.image >= 0 ? cols[idx.image]?.trim() || '' : '';
    // Strip spurious numeric suffixes like _112625189 before -hg.jpg that cause 404s
    const imageUrl = rawImageUrl.replace(/_\d+(-hg\.jpg)$/i, '$1');
    const extraImages = extraImageIdxs.map(x => x >= 0 ? cols[x]?.trim() || '' : '').filter(Boolean);

    // For PCs, dynamically classify into Gaming PCs / Branded PCs / Custom Builds
    const rowCategory = config.productType === 'pc'
      ? classifyPC(sku, name, brand, features)
      : config.dbCategory;

    rows.push({
      stock_code: sku,
      name,
      description: features || rawName,
      extended_description: extended,
      manufacturer: brand,
      price,
      weight: idx.weight >= 0 ? cols[idx.weight] || '' : '',
      stock,
      image_url: imageUrl,
      extra_images: extraImages,
      manu_part_code: idx.mpn >= 0 ? cols[idx.mpn] || '' : '',
      condition,
      category: rowCategory,
    });
  }

  return rows;
}
// ─────────────────────────────────────────────────────────────────────────────

// ── HTML cleaner (mirrors edge function) ─────────────────────────────────────
function cleanDescriptionHtml(html) {
  let cleaned = html
    .replace(/<br\s*\/?>/gi, '<br>')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<\/?(?!b>|\/b>|strong|\/strong|i>|\/i>|em|\/em|br|p>|\/p>|ul|\/ul|ol|\/ol|li|\/li|h[1-6]|\/h[1-6])[^>]*>/gi, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&middot;/g, '·')
    .replace(/&reg;/g, '®').replace(/&trade;/g, '™')
    .replace(/(<br>\s*){3,}/g, '</p><p>').replace(/(<br>\s*){2}/g, '</p><p>');
  if (!cleaned.startsWith('<p>') && !cleaned.startsWith('<h')) cleaned = '<p>' + cleaned + '</p>';
  return cleaned.replace(/<p>\s*<\/p>/g, '').replace(/\s{2,}/g, ' ').trim();
}
// ─────────────────────────────────────────────────────────────────────────────

// ── Upsert logic ─────────────────────────────────────────────────────────────
async function deleteStaleProducts() {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);

  // Fetch all Draft products that have an out_of_stock_since date
  const { data: candidates } = await supabase
    .from('new_products')
    .select('id, name, specs')
    .eq('status', 'Draft');

  if (!candidates || candidates.length === 0) return;

  let deleted = 0;
  for (const product of candidates) {
    const since = product.specs?.out_of_stock_since;
    if (!since) continue;
    if (new Date(since) > cutoff) continue;

    // Delete variants first, then product
    await supabase.from('product_variants').delete().eq('product_id', product.id);
    await supabase.from('new_products').delete().eq('id', product.id);
    deleted++;
    log(`Deleted stale product (out of stock since ${since}): ${product.name}`);
  }

  if (deleted > 0) log(`Deleted ${deleted} products out of stock for 30+ days.`);
}

async function upsertRows(rows, config, filename) {
  let created = 0, updated = 0, hidden = 0, restored = 0;
  const errors = [];

  for (const row of rows) {
    try {
      const slug = generateSlug(row.name, row.manufacturer);
      const description = row.description ? cleanDescriptionHtml(row.description) : '';
      const extendedHtml = row.extended_description ? cleanDescriptionHtml(row.extended_description) : '';
      const status = row.stock === 0 ? 'Draft' : 'Active';

      const { data: existing } = await supabase
        .from('new_products')
        .select('id, status')
        .eq('slug', slug)
        .maybeSingle();

      if (existing) {
        // Track hide/restore
        const goingOutOfStock = row.stock === 0 && existing.status !== 'Draft';
        const beingRestored = row.stock > 0 && existing.status === 'Draft';
        if (goingOutOfStock) hidden++;
        else if (beingRestored) restored++;

        // Stamp out_of_stock_since when going out of stock, clear it when restoring
        const existingSpecs = existing.specs || {};
        const outOfStockSince = goingOutOfStock
          ? new Date().toISOString()
          : beingRestored
          ? null
          : existingSpecs.out_of_stock_since || null;

        const { error: updateError } = await supabase
          .from('new_products')
          .update({
            base_price: row.price,
            stock: row.stock,
            status,
            description,
            category: row.category,
            thumbnail: row.image_url || null,
            image_url: row.image_url || null,
            specs: {
              ...existingSpecs,
              manu_part_code: row.manu_part_code || null,
              weight: row.weight || null,
              extended_html: extendedHtml || null,
              out_of_stock_since: outOfStockSince,
            },
          })
          .eq('id', existing.id);

        if (updateError) { errors.push(`Update "${row.name}": ${updateError.message}`); continue; }

        await supabase
          .from('product_variants')
          .update({ price: row.price, stock: row.stock, sku: row.stock_code || null, additional_images: row.extra_images?.filter(Boolean) || [] })
          .eq('product_id', existing.id);

        updated++;
        continue;
      }

      // Insert new product
      const { data: newProduct, error: insertError } = await supabase
        .from('new_products')
        .insert({
          name: row.name,
          brand: row.manufacturer,
          slug,
          type: config.productType,
          category: row.category,
          description,
          base_price: row.price,
          thumbnail: row.image_url || null,
          image_url: row.image_url || null,
          condition: row.condition || 'New',
          status,
          stock: row.stock,
          specs: {
            manu_part_code: row.manu_part_code || null,
            weight: row.weight || null,
            extended_html: extendedHtml || null,
            out_of_stock_since: row.stock === 0 ? new Date().toISOString() : null,
          },
        })
        .select('id')
        .single();

      if (insertError) { errors.push(`Insert "${row.name}": ${insertError.message}`); continue; }

      const { error: variantError } = await supabase
        .from('product_variants')
        .insert({
          product_id: newProduct.id,
          storage: null,
          color_name: 'Default',
          color_hex: '#000000',
          color_image_url: row.image_url || null,
          price: row.price,
          stock: row.stock,
          sku: row.stock_code || null,
          additional_images: row.extra_images?.filter(Boolean) || [],
        });

      if (variantError) {
        await supabase.from('new_products').delete().eq('id', newProduct.id);
        errors.push(`Variant "${row.name}": ${variantError.message}`);
        continue;
      }

      if (row.stock === 0) hidden++;
      created++;
    } catch (err) {
      errors.push(`Error "${row.name}": ${err.message}`);
    }
  }

  log(`[${filename}] Created: ${created} | Updated: ${updated} | Hidden: ${hidden} | Restored: ${restored} | Errors: ${errors.length}`);
  if (errors.length > 0) errors.slice(0, 5).forEach(e => log(`  ERROR: ${e}`));
}
// ─────────────────────────────────────────────────────────────────────────────

async function runImport() {
  log('─── Starting FTP import ───');

  const client = new ftp.Client();
  client.ftp.verbose = false;

  try {
    await client.access({ host: FTP_HOST, user: FTP_USER, password: FTP_PASS, secure: false });
    log('Connected to Target FTP');

    for (const [filename, config] of Object.entries(FILE_CONFIG)) {
      const localPath = path.join(__dirname, filename);
      try {
        await client.downloadTo(localPath, filename);
        const text = fs.readFileSync(localPath, 'utf8');
        const rows = parseCSV(text, config);
        log(`[${filename}] Parsed ${rows.length} products`);
        if (rows.length > 0) await upsertRows(rows, config, filename);
      } catch (err) {
        log(`[${filename}] ERROR: ${err.message}`);
      }
    }
  } catch (err) {
    log(`FTP ERROR: ${err.message}`);
  } finally {
    client.close();
  }

  await deleteStaleProducts();
  log('─── Import complete ───');
}

async function run() {
  log('Target Components auto-import starting...');
  log(`Interval: every ${INTERVAL_MS / 60000} minutes`);

  const loop = async () => {
    await runImport();
    log(`Next run in ${INTERVAL_MS / 60000} minutes.`);
    setTimeout(loop, INTERVAL_MS);
  };

  await loop();
}

run().catch(err => {
  log(`FATAL: ${err.message}`);
  process.exit(1);
});
