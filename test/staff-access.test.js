import assert from 'node:assert/strict';
import { after,before,test } from 'node:test';
import { makeApp } from '../lib/app.js';
import { makeService } from '../lib/servicem8.js';
import { createFetchHandler } from '../neon/http.js';
import { account,launchSecret,jobs,newStaff,blockedStaff,fictionalRuntime } from '../scripts/fictional.js';

const administrator='20000000-0000-4000-8000-000000000020';
const inactive='20000000-0000-4000-8000-000000000021';
const foreign='10000000-0000-4000-8000-000000000001';
const oauth='fixture-native-oauth';
let db,store,handle;
const diaryWrites=[];
const aiCalls=[];
const calls=[];
let revoked=false;

function fixture({permissionValidated=false,writeApproved=false,providerConfigured=true}={}) {
  const env={
    SM8_ACCOUNT_UUID:account, LAUNCH_SECRET:launchSecret,
    LEADERSHIP_JSON:JSON.stringify({'Test administrator':administrator,'Inactive administrator':inactive}),
    SM8_PERMISSION_VALIDATED:String(permissionValidated), DIARY_WRITE_APPROVED:String(writeApproved),
  };
  const service=makeService(async(url,options)=>{
    const path=new URL(url).pathname;
    const staff=options.headers['x-impersonate-uuid'];
    calls.push({path,staff});
    assert.equal(options.headers.authorization,'Bearer '+oauth);
    if (path==='/api_1.0/staff/'+staff+'.json') {
      return Response.json({uuid:staff,active:staff===inactive?0:1});
    }
    if (path==='/api_1.0/job/'+jobs[0]+'.json') {
      if (staff===blockedStaff || staff===inactive || revoked) return new Response(null,{status:403});
      return Response.json({uuid:jobs[0],active:1,generated_job_id:'TEST-1',job_name:'Fictional lighting',status:'Work Order'});
    }
    if (path==='/api_1.0/job/'+jobs[1]+'.json') throw new Error('Simulated provider timeout with private details');
    if (path==='/api_1.0/diary.json') {
      assert.equal(options.method,'POST');
      diaryWrites.push({staff,...JSON.parse(options.body)});
      return Response.json({created:true,uuid:'60000000-0000-4000-8000-000000000001'},{status:201});
    }
    assert.fail('Unexpected ServiceM8 request');
  },env);
  const ai={configured:providerConfigured,async stream({context,emit}) {
    assert.ok(providerConfigured);
    aiCalls.push(context.sources);
    emit('delta',{text:'Fictional response'});
    return {content:'Fictional response',usage:{input_tokens:20,output_tokens:5}};
  }};
  const knowledge={status:{},async read(){return {sources:{},missing:[],prices:[]};}};
  return createFetchHandler(makeApp({store,service,env,ai,knowledge}),new Map());
}

before(async()=>{
  ({db,store}=await fictionalRuntime({demo:false}));
  handle=fixture();
});
after(async()=>db?.close());

const launchData=(staff=newStaff,job=jobs[0])=>({account,staff,job,oauth});
const request=(op,data={},token)=>handle(new Request('https://fixture.example/api/app?op='+op,{
  method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(data),
}));
async function signIn(staff,job) {
  const launch=await request('launch',launchData(staff,job),launchSecret);
  assert.equal(launch.status,200);
  const {ticket}=await launch.json();
  const exchange=await request('exchange',{ticket});
  assert.equal(exchange.status,200);
  return exchange.json();
}

test('native launch rejects missing credentials and a signed foreign account',async()=>{
  const before=calls.length;
  assert.equal((await request('launch',launchData())).status,403);
  assert.equal((await request('launch',launchData(),'bad-secret')).status,403);
  assert.equal((await request('launch',{...launchData(),account:foreign},launchSecret)).status,403);
  assert.equal(calls.length,before);
});

test('new active staff can read only the signed job and their own history despite the old flag',async()=>{
  const {token,canManage}=await signIn(newStaff);
  assert.equal(canManage,false);
  const response=await request('bootstrap',{job:jobs[1],staff:administrator},token);
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{
    job:{number:'TEST-1',title:'Fictional lighting',status:'Work Order'},demo:false,chatEnabled:false,
    chatDisabledReason:'The monthly AI spending limit is $0.',diaryEnabled:false,nativeQuoteEnabled:false,
    nativeQuoteBlock:'This job is in Work Order status. ServiceM8 PDFs can be created from jobs in Quote status.',
  });
  assert.deepEqual(calls.at(-1),{path:'/api_1.0/job/'+jobs[0]+'.json',staff:newStaff});
  const other=await store.save({account,staff:administrator,job:jobs[0]},null,'Private fixture',[]);
  const own=await store.save({account,staff:newStaff,job:jobs[0]},null,'My fixture',[]);
  const history=await (await request('history',{},token)).json();
  assert.deepEqual(history.map(row=>row.id),[own.id]);
  assert.equal((await request('read',{id:other.id},token)).status,404);
  assert.equal((await request('read',{id:own.id},token)).status,200);
  revoked=true;
  try {
    for (const op of ['history','read','bootstrap']) assert.equal((await request(op,{id:own.id},token)).status,403);
  } finally { revoked=false; }
});

test('denied, inactive and unavailable native reads disclose no job details',async()=>{
  for (const identity of [blockedStaff,inactive]) {
    const {token}=await signIn(identity);
    const result=await request('bootstrap',{},token);
    assert.equal(result.status,403);
    assert.deepEqual(await result.json(),{error:'ServiceM8 data is unavailable or access was denied.'});
  }
  const {token}=await signIn(newStaff,jobs[1]);
  const timeout=await request('bootstrap',{},token);
  assert.equal(timeout.status,502);
  assert.deepEqual(await timeout.json(),{error:'ServiceM8 is temporarily unavailable. Try reopening the assistant.'});
  const company=await signIn(inactive,null);
  assert.equal((await request('bootstrap',{},company.token)).status,403);
});

test('organization settings stay isolated with the current zero budget and diary approval off',async()=>{
  const ordinary=await signIn(newStaff);
  for (const op of ['settings','saveSettings']) {
    const response=await request(op,{},ordinary.token);
    assert.equal(response.status,403);
    assert.deepEqual(await response.json(),{error:'Organization settings are restricted to authorized administrators.'});
  }
  const admin=await signIn(administrator);
  assert.equal(admin.canManage,true);
  const {settings,writeApproved,audit}=await (await request('settings',{},admin.token)).json();
  assert.equal(settings.budget,0);
  assert.equal(writeApproved,false);
  assert.ok(Array.isArray(audit));
  assert.equal((await request('chat',{question:'What is the job status?'},ordinary.token)).status,429);
  for (const op of ['propose','commit']) assert.equal((await request(op,{},ordinary.token)).status,403);
  assert.equal(aiCalls.length,0);
  assert.equal(diaryWrites.length,0);
  const former=await signIn(inactive);
  assert.equal((await request('settings',{},former.token)).status,403);
});

test('chat and diary follow approved production settings and settings report the stored values',async()=>{
  const admin=await signIn(administrator);
  const ordinary=await signIn(newStaff);
  const configured={model:'gpt-4.1-mini',budget:1_000_000,readonly:false,disabled:false,retention:31};
  assert.equal((await request('saveSettings',configured,admin.token)).status,200);
  const {settings}=await (await request('settings',{},admin.token)).json();
  for (const [name,value] of Object.entries(configured)) assert.equal(settings[name],value);

  const unverified=await (await request('bootstrap',{},ordinary.token)).json();
  assert.equal(unverified.job.number,'TEST-1');
  assert.equal(unverified.chatEnabled,false);
  assert.match(unverified.chatDisabledReason,/permissions/);
  assert.equal((await request('chat',{question:'What is the job status?'},ordinary.token)).status,503);

  handle=fixture({permissionValidated:true,writeApproved:true,providerConfigured:false});
  const providerMissing=await (await request('bootstrap',{},ordinary.token)).json();
  assert.equal(providerMissing.chatEnabled,false);
  assert.match(providerMissing.chatDisabledReason,/OpenAI connection/);
  assert.equal((await request('chat',{question:'What is the job status?'},ordinary.token)).status,503);
  assert.equal(aiCalls.length,0);

  handle=fixture({permissionValidated:true});
  const approvalOff=await (await request('bootstrap',{},ordinary.token)).json();
  assert.equal(approvalOff.chatEnabled,true);
  assert.equal(approvalOff.diaryEnabled,false);

  handle=fixture({permissionValidated:true,writeApproved:true});
  const enabled=await (await request('bootstrap',{},ordinary.token)).json();
  assert.equal(enabled.chatEnabled,true);
  assert.equal(enabled.chatDisabledReason,null);
  assert.equal(enabled.diaryEnabled,true);
  const response=await request('chat',{question:'What is the job status?'},ordinary.token);
  assert.equal(response.status,200);
  const frames=(await response.text()).split('\n\n').filter(Boolean).map(frame=>JSON.parse(frame.slice(6)));
  const {id}=frames.at(-1).conversation;
  assert.equal(aiCalls.length,1);
  assert.equal(aiCalls[0]['ServiceM8 job'].generated_job_id,'TEST-1');

  const target={id,message:1};
  const confirmation=await request('propose',target,ordinary.token);
  assert.equal(confirmation.status,200);
  const {proposal}=await confirmation.json();
  assert.equal((await request('commit',{...target,proposal,confirmed:true},ordinary.token)).status,200);
  assert.deepEqual(diaryWrites,[{staff:newStaff,job_uuid:jobs[0],content:'Fictional response'}]);

  assert.equal((await request('saveSettings',{...configured,readonly:true},admin.token)).status,200);
  const readonly=await (await request('bootstrap',{},ordinary.token)).json();
  assert.equal(readonly.chatEnabled,true);
  assert.equal(readonly.diaryEnabled,false);
  assert.equal((await request('propose',target,ordinary.token)).status,403);
  assert.equal(diaryWrites.length,1);
});

test('removing the monthly app limit permits concurrent staff chat beyond the old cap and records usage',async()=>{
  handle=fixture({permissionValidated:true});
  const admin=await signIn(administrator);
  const ordinary=await signIn(newStaff);
  const {settings}=await (await request('settings',{},admin.token)).json();
  const capped={...settings,budget:1,readonly:true,disabled:false};
  assert.equal((await request('saveSettings',capped,admin.token)).status,200);
  assert.equal((await request('chat',{question:'What is the job status?'},ordinary.token)).status,429);
  assert.equal((await request('saveSettings',{...capped,budget:null},admin.token)).status,200);
  assert.equal((await (await request('settings',{},admin.token)).json()).settings.budget,null);
  const bootstrap=await (await request('bootstrap',{},ordinary.token)).json();
  assert.equal(bootstrap.chatEnabled,true);
  assert.equal(bootstrap.diaryEnabled,false);
  const before=await store.usage(account);
  const replies=await Promise.all([ordinary.token,admin.token].map(token=>request('chat',{question:'What is the job status?'},token)));
  for (const reply of replies) {
    assert.equal(reply.status,200);
    assert.match(await reply.text(),/Fictional response/);
  }
  const after=await store.usage(account);
  assert.equal(Number(after.requests)-Number(before.requests),2);
  assert.equal(Number(after.input_tokens)-Number(before.input_tokens),40);
  assert.equal(Number(after.output_tokens)-Number(before.output_tokens),10);
});
