import assert from 'node:assert/strict';
import { test } from 'node:test';
import { charge, makeAI } from '../lib/ai.js';
import { commonPriceRequest, matchingPrices } from '../lib/knowledge.js';
import { makeService } from '../lib/servicem8.js';
import { modelReservation, models, solModel } from '../lib/store.js';

test('Responses wire format and image inputs with a simulated provider stream',async()=>{
  let called;
  const events=[
    {type:'response.output_text.delta',delta:'Visible fixture.'},
    {type:'response.completed',response:{usage:{input_tokens:20,output_tokens:4}}},
  ].map(item=>'data: '+JSON.stringify(item)+'\r\n\r\n').join('');
  const ai=makeAI(async(url,options)=>{
    called={url,body:JSON.parse(options.body),headers:options.headers};
    const bytes=new TextEncoder().encode(events);
    return new Response(new ReadableStream({start(controller) {
      controller.enqueue(bytes.subarray(0,19));
      controller.enqueue(bytes.subarray(19));
      controller.close();
    }}));
  },{OPENAI_API_KEY:'fixture-only'});
  const deltas=[];
  const image='data:image/png;base64,fixture';
  const result=await ai.stream({model:solModel,question:'Look at the light.',history:[],wants:{photos:true},
    context:{sources:{},missing:[],images:[image]},emit:(type,value)=>deltas.push([type,value.text])});
  assert.equal(called.url,'https://api.openai.com/v1/responses');
  assert.equal(called.headers.authorization,'Bearer fixture-only');
  assert.equal(called.body.store,false);
  assert.match(called.body.instructions,/cocky, sarcastic coworker/);
  assert.match(called.body.instructions,/safety, emergencies, translations, and customer-facing drafts/);
  assert.equal(called.body.stream,true);
  assert.equal(called.body.model,'gpt-6.2-sol');
  assert.deepEqual(called.body.reasoning,{effort:'low'});
  assert.equal(models[0],solModel);
  assert.equal(charge(solModel,{input_tokens:20,output_tokens:4}).actual,80);
  assert.equal(charge(solModel).actual,modelReservation(solModel));
  assert.deepEqual(called.body.input[0].content[2],{type:'input_image',image_url:image,detail:'low'});
  assert.deepEqual(result.usage,{input_tokens:20,output_tokens:4});
  assert.deepEqual(deltas,[['delta','Visible fixture.']]);
});

test('ServiceM8 job ownership, communication projection, media host validation and token isolation',async()=>{
  const job='10000000-0000-4000-8000-000000000001';
  const other='10000000-0000-4000-8000-000000000002';
  const staff='20000000-0000-4000-8000-000000000001';
  const file='30000000-0000-4000-8000-000000000001';
  const calls=[];
  const service=makeService(async(input,options)=>{
    const url=new URL(input);
    calls.push([url,options.headers]);
    if (url.host==='media.example.com') return new Response(Buffer.from('89504e470d0a1a0a','hex'),{headers:{'content-type':'image/png'}});
    const entity=url.pathname.split('/').at(-1).split('.')[0];
    if (entity===job) return Response.json({uuid:job,generated_job_id:'42',job_description:'Fictional job',active:1});
    if (entity==='email') return Response.json([
      {related_object:'job',related_object_uuid:job,message:'One fixture, contact fixture@example.com',direction:'inbound'},
      {related_object:'job',related_object_uuid:other,message:'Cross-job record'},
    ]);
    if (entity==='attachment') return Response.json([
      {uuid:file,related_object:'job',related_object_uuid:job,file_type:'png',attachment_name:'fixture.png'},
      {uuid:other,related_object:'job',related_object_uuid:other,file_type:'png',attachment_name:'cross-job.png'},
    ]);
    if (entity===file) return new Response(null,{status:302,headers:{location:'https://media.example.com/download'}});
    return Response.json([]);
  },{SM8_PERMISSION_VALIDATED:'true',SM8_MEDIA_HOSTS:'media.example.com'});
  const session={job,staff,oauth:'fictional-oauth'};
  const current=await service.job(session);
  const data=await service.context(session,current,{history:true,photos:true});
  assert.equal(data.images.length,1);
  assert.match(data.images[0],/^data:image\/png/);
  assert.equal(data.sources['ServiceM8 emails'].length,1);
  assert.match(data.sources['ServiceM8 emails'][0].message,/\[email removed\]/);
  assert.ok(calls.filter(([url])=>url.hostname==='api.servicem8.com').every(([,headers])=>headers['x-impersonate-uuid']===staff));
  assert.equal(calls.find(([url])=>url.hostname==='media.example.com')[1],undefined);
});

test('only uniquely approved and relevant price book entries are emitted',()=>{
  const rows=[
    ['EX-110','Exterior fixture replacement','fixture','USD',185,'approved'],
    ['IN-210','Interior fixture inspection','visit','USD',115,'approved'],
    ['IN-210','Interior fixture inspection','visit','USD',120,'approved'],
    ['EX-111','Exterior fixture special','fixture','USD',100,'draft'],
  ];
  assert.deepEqual(matchingPrices(rows,'Exterior fixture replacement').map(item=>item.amount),['185']);
  assert.deepEqual(matchingPrices(rows,'IN-210'),[]);
  assert.deepEqual(matchingPrices(rows,'EX-111'),[]);
  assert.deepEqual(matchingPrices(rows,'fixture'),[]);
});

test('native function derives account, staff and job from ServiceM8 and never renders OAuth',async()=>{
  const {handler}=await import('../addon/index.ts');
  const staff='20000000-0000-4000-8000-000000000001';
  const account='20000000-0000-4000-8000-000000000002';
  const job='20000000-0000-4000-8000-000000000003';
  const oauth='internal-fixture-oauth';
  process.env.APP_ORIGIN='https://private-app.example.com';
  process.env.LAUNCH_SECRET='a'.repeat(50);
  const previous=globalThis.fetch;
  const calls=[];
  globalThis.fetch=async(url,options)=>{
    calls.push({url:new URL(url),body:JSON.parse(options.body),auth:options.headers.authorization});
    return Response.json({ticket:'b'.repeat(43)});
  };
  try {
    const launch={eventName:'JEFF_AI_JOB',eventArgs:{jobUUID:job},auth:{accountUUID:account,staffUUID:staff,accessToken:oauth}};
    const document=(await handler(launch)).eventResponse;
    assert.deepEqual(calls[0].body,{account,staff,job,oauth});
    assert.equal(calls[0].url.href,'https://private-app.example.com/api/app?op=launch');
    assert.match(document,/https:\/\/private-app\.example\.com\/#b{43}/);
    assert.doesNotMatch(document,/internal-fixture-oauth|a{50}/);
    assert.equal((await handler({...launch,eventName:'webhook_subscription'})).eventResponse,undefined);
    assert.doesNotMatch((await handler({...launch,eventArgs:{jobUUID:'<script>'}})).eventResponse,/<script>/);
    await handler({...launch,eventName:'jeff_ai_company'});
    assert.equal(calls[1].body.job,null);
  } finally {
    globalThis.fetch=previous;
    delete process.env.APP_ORIGIN;
    delete process.env.LAUNCH_SECRET;
  }
});

test('master price book workbook projects published amounts and refuses custom bids',async()=>{
  const {publishedWorkbookRows}=await import('../lib/knowledge.js');
  const header=[];
  for (const [index,label] of [[0,'ID'],[2,'Service'],[3,'Pricing mode'],[15,'Published price'],[18,'Included scope'],[19,'Exclusions / approval']]) header[index]=label;
  const fixed=[8,'Fixture','Exterior fixture replacement','Stand-alone'];
  fixed[14]=75;
  fixed[15]=185;
  fixed[18]='Replace an existing exterior fixture';
  fixed[19]='Confirm access';
  fixed[23]=135;
  const custom=[...fixed];
  custom[0]=9;
  custom[3]='Custom Quote';
  const result=publishedWorkbookRows([[],[],[],[],[],header,fixed,custom],'USD');
  assert.equal(result.length,1);
  const matches=matchingPrices(result,'Price item 8');
  assert.equal(matches[0].amount,'185.00');
  assert.equal(matches[0].row,7);
  assert.equal(matches[0].unit,'Stand-alone');
  assert.doesNotMatch(JSON.stringify(matches),/135|75/);
  assert.deepEqual(matchingPrices(result,'price item 9'),[]);
  assert.throws(()=>publishedWorkbookRows([[],[],[],[],[],['other']],'USD'));
});

test('a private workbook copy supplies the base fan price and a separate conditional box option',async()=>{
  const {makeKnowledge}=await import('../lib/knowledge.js');
  const catalog={drive_file_id:'fictional_catalog_file',checked_at:new Date().toISOString(),published_rows:[
    [8,'Ceiling fan replacement — first','Stand-alone','USD','210.00','approved',15,'Existing fan-rated box.','Controls extra.'],
    [9,'Ceiling fan — same-visit add-on','Same-Visit Add-On','USD','125.00','approved',16],
    [53,'Fan-rated box correction — same-visit add-on','Same-Visit Add-On','USD','160.00','approved',60],
    [54,'Bathroom exhaust fan replacement — first','Stand-alone','USD','250.00','approved',61],
    [103,'Unrelated item','Stand-alone','USD','40.00','approved',110],
  ]};
  const knowledge=makeKnowledge(()=>assert.fail('Unexpected Google API request'),{},async()=>catalog);
  assert.equal((await knowledge.getStatus()).priceBook,true);
  const wants={pricing:true,knowledge:true};
  const text='Job 103. Replace one living room ceiling fan. Ceiling box may need to be fan-rated. Please price the box or brace upgrade separately.';
  const found=await knowledge.read(text,wants);
  assert.deepEqual(found.prices.map(p=>p.sku),['8','53']);
  assert.equal(found.sources['Google Drive master price book'].entries[0].scope,'Existing fan-rated box.');
  assert.deepEqual((await knowledge.read('Swap the ceiling fan. No box replacement needed.',wants)).prices.map(p=>p.sku),['8']);
  assert.equal((await knowledge.read('A completely different job.',wants)).prices.length,0);
  for (const loader of [async()=>null,async()=>{throw new Error('unavailable');}]) {
    const unavailable=makeKnowledge(()=>assert.fail(),{},loader);
    assert.equal((await unavailable.getStatus()).priceBook,false);
    assert.deepEqual((await unavailable.read(text,wants)).prices,[]);
  }
});

test('compact estimates show base and conditional prices first and preserve the published terms',async()=>{
  const {quoteSummary,quoteDetails,savedQuoteView}=await import('../lib/quotes.js');
  const base={sku:'8',name:'Ceiling fan replacement — first',unit:'Stand-alone',scope:'Customer-supplied fan on fan-rated box up to 10 ft; assemble, install and test.',exclusions:'Controls are additional.',row:14,currency:'USD',amount:'395.00'};
  const addon={sku:'53',name:'Fan-rated box correction — same-visit add-on',unit:'Same-Visit Add-On',scope:'Replace or reinforce one accessible box while installing a qualifying fan.',row:59,currency:'USD',amount:'400.00'};
  const rows=[addon,base];
  const summary=quoteSummary(rows);
  assert.match(summary,/^We estimate \*\*\$395\*\* to replace your ceiling fan\./);
  assert.match(summary,/If we need to reinforce or replace an accessible mounting box.*on the same visit for an extra \*\*\$400\*\*/);
  assert.match(summary,/fan you provide/);
  assert.match(summary,/up to 10 feet high/);
  assert.doesNotMatch(quoteSummary([{...base,scope:'Customer supplies the fan for a 12 ft ceiling.'}]),/10 feet/);
  assert.doesNotMatch(summary,/\?|\||SKU/);
  assert.match(quoteDetails(rows,'Price Book',[]),/Controls are additional/);
  const old={content:'**Draft quote**\n\nConfirm five things?\n\n**Verified reference prices**\n\n| SKU | Item | Unit | Unit price | Range row |\n| --- | --- | --- | --- | --- |\n| 8 | Ceiling fan replacement — first | Stand-alone | USD 395.00 | 14 |\n| 53 | Fan-rated box correction | Conditional same-visit add-on | USD 400.00 | 59 |'};
  const saved=savedQuoteView(old);
  assert.match(saved.content,/We estimate \*\*\$395\*\* to replace your ceiling fan/);
  assert.doesNotMatch(saved.content,/Confirm five/);
  assert.equal(saved.quoteDetails,old.content);
  const details=quoteDetails(rows,'Price Book',[]);
  const compact={content:'**$395** · '+base.name+'\n\n'+base.scope+'\n\n**+$400 if needed on the same visit** · Fan-rated box correction\n\n*Draft unit pricing.*\n\nHere is the explanation you asked for.',quoteDetails:details};
  assert.equal(savedQuoteView(compact).content,summary+'\n\nHere is the explanation you asked for.');
  assert.equal(savedQuoteView(compact).quoteDetails,details);
  assert.equal(savedQuoteView({content:'Unrelated text',quoteDetails:details}).content,'Unrelated text');
  const custom=quoteSummary([{name:'LED inspection',currency:'CAD',amount:'92.50',unit:'visit'}]);
  assert.match(custom,/Our estimate for LED inspection is \*\*CAD\s+92.50 per visit\*\*\./);
  assert.match(quoteSummary([{...base,name:'Standard switch or receptacle replacement — first',amount:'12.75'}]),/We estimate \*\*\$12.75\*\* to replace one standard light switch or outlet/);

});

test('an unmatched quick estimate asks at most one question',async()=>{
  const {route}=await import('../lib/ai.js');
  const output='Which fixture is being replaced? What model?\nWhat is the address?';
  const body=[{type:'response.output_text.delta',delta:output},{type:'response.completed',response:{usage:{input_tokens:40,output_tokens:15}}}]
    .map(event=>'data: '+JSON.stringify(event)+'\n\n').join('');
  const ai=makeAI(async()=>new Response(body),{OPENAI_API_KEY:'fixture-only'});
  const {content}=await ai.stream({model:'gpt-4.1-mini',question:'Draft an estimate',history:[],context:{sources:{},missing:[],images:[]},wants:route('Draft an estimate'),emit(){}});
  assert.equal(content,'Which fixture is being replaced?');
});

test('plain-English panel and fan questions clarify scope or select an exact published SKU',()=>{
  assert.match(commonPriceRequest('How much is a panel uprade?').clarification,/100\/125, 150, or 200/);
  assert.match(commonPriceRequest('How much is a 200 amp panel upgrade?').clarification,/same spot/);
  assert.match(commonPriceRequest('How much is a fani nstall?').clarification,/already a ceiling fan/);
  assert.deepEqual(commonPriceRequest('What does a 200 amp panel replacement cost?'),{sku:'18'});
  assert.deepEqual(commonPriceRequest('200 amps, same location','How much is a panel upgrade?'),{sku:'18'});
  assert.deepEqual(commonPriceRequest('Existing fan','How much to install a fan?'),{sku:'8'});
  assert.deepEqual(commonPriceRequest('replace it','fan install'),{sku:'8'});
  assert.deepEqual(commonPriceRequest('fan install').options,['8','52']);
  assert.deepEqual(commonPriceRequest('panel upgrade').options,['16','17','18']);
  assert.deepEqual(commonPriceRequest('How much to replace an existing ceiling fan?'),{sku:'8'});
  assert.deepEqual(commonPriceRequest('Ceiling fan install at a new location, within 10 feet'),{sku:'52'});
  assert.equal(commonPriceRequest('How much to install a bathroom exhaust fan?'),null);
  assert.equal(commonPriceRequest('Price item 8 for a fan install'),null);
  const rows=[[8,'Ceiling fan replacement — first','Stand-alone','USD','185.00','approved']];
  assert.deepEqual(matchingPrices(rows,'Unknown SKU 999. Ceiling fan replacement.'),[]);
});
