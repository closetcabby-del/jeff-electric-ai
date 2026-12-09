import test from 'node:test';
import assert from 'node:assert/strict';
import { makeAI,route } from '../lib/ai.js';
import { lightCount } from '../lib/knowledge.js';
import { savedQuoteView } from '../lib/quotes.js';
import { makeService } from '../lib/servicem8.js';
import { nativeQuote } from '../lib/native-quote.js';
import { fictionalRuntime,account,jobs,leaders,launchSecret } from '../scripts/fictional.js';

test('lighting follow-ups use price verification and model-generated dollar amounts never stream through ordinary chat',async()=>{
  const followup='Add two new recessed can lights';
  assert.equal(lightCount(followup),2);
  assert.equal(lightCount('Four-wafer lighting package'),4);
  assert.equal(route(followup,null,'',true).pricing,true);
  const answer='An updated draft quote: two can lights cost $360 total ($180 each from the price book).';
  const stream=[{type:'response.output_text.delta',delta:answer},{type:'response.completed',response:{usage:{input_tokens:20,output_tokens:20}}}].map(e=>'data: '+JSON.stringify(e)+'\n\n').join('');
  const ai=makeAI(async()=>new Response(stream),{OPENAI_API_KEY:'fictional'});
  const deltas=[];
  const {content}=await ai.stream({question:followup,history:[],wants:{},context:{sources:{},images:[],missing:[]},emit:(_,v)=>deltas.push(v.text)});
  assert.doesNotMatch(content+deltas.join(''),/360|180/);
  assert.doesNotMatch(savedQuoteView({content:answer}).content,/360|180/);
});

test('verified native quote saves a PDF once, excludes unselected extras and rejects stale or invented prices',async t=>{
  const runtime=await fictionalRuntime();t.after(()=>runtime.db.close());
  const s={account,staff:leaders.AdminOne,job:jobs[1],oauth:'fixture'};
  const base={sku:'8',name:'Fan replacement — first',unit:'Stand-alone',amount:'395',currency:'USD'};
  const extra={sku:'53',name:'Fan box',unit:'Same-Visit Add-On',amount:'400',currency:'USD'};
  const current=await runtime.store.save(s,null,'Fan',[{role:'assistant',content:'Fresh estimate',quoteItems:[base,extra]}]);
  const job={status:'Quote',uuid:s.job};
  const bill=[];let produced=0;
  let documentAllowed=false;
  const service=makeService(async(url,opt)=>{
    if (url.includes('platform_produce_document')) {
      assert.deepEqual(JSON.parse(opt.body),{objectType:'Job',objectUUID:s.job,templateType:'Quote',outputFormat:'pdf',storeToDiary:true});
      assert.equal(opt.headers['x-impersonate-uuid'],s.staff);
      if (!documentAllowed) return Response.json({message:'A document permission is required.'},{status:403});
      produced++;return new Response('%PDF-1.4 example');
    }
    if (url.includes('jobmaterial.json')) {
      if (opt.method==='POST') {
        const line=JSON.parse(opt.body);
        assert.equal(line.displayed_amount,line.price);
        assert.equal(line.displayed_amount_is_tax_inclusive,'0');
        bill.push({...line,name:line.name.replaceAll('—','--')});
        return Response.json({errorCode:0});
      }
      return Response.json(bill);
    }
    return Response.json(job);
  },{SM8_PERMISSION_VALIDATED:'true'});
  const lines=[{sku:'8',quantity:1}];
  const data={id:current.id,message:0};
  const args={s,job,store:runtime.store,retention:30,service,knowledge:{read:async()=>({prices:[base,extra]})}};
  const review=()=>nativeQuote('quoteReview',{...args,data});
  const create=async(args2)=>nativeQuote('quoteCreate',{...args,data:{...data,lines,confirmed:true,reviewKey:(await review()).reviewKey,...args2}});
  const preview=await review();
  assert.equal(preview.choices.filter(x=>x.extra).length,1);
  await assert.rejects(create({lines:[{sku:'fake',quantity:2}]}),/selected items/);
  await assert.rejects(create({reviewKey:'stale'}),/changed/);
  assert.equal(bill.length,0);
  await assert.rejects(create(),/billing items are saved/);
  const handoff=await create({billingHandoff:true});
  assert.equal(handoff.created,false);
  assert.equal(handoff.billingReady,true);
  assert.equal(handoff.job,s.job);
  assert.equal(bill.length,1);
  documentAllowed=true;
  const submitted=await Promise.allSettled([create(),create()]);
  assert.ok(submitted.some(r=>r.status==='fulfilled' && r.value.created));
  assert.equal((await create()).already,true);
  assert.equal(bill.length,1);assert.equal(bill[0].price,'395.00');assert.equal(produced,1);
  bill[0].price='390.00';
  await assert.rejects(create(),/different billing details/);
  await assert.rejects(nativeQuote('quoteReview',{...args,data,knowledge:{read:async()=>({prices:[{...base,amount:'400'},extra]})}}),/changed/);
});

test('the chosen guided estimate option controls the native PDF review and billing',async t=>{
  const plan={
    dependsOn:'A fan can go in an existing or new location.',
    options:[{skus:['8'],when:'Replace an existing ceiling fan.'},{skus:['52'],when:'Install a fan in an eligible new spot.'}],
    recommendedIndex:0,assumptions:'The existing wiring and fan-rated box are usable.',
    changesIf:'A new box would change the scope.',question:'',
  };
  const runtime=await fictionalRuntime({planEstimate:async()=>({plan,usage:{input_tokens:50,output_tokens:50}})});
  t.after(()=>runtime.db.close());
  const request=async(op,data,token,status=200)=>{
    const req=Object.assign((async function*(){})(),{
      url:'/api/app?op='+op,method:'POST',body:data,
      headers:{'content-type':'application/json',authorization:'Bearer '+token},
    });
    let body='';
    const res={statusCode:200,setHeader(){},flushHeaders(){},write(chunk){body+=chunk;},end(chunk=''){body+=chunk;}};
    await runtime.app(req,res);
    assert.equal(res.statusCode,status,body);
    return body;
  };
  const launch=JSON.parse(await request('launch',{account,staff:leaders.AdminOne,job:jobs[1],oauth:'fictional-access-token'},launchSecret));
  const {token}=JSON.parse(await request('exchange',{ticket:launch.ticket},''));
  const response=await request('chat',{question:'How much to install a fan? Give me options and a fixed draft.'},token);
  const {conversation}=JSON.parse(response.trim().split('\n\n').at(-1).slice(6));
  assert.match(conversation.messages[1].content,/Estimated range/);
  const target={id:conversation.id,message:1};
  assert.deepEqual(conversation.messages[1].quoteOptions.map(item=>item.index),[0,1]);
  await request('quoteReview',target,token,409);
  await request('quoteReview',{...target,option:2},token,409);
  const first=JSON.parse(await request('quoteReview',{...target,option:0},token));
  const second=JSON.parse(await request('quoteReview',{...target,option:1},token));
  assert.deepEqual(first.choices.map(item=>item.sku),['8']);
  assert.match(first.notice,/Confirm these assumptions/);
  assert.deepEqual(second.choices.map(item=>item.sku),['52']);
  assert.deepEqual(second.existing,[]);
  const creation={...target,option:1,confirmed:true,lines:[{sku:'52',quantity:1}],reviewKey:second.reviewKey};
  await request('quoteCreate',{...creation,confirmed:false},token,400);
  await request('quoteCreate',{...creation,lines:[{sku:'52',quantity:2}]},token,400);
  await request('quoteCreate',{...creation,lines:[{sku:'8',quantity:1}]},token,400);
  await request('quoteCreate',{...creation,reviewKey:first.reviewKey},token,409);
  const created=JSON.parse(await request('quoteCreate',creation,token));
  assert.equal(created.created,true);
  const review=JSON.parse(await request('quoteReview',{...target,option:1},token));
  assert.deepEqual(review.existing.map(item=>item.amount),[340]);
  await request('quoteReview',{...target,option:0},token,409);
  plan.recommendedIndex=-1;
  const unselected=await request('chat',{question:'How much to install a fan?'},token);
  assert.equal(JSON.parse(unselected.trim().split('\n\n').at(-1).slice(6)).conversation.messages[1].quoteItems,undefined);
});
