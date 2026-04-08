const ftp = require('basic-ftp');
const fs = require('fs');
const path = require('path');

const FTP_HOST = 'ftp.targetcomponents.co.uk';
const FTP_USER = 'ITE00018';
const FTP_PASS = 't#XJJt_X51rF';

const SAVE_DIR = 'Z:\\Target FTP';

const FILES = [
  'Lenovo_Laptops.csv',
  'GraphicsCards.csv',
  'Monitors.csv',
  'PCsandPrebuilds.csv',
  'EcotankPrinters.csv',
];

const INTERVAL_MS = 12 * 60 * 1000;

function log(msg) {
  console.log(`[${new Date().toISOString()}] ${msg}`);
}

async function fetchAll() {
  if (!fs.existsSync(SAVE_DIR)) {
    log(`ERROR: ${SAVE_DIR} not found — make sure Z: is mapped to \\\\192.168.1.243\\LargeDisk`);
    return;
  }

  const client = new ftp.Client();
  try {
    await client.access({ host: FTP_HOST, user: FTP_USER, password: FTP_PASS, secure: false });
    log('Connected to Target FTP');

    for (const file of FILES) {
      const dest = path.join(SAVE_DIR, file);
      await client.downloadTo(dest, file);
      log(`Saved: ${file}`);
    }

    log('Done.');
  } catch (err) {
    log(`ERROR: ${err.message}`);
  } finally {
    client.close();
  }
}

async function run() {
  log('Starting — will fetch every 12 minutes');
  const loop = async () => {
    await fetchAll();
    setTimeout(loop, INTERVAL_MS);
  };
  await loop();
}

run();
