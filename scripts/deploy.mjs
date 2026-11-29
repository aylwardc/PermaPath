// Deploys to Arweave via Turbo (free under 100 KiB per file).
//   node scripts/deploy.mjs resolver   → single HTML page; prints its TX and writes editor/config.js
//   node scripts/deploy.mjs editor     → retired: refuses (the editor is no longer served from this repo)
// Uploads are signed with .data/deploy-key (created on first run, gitignored).
// The signer doesn't matter to users; it just keeps deploys attributable.
import fs from 'node:fs';
import path from 'node:path';
import { APP_NAME, generateKeyText, loadKey, createDataItem, upload } from '../editor/arweave.js';

// The deploy key has Turbo credits (bought 2026-10-06), so deploys upload through
// Turbo even though this machine's free allowance is used up. If the credits run
// out, uploads fall back to up.arweave.net: free, but the Worker's gateways can
// take an hour or more to see them. Balance:
//   https://payment.ardrive.io/v1/account/balance/solana?address=36WUP8PtNrr5QN86AyiGDQczGo5YyAxeQRHvzBjsx2Am

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const MAX_FREE = 100 * 1024;

function deployKey() {
  const file = path.join(root, '.data/deploy-key');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, generateKeyText() + '\n', { mode: 0o600 });
  }
  return loadKey(fs.readFileSync(file, 'utf8'));
}

async function put(key, bytes, contentType, extraTags = []) {
  if (bytes.length > MAX_FREE) throw new Error(`File is ${bytes.length} bytes; over the 100 KiB free limit`);
  const item = await createDataItem(key, [
    { name: 'Content-Type', value: contentType },
    { name: 'App-Name', value: APP_NAME },
    ...extraTags,
  ], bytes);
  await upload(item);
  return item.id;
}

// What a deploy cost in Turbo credits, from the balance before and after.
const PAYMENT = 'https://payment.ardrive.io/v1';
async function credits(address) {
  try {
    const [balance, rates] = await Promise.all([
      fetch(`${PAYMENT}/account/balance/solana?address=${address}`).then((r) => r.json()),
      fetch(`${PAYMENT}/rates`).then((r) => r.json()),
    ]);
    const usdPerWinc = rates.fiat.usd / Number(rates.winc);
    return { winc: Number(balance.winc), usd: Number(balance.winc) * usdPerWinc, usdPerWinc };
  } catch {
    return null;
  }
}
const money = (usd) => `$${usd < 0.01 ? usd.toFixed(5) : usd.toFixed(2)}`;

const what = process.argv[2];
if (what === 'editor') {
  console.error('deploy:editor is retired: the editor now lives at https://tools.christopheraylward.com/permapath/ and is deployed from there, not from this repo.');
  process.exit(1);
}
if (what !== 'resolver') {
  console.error('usage: node scripts/deploy.mjs resolver');
  process.exit(1);
}
const key = await deployKey();
const before = await credits(key.owners[0]);
async function reportCost() {
  const after = before && await credits(key.owners[0]);
  if (after) console.log(`Turbo credits: this deploy cost ${money((before.winc - after.winc) * after.usdPerWinc)}; ${money(after.usd)} left.`);
}

if (what === 'resolver') {
  const html = fs.readFileSync(path.join(root, 'resolver/index.html'));
  const id = await put(key, html, 'text/html', [{ name: 'Type', value: 'resolver' }]);
  const configFile = path.join(root, 'editor/config.js');
  fs.writeFileSync(configFile, fs.readFileSync(configFile, 'utf8').replace(/RESOLVER_TX = '[^']*'/, `RESOLVER_TX = '${id}'`));
  console.log(`resolver: https://arweave.net/${id}\neditor/config.js updated — redeploy the editor.`);
  await reportCost();
}
