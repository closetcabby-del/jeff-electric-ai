import { neon } from '@neondatabase/serverless';
import { makeAI } from '../lib/ai.js';
import { makeApp } from '../lib/app.js';
import { makeKnowledge } from '../lib/knowledge.js';
import { makeService } from '../lib/servicem8.js';
import { makeStore } from '../lib/store.js';

let app;
export default async function handler(req,res) {
  try {
    if (!app) {
      const env=process.env;
      const sql=neon(env.DATABASE_URL);
      app=makeApp({
        store:makeStore((query,params)=>sql.query(query,params),env.ENCRYPTION_KEY),
        service:makeService(fetch,env),knowledge:makeKnowledge(fetch,env),ai:makeAI(fetch,env),env,
      });
    }
    await app(req,res);
  } catch {
    if (res.headersSent) return res.end();
    res.writeHead(503,{'content-type':'application/json','cache-control':'no-store'});
    res.end(JSON.stringify({error:'Jeff Electric AI is unavailable. Open it from a configured ServiceM8 account.'}));
  }
}
