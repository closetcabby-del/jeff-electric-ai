import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';
import { makeKnowledge } from '../lib/knowledge.js';

// A generated, text-only handbook with distinctive text on either side of the page limit.
function handbook() {
  const pages = 31;
  const kids = Array.from({ length: pages }, (_, i) => (4 + i * 2) + ' 0 R');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' + pages + ' /Kids [' + kids.join(' ') + '] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  for (let i = 1; i <= pages; i++) {
    const label = i === 30 ? 'fictional doorway clearance' : i === 31 ? 'excluded appendix' : 'Training';
    const content = 'BT /F1 12 Tf 10 50 Td (' + label + ') Tj ET\n';
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 80] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + (objects.length + 2) + ' 0 R >>');
    objects.push('<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream');
  }
  let file = '%PDF-1.4\n';
  const offsets = [];
  for (const [index, object] of objects.entries()) {
    offsets.push(file.length);
    file += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
  }
  const start = file.length;
  const count = objects.length + 1;
  file += 'xref\n0 ' + count + '\n0000000000 65535 f \n';
  file += offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.from(file + 'trailer\n<< /Size ' + count + ' /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF');
}

test('company PDF search reads the first thirty pages, preserving the existing document limit', async () => {
  const fixture = handbook();
  const documentId = 'fictional_handbook';
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const knowledge = makeKnowledge(async url => {
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'fixture', expires_in: 300 });
    if (url.includes('?fields=')) return Response.json({ mimeType: 'application/pdf' });
    return new Response(fixture);
  }, {
    GOOGLE_SERVICE_ACCOUNT_EMAIL: 'fixture@example.invalid',
    GOOGLE_SERVICE_ACCOUNT_KEY: privateKey.export({ format: 'pem', type: 'pkcs8' }),
    DRIVE_SOURCES_JSON: JSON.stringify([{ id: documentId, label: 'Handbook' }]),
  });
  const result = await knowledge.read('doorway clearance', { knowledge: true });
  const excerpts = result.sources['Google Drive / Handbook']?.excerpts.join('\n') ?? '';
  assert.match(excerpts, /fictional doorway clearance/);
  assert.doesNotMatch(excerpts, /excluded appendix/);
  assert.deepEqual(result.missing, []);
});
