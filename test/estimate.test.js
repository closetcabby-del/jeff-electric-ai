import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeAI } from '../lib/ai.js';
import { renderEstimate } from '../lib/estimate.js';
import { matchingPrices } from '../lib/knowledge.js';

const entries=[
  {sku:'8',name:'Ceiling fan replacement',unit:'Stand-alone',currency:'USD',amount:'185.00',scope:'Existing location',exclusions:'New wiring'},
  {sku:'52',name:'Ceiling fan at a new location',unit:'Stand-alone',currency:'USD',amount:'340.00',scope:'Accessible route up to 10 feet',exclusions:'Drywall repair'},
];
const plan={
  dependsOn:'It depends on whether there is already a fan in that spot.',
  options:[{skus:['8'],when:'An existing fan is being replaced.'},{skus:['52'],when:'A new fan goes in a spot with an accessible wiring route up to 10 feet.'}],
  recommendedIndex:0,
  assumptions:'The existing wiring and fan-rated box are usable.',
  changesIf:'New wiring would change this recommendation.',
  question:'Is there already a fan in that spot?',
};

test('the estimate shows verified alternatives, their range and one assumed fixed draft',()=>{
  const {content:draft,quoteItems}=renderEstimate(plan,entries);
  assert.deepEqual(quoteItems.map(item=>item.sku),['8']);
  assert.match(draft,/Option 1.*\$185/);
  assert.match(draft,/Option 2.*\$340/);
  assert.match(draft,/Estimated range.*\$185–\$340/);
  assert.match(draft,/Fixed draft estimate — \$185/);
  assert.match(draft,/fan-rated box/);
  assert.match(draft,/Operations must confirm/);
});

test('unknown candidates and invented prices are rejected, and an unsupported recommendation is withheld',()=>{
  assert.equal(renderEstimate({...plan,options:[{skus:['NOPE'],when:'Any job.'}]},entries).content,'');
  assert.equal(renderEstimate({...plan,options:[{skus:['8'],when:'The real amount is $1.'}]},entries).content,'');
  for (const altered of [{recommendedIndex:3},{assumptions:''},{assumptions:'Assume a $1 price.'}]) {
    assert.doesNotMatch(renderEstimate({...plan,...altered},entries).content,/Fixed draft estimate/);
  }
  assert.equal(renderEstimate({...plan,options:[plan.options[0],plan.options[0]]},entries).content,'');
});

test('estimate candidates omit duplicate, draft, and add-on prices',()=>{
  const rows=[
    ['8','Fan replacement','Stand-alone','USD',185,'approved'],
    ['52','Fan at a new location','Stand-alone','USD',340,'approved'],
    ['52','Conflicting price','Stand-alone','USD',123,'draft'],
    ['53','Box correction','Same-Visit Add-On','USD',80,'approved'],
    ['54','Other work','Stand-alone','USD',30,'draft'],
  ];
  assert.deepEqual(matchingPrices(rows,'fan install',{candidates:true}).map(item=>item.sku),['8']);
});

test('Sol chooses a structured scope and SKU without receiving monetary amounts',async()=>{
  let input;
  const ai=makeAI(async (_,request)=>{
    input=JSON.parse(request.body);
    return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(plan)}]}],
      usage:{input_tokens:120,output_tokens:32}});
  },{OPENAI_API_KEY:'fixture-only'});
  const result=await ai.planEstimate({model:'gpt-6.2-sol',question:'Not sure.',recentRequests:['How much to install a fan?'],jobScope:['Existing ceiling fan in the den'],entries});
  assert.deepEqual(result.plan,plan);
  assert.equal(input.text.format.type,'json_schema');
  assert.equal(input.reasoning.effort,'medium');
  assert.deepEqual(JSON.parse(input.input).jobScope,['Existing ceiling fan in the den']);
  assert.deepEqual(JSON.parse(input.input).recentRequests,['How much to install a fan?']);
  assert.match(input.instructions,/Never ask the employee to provide a SKU/);
  assert.match(input.instructions,/cocky, sarcastic coworker/);
  assert.match(input.instructions,/Keep jokes out of quote wording/);
  assert.match(input.instructions,/put it in dependsOn, never in the scope/);
  assert.equal(JSON.parse(input.input).catalog.every(row=>!('amount' in row)&&!('currency' in row)),true);
});

test('distinct approved services can be combined into one draft without double-counting',()=>{
  const circuit={sku:'77',name:'Dedicated circuit',unit:'Stand-alone',currency:'USD',amount:'320.25'};
  const combined={...plan,options:[{skus:['8','77'],when:'Replace the existing fan and install a separate dedicated circuit.'}]};
  const {content:draft,quoteItems}=renderEstimate(combined,[...entries,circuit]);
  assert.deepEqual(quoteItems.map(item=>item.sku),['8','77']);
  assert.match(draft,/Fixed draft estimate — \$505.25/);
  assert.match(draft,/Ceiling fan replacement \(item 8\) \+ Dedicated circuit \(item 77\)/);
  assert.doesNotMatch(draft,/Estimated range/);
  assert.equal(renderEstimate({...combined,options:[{skus:['8','8'],when:'Overlapping work.'}]},entries).content,'');
  assert.doesNotMatch(renderEstimate({...plan,options:[],recommendedIndex:-1},[]).content,/\$|Fixed draft/);
});

test('estimates suppress questions that ask employees to look up catalog details',()=>{
  const declined={...plan,options:[],recommendedIndex:-1,dependsOn:'The scope could vary.',
    question:'What SKU should I use from the price book?'};
  assert.equal(renderEstimate(declined,[]).content,'The scope could vary.\n\nNew wiring would change this recommendation.');
  assert.match(renderEstimate({...declined,question:'Is there already a fan there?'},[]).content,/already a fan/);
});

test('three verified options show one recommendation and a range across all three',()=>{
  const third={sku:'77',name:'Ceiling fan replacement with high-ceiling access',unit:'Stand-alone',currency:'USD',amount:'225.00'};
  const options=[...plan.options,{skus:['77'],when:'Replace an existing fan with high-ceiling access.'}];
  const result=renderEstimate({...plan,options,recommendedIndex:2},[...entries,third]);
  assert.match(result.content,/Option 3 \(Recommended\) — \$225/);
  assert.match(result.content,/Estimated range.*\$185–\$340/);
  assert.match(result.content,/Fixed draft estimate — \$225/);
  assert.deepEqual(result.quoteOptions.map(option=>option.recommended),[false,false,true]);
  assert.deepEqual(result.quoteItems.map(item=>item.sku),['77']);
  assert.equal(renderEstimate({...plan,options:[...options,options[0]]},[...entries,third]).content,'');
});
