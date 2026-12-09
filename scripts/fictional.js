import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { makeApp } from '../lib/app.js';
import { AppError } from '../lib/security.js';
import { makeStore } from '../lib/store.js';
import { matchingPrices } from '../lib/knowledge.js';
import { priceRows, fictionalReply } from '../test/fixtures.js';

export const names=['AdminOne','AdminTwo','AdminThree','AdminFour'];
export const account='10000000-0000-4000-8000-000000000000';
export const leaders=Object.fromEntries(names.map((name,i)=>[name,'20000000-0000-4000-8000-00000000000'+(i+1)]));
export const newStaff='20000000-0000-4000-8000-000000000005';
export const blockedStaff='20000000-0000-4000-8000-000000000006';
const activeStaff=new Set([...Object.values(leaders),newStaff,blockedStaff]);
export const jobs=['30000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000002'];
export const launchSecret='fictional-launch-secret-not-used-in-production-2026';

export async function fictionalRuntime({demo=true,planEstimate}={}) {
  const db=new PGlite();
  await db.exec(await readFile(new URL('../lib/schema.sql',import.meta.url),'utf8'));
  const store=makeStore(async (query,params)=>(await db.query(query,params)).rows,'17'.repeat(32));
  await store.saveSettings(account,{model:'gpt-4.1-mini',budget:demo?1_000_000:0,readonly:true,disabled:false,retention:30});
  const env={SM8_ACCOUNT_UUID:account,LEADERSHIP_JSON:JSON.stringify(leaders),LAUNCH_SECRET:launchSecret};
  const diary=[];
  const billing=[];
  if (demo) await db.query('UPDATE settings SET quote_writes=true WHERE account=$1',[account]);
  const adapter={
    async requireActiveStaff(s) {
      if (!activeStaff.has(s.staff)) throw new AppError(403,'This ServiceM8 staff membership is no longer active.');
    },
    async job(s) {
      await this.requireActiveStaff(s);
      if (s.staff===blockedStaff) throw new AppError(403,'ServiceM8 data is unavailable or access was denied.');
      return s.job===jobs[0]
        ? {number:'1042',title:'Replace exterior light fixtures',status:'Work Order',job_name:'Exterior fixture replacement'}
        : {number:'1043',title:'Inspect workshop lighting',status:'Quote',job_name:'Workshop lighting inspection'};
    },
    view:job=>job,
    async quoteBill() { return billing.slice().sort((a,b)=>a.uuid.localeCompare(b.uuid)); },
    async addQuoteLine(s,{uuid,name,quantity,amount}) { billing.push({uuid,name,quantity,amount}); },
    async produceQuote() { return true; },
    async context(s,job,wants) {
      return {
        sources:{'ServiceM8 job':job,...(wants.history?{'ServiceM8 notes':['Customer requested a weekday visit.']}:{}),
          ...(wants.readiness?{'ServiceM8 checklist':['Confirm fixture finish','Confirm access window']}:{}),
          ...(wants.photos?{'ServiceM8 attachments':['Fictional exterior fixture photo']}:{}),
        },missing:wants.photos?['Live image analysis requires a configured ServiceM8 and OpenAI connection']:[],images:[],
      };
    },
    async diary(s,content) {
      diary.push({job:s.job,staff:s.staff,content});
      return '60000000-0000-4000-8000-000000000001';
    },
  };
  const knowledge={
    status:{configured:true,priceBook:true,documents:['Fictional readiness SOP','Fictional communications template']},
    async read(question,wants) {
      const prices=wants.pricing?matchingPrices(priceRows,question,{candidates:wants.estimate}):[];
      const sources=wants.knowledge?{'Fictional readiness SOP':'Confirm access, stock and schedule before assigning the job.'}:{};
      if (prices.length) sources['Google Drive master price book']={reference:'Fictional master price book',entries:prices};
      return {sources,prices,missing:[]};
    },
  };
  const ai={
    configured:true,planEstimate,
    async stream({question,context,wants,emit}) {
      if (/simulate provider failure/i.test(question)) throw new Error('fictional provider error');
      const content=fictionalReply(question,context,wants);
      if (!wants.pricing) for (const part of content.match(/[\s\S]{1,35}/g)) {
        await new Promise(resolve=>setTimeout(resolve,12));
        emit('delta',{text:part});
      }
      return {content,usage:{input_tokens:400,output_tokens:100}};
    },
  };
  return {app:makeApp({store,service:adapter,knowledge,ai,env,demo}),store,db,diary};
}
