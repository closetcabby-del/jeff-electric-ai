import { readFile } from 'node:fs/promises';
import { neon } from '@neondatabase/serverless';
const sql=neon(process.env.DATABASE_URL);
const migration=await readFile(new URL('../lib/schema.sql',import.meta.url),'utf8');
await sql.transaction(migration.split(';').map(x=>x.trim()).filter(Boolean).map(query=>sql.query(query,[])));
console.log('Jeff Electric AI schema applied.');
