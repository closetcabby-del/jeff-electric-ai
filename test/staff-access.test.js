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
const calls=[];
let revoked=false;

before(async()=>{
  ({db,store}=await fictionalRuntime());
  const env={
    SM8_ACCOUNT_UUID:account, LAUNCH_SECRET:launchSecret,
    LEADERSHIP_JSON:JSON.stringify({'Test administrator':administrator,'Inactive administrator':inactive}),
    SM8_PERMISSION_VALIDATED:'false', DIARY_WRITE_APPROVED:'true',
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
    assert.fail('Unexpected ServiceM8 read');
  },env);
  const forbidden=()=>assert.fail('A production business action reached a provider');
  const app=makeApp({store,service,env,ai:{configured:true,stream:forbidden},knowledge:{status:{},read:forbidden}});
  handle=createFetchHandler(app,new Map());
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
    job:{number:'TEST-1',title:'Fictional lighting',status:'Work Order'},demo:false,chatEnabled:false,diaryEnabled:false,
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

test('organization settings stay isolated and production spending and diary writes are locked',async()=>{
  const ordinary=await signIn(newStaff);
  for (const op of ['settings','saveSettings']) {
    const response=await request(op,{},ordinary.token);
    assert.equal(response.status,403);
    assert.deepEqual(await response.json(),{error:'Organization settings are restricted to authorized administrators.'});
  }
  const admin=await signIn(administrator);
  assert.equal(admin.canManage,true);
  const {settings,spendingLocked,writeApproved,audit}=await (await request('settings',{},admin.token)).json();
  assert.equal(settings.budget,0);
  assert.equal(spendingLocked,true);
  assert.equal(writeApproved,false);
  assert.ok(Array.isArray(audit));
  assert.equal((await request('saveSettings',{...settings,budget:50000},admin.token)).status,403);
  for (const op of ['chat','propose','commit']) {
    assert.equal((await request(op,{},admin.token)).status,403);
  }
  const former=await signIn(inactive);
  assert.equal((await request('settings',{},former.token)).status,403);
});
