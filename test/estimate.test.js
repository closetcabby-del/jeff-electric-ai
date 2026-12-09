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
  options:[{sku:'8',when:'An existing fan is being replaced.'},{sku:'52',when:'A new fan goes in a spot with an accessible wiring route up to 10 feet.'}],
  recommendedSku:'8',
  assumptions:'The existing wiring and fan-rated box are usable.',
  question:'Is there already a fan in that spot?',
};

test('the estimate shows verified alternatives, their range and one assumed fixed draft',()=>{
  const draft=renderEstimate(plan,entries);
  assert.match(draft,/Option 1.*\$185/);
  assert.match(draft,/Option 2.*\$340/);
  assert.match(draft,/Estimated range.*\$185–\$340/);
  assert.match(draft,/Fixed draft estimate — \$185/);
  assert.match(draft,/fan-rated box/);
  assert.match(draft,/Operations must confirm/);
});

test('unknown candidates and invented prices are rejected, and an unsupported recommendation is withheld',()=>{
  assert.equal(renderEstimate({...plan,options:[{sku:'NOPE',when:'Any job.'}]},entries),'');
  assert.equal(renderEstimate({...plan,options:[{sku:'8',when:'The real amount is $1.'}]},entries),'');
  for (const altered of [{recommendedSku:'NOPE'},{assumptions:''},{assumptions:'Assume a $1 price.'}]) {
    assert.doesNotMatch(renderEstimate({...plan,...altered},entries),/Fixed draft estimate/);
  }
  assert.equal(renderEstimate({...plan,options:[plan.options[0],plan.options[0]]},entries),'');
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
  const result=await ai.planEstimate({model:'gpt-6.2-sol',question:'How much to install a fan?',entries});
  assert.deepEqual(result.plan,plan);
  assert.equal(input.text.format.type,'json_schema');
  assert.equal(input.reasoning.effort,'low');
  assert.equal(JSON.parse(input.input).catalog.every(row=>!('amount' in row)&&!('currency' in row)),true);
});
