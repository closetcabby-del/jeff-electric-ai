import { readFile } from 'node:fs/promises';
import { readSheet } from 'read-excel-file/node';
import { publishedWorkbookRows } from '../lib/knowledge.js';
import { isUuid } from '../lib/security.js';

// Emit a single atomic import for an authenticated database administrator.
// Only the published price, identifiers and customer-facing scope columns leave this process.
const [file,account,fileId,modified,currency]=process.argv.slice(2);
if (!file || !isUuid(account) || !/^[\w-]{12,200}$/.test(fileId ?? '') ||
    !/^\d{4}-\d{2}-\d{2}T/.test(modified ?? '') || !/^[A-Z]{3}$/.test(currency ?? '')) {
  throw new Error('Expected workbook path, account UUID, Drive file ID, source modification timestamp and currency.');
}
const revision=new Date(modified).toISOString();
const rows=publishedWorkbookRows(await readSheet(await readFile(file),'Price Book'),currency);
if (!rows.length || new Set(rows.map(row=>String(row[0]).toUpperCase())).size!==rows.length) {
  throw new Error('Cannot import an empty or ambiguous published catalog.');
}
const data=Buffer.from(JSON.stringify(rows)).toString('base64');
console.log(`INSERT INTO price_book_catalog(account,drive_file_id,source_modified,checked_at,published_rows)
  VALUES ('${account.toLowerCase()}','${fileId}','${revision}',now(),convert_from(decode('${data}','base64'),'UTF8')::jsonb)
  ON CONFLICT (account) DO UPDATE SET source_modified=EXCLUDED.source_modified,
    checked_at=now(), published_rows=EXCLUDED.published_rows
  WHERE price_book_catalog.drive_file_id=EXCLUDED.drive_file_id AND
    (price_book_catalog.source_modified<EXCLUDED.source_modified OR
      (price_book_catalog.source_modified=EXCLUDED.source_modified AND price_book_catalog.published_rows=EXCLUDED.published_rows))
  RETURNING jsonb_array_length(published_rows) AS published_items, source_modified, checked_at`);
