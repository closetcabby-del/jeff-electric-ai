import assert from 'node:assert/strict';
import { before,after,test } from 'node:test';
import { startDemo } from '../scripts/demo.js';
import { account,leaders,jobs,newStaff,blockedStaff } from '../scripts/fictional.js';

let demo;
before(async()=>{demo=await startDemo();});
after(async()=>{await demo?.close();});
const request=(op,body={},token)=>fetch(demo.base+'/api/app?op='+op,{method:'POST',
  headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
const payload=(staff=leaders.AdminOne,job=jobs[0])=>({account,staff,job,oauth:'fictional-access-token'});
async function signIn(staff,job) {
  const launch=await request('launch',payload(staff,job),demo.launchSecret);
  assert.equal(launch.status,200);
  const {ticket}=await launch.json();
  const exchange=await request('exchange',{ticket});
  assert.equal(exchange.status,200);
  return (await exchange.json()).token;
}
async function chat(token,question,action,id,regenerate) {
  const response=await request('chat',{question,action,id,regenerate},token);
  assert.equal(response.status,200,await (response.ok ? Promise.resolve('') : response.clone().text()));
  return (await response.text()).split('\n\n').filter(Boolean).map(value=>JSON.parse(value.slice(6)));
}

test('private launch, one-time ticket and administrator access',async()=>{
  assert.equal((await request('bootstrap')).status,403);
  assert.equal((await request('launch',payload())).status,403);
  const unknown='10000000-0000-4000-8000-000000000001';
  const inactive=await signIn(unknown);
  assert.equal((await request('bootstrap',{},inactive)).status,403);
  assert.equal((await request('launch',{...payload(),account:unknown},demo.launchSecret)).status,403);
  for (const staff of Object.values(leaders)) {
    const token=await signIn(staff);
    const bootstrap=await (await request('bootstrap',{},token)).json();
    assert.equal(bootstrap.job.number,'1042');
    const settings=await (await request('settings',{},token)).json();
    assert.equal(settings.administrators.length,4);
    assert.equal(settings.settings.readonly,true);
  }
  const launch=await request('launch',payload(),demo.launchSecret);
  const {ticket}=await launch.json();
  const responses=await Promise.all([request('exchange',{ticket}),request('exchange',{ticket})]);
  assert.deepEqual(responses.map(x=>x.status).sort(),[200,403]);
});

test('chat, quote, readiness, translation, photo fixture, procedure and session isolation',async()=>{
  const token=await signIn(leaders.AdminOne);
  const result=await chat(token,'Check job readiness','readiness');
  assert.ok(result.some(x=>x.type==='delta'));
  const {conversation}=result.at(-1);
  assert.match(conversation.messages[1].content,/Site access/);
  const regen=await chat(token,'',undefined,conversation.id,true);
  assert.equal(regen.at(-1).conversation.revision,1);
  const quote=await chat(token,'Generate quote for EX-110','quote');
  assert.match(quote.at(-1).conversation.messages[1].content,/\$185/);
  assert.doesNotMatch(quote.at(-1).conversation.messages[1].content,/\$80/);
  const updated=await chat(token,'Could you add two new recessed can lights?',undefined,quote.at(-1).conversation.id);
  const lighting=updated.at(-1).conversation.messages.at(-1);
  assert.match(lighting.content,/couldn’t verify a price for 2 recessed lights/);
  assert.doesNotMatch(lighting.content,/\$360|\$180/);
  assert.deepEqual(lighting.quoteItems.map(row=>row.sku),['EX-110']);
  const translation=await chat(token,'Translate buenos días','translate');
  assert.match(translation.at(-1).conversation.messages[1].content,/Good morning/);
  const photo=await chat(token,'Analyze job photos','photos');
  assert.match(photo.at(-1).conversation.messages[1].content,/Fictional photo/);
  const company=await signIn(leaders.AdminThree,null);
  assert.equal((await (await request('bootstrap',{},company)).json()).job,null);
  const procedure=await chat(company,'What is our readiness SOP?');
  assert.match(procedure.at(-1).conversation.messages[1].content,/Fictional readiness SOP/);
  const otherJob=await signIn(leaders.AdminOne,jobs[1]);
  const otherLeader=await signIn(leaders.AdminTwo);
  for (const other of [otherJob,otherLeader,company]) {
    assert.ok(!(await (await request('history',{},other)).json()).some(entry=>entry.id===conversation.id));
    assert.equal((await request('read',{id:conversation.id},other)).status,404);
  }
  assert.equal((await request('remove',{id:conversation.id},otherLeader)).status,404);
});

test('diary approval, explicit confirmation, one commit across concurrent submissions, attribution and audit',async()=>{
  const token=await signIn(leaders.AdminTwo);
  const events=await chat(token,'Summarize the job','summary');
  const {id}=events.at(-1).conversation;
  const target={id,message:1};
  assert.equal((await request('propose',target,token)).status,403);
  const settings={model:'gpt-4.1-mini',budget:1000000,readonly:false,disabled:false,retention:30};
  assert.equal((await request('saveSettings',settings,token)).status,200);
  const response=await request('propose',target,token);
  assert.equal(response.status,200);
  const {proposal,content}=await response.json();
  assert.match(content,/readiness/i);
  assert.equal((await request('commit',{...target,proposal},token)).status,409);
  assert.equal(demo.diary.length,0);
  const statuses=await Promise.all(Array.from({length:4},()=>request('commit',{...target,proposal,confirmed:true},token)));
  assert.deepEqual(statuses.map(x=>x.status).sort(),[200,409,409,409]);
  assert.equal(demo.diary.length,1);
  assert.deepEqual(demo.diary[0],{job:jobs[0],staff:leaders.AdminTwo,content});
  const other=await signIn(leaders.AdminFour);
  const audit=(await (await request('settings',{},other)).json()).audit;
  assert.ok(audit.some(x=>x.event==='diary_saved' && x.staff==='AdminTwo'));
  assert.equal((await request('propose',target,token)).status,409);
});

test('new staff can access their job while settings and denied job history stay restricted',async()=>{
  const staff=await signIn(newStaff);
  const bootstrap=await request('bootstrap',{job:jobs[1]},staff);
  assert.equal(bootstrap.status,200);
  assert.equal((await bootstrap.json()).job.number,'1042');
  for (const op of ['settings','saveSettings']) {
    const denied=await request(op,{},staff);
    assert.equal(denied.status,403);
    assert.deepEqual(Object.keys(await denied.json()),['error']);
  }
  const blocked=await signIn(blockedStaff);
  const denied=await request('bootstrap',{},blocked);
  assert.equal(denied.status,403);
  assert.deepEqual(Object.keys(await denied.json()),['error']);
  assert.equal((await request('history',{},blocked)).status,403);
});

test('new users can compare fan options and choose one in plain English',async()=>{
  const token=await signIn(newStaff);
  const guide=(await chat(token,'fan install')).at(-1).conversation;
  const choices=guide.messages.at(-1);
  assert.match(choices.content,/\$185/);
  assert.match(choices.content,/\$340/);
  assert.match(choices.content,/already a ceiling fan/);
  assert.equal(choices.quoteItems,undefined);
  const followup=(await chat(token,'new spot',undefined,guide.id)).at(-1).conversation;
  assert.match(followup.messages.at(-1).content,/10 feet or less/);
  assert.equal(followup.messages.at(-1).quoteItems,undefined);
  const selected=(await chat(token,'within 10 feet',undefined,guide.id)).at(-1).conversation.messages.at(-1);
  assert.deepEqual(selected.quoteItems.map(item=>item.sku),['52']);
  assert.doesNotMatch(selected.content,/\$185/);
});

test('provider failure, spending cap, emergency disable and credential isolation',async()=>{
  const token=await signIn(leaders.AdminFour);
  const events=await chat(token,'Simulate provider failure');
  assert.equal(events.at(-1).type,'error');
  assert.doesNotMatch(JSON.stringify(events),/fictional provider error|fictional-access-token/);
  const settings={model:'gpt-4.1-mini',budget:0,readonly:true,disabled:false,retention:15};
  assert.equal((await request('saveSettings',settings,token)).status,200);
  assert.equal((await request('chat',{question:'Do this'},token)).status,429);
  assert.equal((await request('saveSettings',{...settings,disabled:true},token)).status,200);
  assert.equal((await request('bootstrap',{},token)).status,503);
  assert.equal((await request('settings',{},token)).status,200);
  const {rows}=await demo.db.query('SELECT oauth,token FROM sessions');
  assert.ok(rows.every(x=>x.oauth!=='fictional-access-token' && x.token!==token));
  const records=await demo.db.query('SELECT messages FROM conversations');
  assert.ok(records.rows.every(x=>!x.messages.includes('Readiness')));
});
