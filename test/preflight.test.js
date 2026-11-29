import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';
import { checkStaging, runPreflight } from '../scripts/preflight.js';

function fictionalEnvironment() {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const id = index => `10000000-0000-4000-8000-00000000000${index}`;
  return {
    DATABASE_URL: 'postgresql://staging:fictional-secret@db.example.com/jeff_staging',
    ENCRYPTION_KEY: '45'.repeat(32),
    LAUNCH_SECRET: 'fictional-launch-value-'.repeat(3),
    CRON_SECRET: 'fictional-cron-value-'.repeat(3),
    APP_ORIGIN: 'https://staging.example.com',
    SM8_ACCOUNT_UUID: id(0),
    LEADERSHIP_JSON: JSON.stringify({AdminOne:id(1),AdminTwo:id(2),AdminThree:id(3),AdminFour:id(4)}),
    OPENAI_API_KEY: 'sk-fictional_0123456789',
    GOOGLE_SERVICE_ACCOUNT_EMAIL: 'stage@example-project.iam.gserviceaccount.com',
    GOOGLE_SERVICE_ACCOUNT_KEY: privateKey.export({format:'pem',type:'pkcs8'}).trim().replaceAll('\n','\\n'),
    PRICE_SOURCE_FORMAT: 'published-workbook',
    PRICE_BOOK_CURRENCY: 'USD',
    PRICE_SHEET_ID: 'fictional-workbook-id',
    DRIVE_SOURCES_JSON: JSON.stringify([{id:'fictional-training-id',label:'Training'}]),
    SM8_MEDIA_HOSTS: 'media.example.com',
    DIARY_WRITE_APPROVED: 'false',
  };
}

test('preflight accepts complete staging configuration without echoing values',()=>{
  const env = fictionalEnvironment();
  const checks = checkStaging(env);
  assert.equal(checks.every(check=>check.pass),true);
  const lines = [];
  assert.equal(runPreflight(env,line=>lines.push(line)),0);
  const output = lines.join('\n');
  assert.match(output,/passed local validation/);
  for (const [name,value] of Object.entries(env)) {
    if (name === 'DIARY_WRITE_APPROVED') continue;
    assert.equal(output.includes(value),false,name);
  }
});

test('preflight identifies missing wiring, duplicate leaders and enabled writes',()=>{
  const env = fictionalEnvironment();
  const leaderIds = JSON.parse(env.LEADERSHIP_JSON);
  const issues = checkStaging({
    ...env,
    APP_ORIGIN:'http://staging.example.com',
    LEADERSHIP_JSON:JSON.stringify({...leaderIds,AdminFour:leaderIds.AdminOne}),
    GOOGLE_SERVICE_ACCOUNT_KEY:'invalid',
    DIARY_WRITE_APPROVED:'true',
  }).filter(check=>!check.pass).map(check=>check.name);
  assert.deepEqual(issues,['APP_ORIGIN','LEADERSHIP_JSON','GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_SERVICE_ACCOUNT_KEY','Initial diary write gate']);
  const lines = [];
  assert.equal(runPreflight({},line=>lines.push(line)),1);
  assert.match(lines[0],/SET DATABASE_URL/);
});
