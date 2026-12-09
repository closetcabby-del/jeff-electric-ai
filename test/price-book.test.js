import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { pricingFooter } from '../lib/ai.js';
import { makeKnowledge, matchingPrices } from '../lib/knowledge.js';
import { priceRows } from './fixtures.js';

const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const env={
  GOOGLE_SERVICE_ACCOUNT_EMAIL:'test@fictional.iam.gserviceaccount.com',
  GOOGLE_SERVICE_ACCOUNT_KEY:privateKey.export({type:'pkcs8',format:'pem'}),
  PRICE_SOURCE_FORMAT:'published-workbook',
  PRICE_SHEET_ID:'fictional-workbook-id',
  PRICE_BOOK_CURRENCY:'USD',
};
const data=await readFile(new URL('./data/fictional-price-book.xlsx',import.meta.url));
const mimeType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const wants={pricing:true};

function drive({tokenStatus=200,fileStatus=200,body=data,type=mimeType}={}) {
  return async (url,options)=>{
    if (url==='https://oauth2.googleapis.com/token') {
      assert.equal(options.method,'POST');
      return Response.json({access_token:'mock-token',expires_in:3600},{status:tokenStatus});
    }
    assert.equal(options.headers.authorization,'Bearer mock-token');
    assert.equal(options.method,undefined);
    return new URL(url).searchParams.has('alt')
      ? new Response(body,{headers:{'Content-Type':'application/octet-stream'}})
      : Response.json({mimeType:type,trashed:false},{status:fileStatus});
  };
}

test('Drive XLSX metadata and binary download resolve only unique published SKUs',async()=>{
  const knowledge=makeKnowledge(drive(),env);
  const lookup=await knowledge.read('Draft quote for item 8',wants);
  assert.deepEqual(lookup.prices.map(({sku,amount,row})=>[sku,amount,row]),[['8','185.00',7]]);
  const source=lookup.sources['Google Drive master price book'];
  assert.equal(source.reference,'https://drive.google.com/file/d/fictional-workbook-id/view');
  const draft=pricingFooter(lookup.prices,source.reference,source.range);
  assert.match(draft,/USD 185\.00/);
  assert.doesNotMatch(draft,/USD (75|599|120)/);
  for (const sku of [9,10,999]) {
    const unavailable=await knowledge.read('Price item '+sku,wants,'Exterior fixture replacement');
    assert.equal(unavailable.priceIssue,'unmatched');
    assert.deepEqual(unavailable.prices,[]);
  }
});

test('explicit unknown or mixed SKU requests cannot fall back to the job or a partial price',()=>{
  assert.deepEqual(matchingPrices(priceRows,'Quote ZZ-999','Exterior fixture replacement'),[]);
  assert.deepEqual(matchingPrices(priceRows,'Quote EX-110 and ZZ-999','Exterior fixture replacement'),[]);
  assert.deepEqual(matchingPrices([...priceRows,['ex-110','Invalid duplicate']], 'Quote EX-110'),[]);
});

test('pricing failures return safe distinct messages and log only reason codes',async(t)=>{
  const diagnostics=t.mock.method(console,'warn',()=>{});
  const scenarios=[
    ['configuration',drive(),{...env,PRICE_BOOK_CURRENCY:''}],
    ['configuration',drive(),{...env,GOOGLE_SERVICE_ACCOUNT_KEY:'invalid'}],
    ['authorization',drive({tokenStatus:401}),env],
    ['authorization',drive({fileStatus:403}),env],
    ['file',drive({fileStatus:404}),env],
    ['format',drive({type:'text/plain'}),env],
    ['format',drive({body:'corrupt'}),env],
    ['unavailable',drive({fileStatus:503}),env],
    ['unavailable',async()=>{throw new Error('sensitive upstream body');},env],
  ];
  const messages=new Map();
  for (const [reason,fetcher,config] of scenarios) {
    const lookup=await makeKnowledge(fetcher,config).read('Price item 8',wants);
    assert.equal(lookup.priceIssue,reason);
    assert.deepEqual(lookup.prices,[]);
    assert.deepEqual(lookup.sources,{});
    messages.set(reason,pricingFooter([],undefined,undefined,lookup.priceIssue));
  }
  assert.equal(new Set(messages.values()).size,messages.size);
  assert.deepEqual(diagnostics.mock.calls.map(call=>JSON.parse(call.arguments[0])),
    scenarios.map(([reason])=>({event:'price_book_lookup_failed',reason})));
});
