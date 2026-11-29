import { createPrivateKey } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { isUuid } from '../lib/security.js';

const fileId = /^[a-zA-Z0-9_-]{12,200}$/;

function isUrl(value, protocols, check = () => true) {
  try {
    const url = new URL(value);
    return protocols.includes(url.protocol) && url.hostname !== '' && check(url);
  } catch {
    return false;
  }
}

function json(value) {
  try { return JSON.parse(value); } catch { return undefined; }
}

function rsaKey(value) {
  try { return createPrivateKey(value.replace(/\\n/g, '\n')).asymmetricKeyType === 'rsa'; }
  catch { return false; }
}

export function checkStaging(env) {
  const checks = [];
  const add = (name, pass, detail) => checks.push({name, pass: Boolean(pass), detail});
  const launch = env.LAUNCH_SECRET ?? '';
  const cron = env.CRON_SECRET ?? '';
  const admins = json(env.LEADERSHIP_JSON);
  const entries = admins && !Array.isArray(admins) && typeof admins === 'object' ? Object.entries(admins) : [];
  const ids = entries.map(([,id])=>id);
  const documents = json(env.DRIVE_SOURCES_JSON);
  const source = env.PRICE_SOURCE_FORMAT ?? '';
  const workbook = source === 'published-workbook';
  const mediaHosts = (env.SM8_MEDIA_HOSTS ?? '').split(',').map(host => host.trim()).filter(Boolean);

  add('DATABASE_URL', isUrl(env.DATABASE_URL, ['postgres:', 'postgresql:'],
    url => url.username && url.password && url.pathname.length > 1),
  'Set the runtime PostgreSQL connection string for the isolated staging database.');
  add('ENCRYPTION_KEY', /^[\da-f]{64}$/i.test(env.ENCRYPTION_KEY ?? ''),
    'Use 32 random bytes encoded as hexadecimal.');
  add('LAUNCH_SECRET and CRON_SECRET', launch.length >= 43 && cron.length >= 43 &&
    launch !== cron && ![launch, cron].includes(env.ENCRYPTION_KEY),
  'Use distinct random secrets of at least 43 characters. Match LAUNCH_SECRET in ServiceM8 and Vercel.');
  add('APP_ORIGIN', isUrl(env.APP_ORIGIN, ['https:'], url => url.href === url.origin + '/'),
    'Set the HTTPS staging origin with no path, query, or credentials.');
  add('SM8_ACCOUNT_UUID', isUuid(env.SM8_ACCOUNT_UUID),
    'Supply the approved staging ServiceM8 account UUID.');
  add('LEADERSHIP_JSON', entries.length>0 && entries.every(([label])=>label.trim()) &&
    ids.every(isUuid) && new Set(ids.map(id => id.toLowerCase())).size===ids.length,
  'Map approved organization administrator labels to distinct staging staff UUIDs.');
  add('OPENAI_API_KEY', /^sk-[A-Za-z\d_-]{16,}$/.test(env.OPENAI_API_KEY ?? ''),
    'Bind the approved OpenAI staging project key in the secure environment.');
  add('GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_SERVICE_ACCOUNT_KEY',
    /^[^\s@]+@[^\s@]+\.iam\.gserviceaccount\.com$/.test(env.GOOGLE_SERVICE_ACCOUNT_EMAIL ?? '') &&
    rsaKey(env.GOOGLE_SERVICE_ACCOUNT_KEY),
  'Bind the dedicated Drive service account email and RSA private key.');
  add('PRICE_SHEET_ID and price source', fileId.test(env.PRICE_SHEET_ID ?? '') &&
    (workbook ? /^[A-Z]{3}$/.test(env.PRICE_BOOK_CURRENCY ?? '') : source === '' && Boolean(env.PRICE_SHEET_RANGE?.trim())),
  'Set the approved Drive file ID. Use a Sheet range, or select published-workbook and supply its currency.');
  add('DRIVE_SOURCES_JSON', Array.isArray(documents) && documents.length >= 1 && documents.length <= 15 &&
    documents.every(item => item && fileId.test(item.id ?? '') && typeof item.label === 'string' && item.label.trim()) &&
    new Set(documents.map(item => item.id)).size === documents.length,
  'Supply one to fifteen distinct approved Drive file IDs with labels.');
  add('SM8_MEDIA_HOSTS', mediaHosts.length > 0 &&
    mediaHosts.every(host => /^[a-z\d](?:[a-z\d.-]*[a-z\d])?$/i.test(host) && host.includes('.')),
  'List the exact approved HTTPS download hostnames before testing redirected attachments.');
  add('Initial diary write gate', ['false', undefined, ''].includes(env.DIARY_WRITE_APPROVED),
    'Keep diary writes disabled for the initial staging rollout.');
  return checks;
}

export function runPreflight(env, write) {
  const checks = checkStaging(env);
  for (const {name, pass, detail} of checks) {
    write(pass ? `OK ${name}` : `SET ${name} — ${detail}`);
  }
  const missing = checks.filter(check => !check.pass).length;
  write(missing ? `${missing} configuration checks need attention.` : 'Staging configuration passed local validation.');
  write('The check makes no network requests. Access and credential validity must be verified in staging.');
  return missing ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runPreflight(process.env, console.log);
}
