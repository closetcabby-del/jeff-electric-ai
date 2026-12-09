import { createSign } from 'node:crypto';
import { redact } from './security.js';

const xlsx='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const docx='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const gdoc='application/vnd.google-apps.document';

const googleId = /^[a-zA-Z0-9_-]{12,200}$/;
const terms = value => new Set((value.toLowerCase().match(/[\p{L}\p{N}-]{3,}/gu) ?? [])
  .filter(term=>!['the','with','for','from','job','what','and','this','draft','generate','quote','approved','price','pricing','scope'].includes(term)));

function uniqueSkus(rows) {
  const counts=new Map();
  for (const row of rows) {
    const key=String(row[0] ?? '').trim().toUpperCase();
    counts.set(key,(counts.get(key) ?? 0)+1);
  }
  return counts;
}

export function matchingPrices(rows,question,hint='') {
  const words=terms(question);
  const counts=uniqueSkus(rows);
  const entries=rows.flatMap((row,index)=>{
    const [sku,name,unit,currency,amount,status,line,scope,exclusions]=row.map(x=>String(x ?? '').trim());
    if (!sku || counts.get(sku.toUpperCase())!==1 || !name || !unit || status.toLowerCase()!=='approved' ||
        !/^[A-Z]{3}$/.test(currency) || !/^\d{1,8}(\.\d{1,2})?$/.test(amount)) return [];
    return [{sku,name,unit,currency,amount,row:Number(line) || index+2,scope:redact(scope,450),exclusions:redact(exclusions,450)}];
  });
  const requested=new Set([...question.matchAll(/\b(?:sku|id|item)[ #:-]+([a-z0-9-]*\d[a-z0-9-]*)\b|\b([a-z]+-\d[a-z0-9-]*)\b/gi)]
    .map(match=>(match[1] ?? match[2]).toLowerCase()));
  if (requested.size) {
    const exact=entries.filter(item=>requested.has(item.sku.toLowerCase()));
    return exact.length===requested.size && exact.length<=8 ? exact : [];
  }
  const exact=entries.filter(item=>words.has(item.sku.toLowerCase()));
  if (exact.length) return exact.length<=8 ? exact : [];
  const search=terms(question+' '+hint);
  const matches=entries.filter(item=>{
    const nameWords=[...terms(item.name)];
    return nameWords.length>=2 && nameWords.every(word=>search.has(word));
  });
  // A name can have several published rates for different pricing modes.
  return matches.length===1 ? matches : [];
}

class PriceBookError extends Error {}

export function publishedWorkbookRows(rows,currency) {
  const headers=rows[5];
  if (!/^[A-Z]{3}$/.test(currency ?? '') ||
      ![[0,'ID'],[2,'Service'],[3,'Pricing mode'],[15,'Published price'],[18,'Included scope'],[19,'Exclusions / approval']]
        .every(([index,label])=>headers?.[index]===label)) throw new Error('Unexpected master price book layout');
  const fixed=new Set(['Lead Acquisition','Same-Visit Add-On','Stand-alone']);
  if (rows.length>2006) throw new Error('Master price book exceeds the supported row count');
  const data=rows.slice(6);
  const counts=uniqueSkus(data);
  return data.flatMap((row,index)=>{
    const [id,,service,mode]=row;
    const amount=row[15];
    if (!id || counts.get(String(id).trim().toUpperCase())!==1 || typeof service!=='string' || !fixed.has(mode) || typeof amount!=='number' ||
        !Number.isFinite(amount) || amount<=0 || Math.abs(amount*100-Math.round(amount*100))>0.00001) return [];
    return [[id,service,mode,currency,amount.toFixed(2),'approved',index+7,row[18],row[19]]];
  });
}

async function bytes(response,limit) {
  if (!response.body || Number(response.headers.get('content-length'))>limit) throw new Error('Source exceeds size limit');
  let total=0;
  const parts=[];
  for await (const part of response.body) {
    total+=part.length;
    if (total>limit) throw new Error('Source exceeds size limit');
    parts.push(part);
  }
  return Buffer.concat(parts);
}

async function documentText(response,mime) {
  const data=await bytes(response,2_000_000);
  if (mime===gdoc || mime==='text/plain') return data.toString('utf8');
  if (mime===docx) {
    const {extractRawText}=await import('mammoth');
    return (await extractRawText({buffer:data})).value;
  }
  const {PDFParse}=await import('pdf-parse');
  const reader=new PDFParse({data:new Uint8Array(data),isEvalSupported:false,useSystemFonts:false,disableFontFace:true});
  try { return (await reader.getText({first:30})).text; }
  finally { await reader.destroy(); }
}

export function makeKnowledge(fetcher,env) {
  const priceId=env.PRICE_SHEET_ID;
  const range=env.PRICE_SHEET_RANGE;
  const format=env.PRICE_SOURCE_FORMAT ?? '';
  const readWorkbook=format==='published-workbook';
  const priceRange=readWorkbook ? 'Price Book tab, published prices' : range;
  const configured=JSON.parse(env.DRIVE_SOURCES_JSON ?? '[]');
  if (!Array.isArray(configured) || configured.length > 15 ||
      configured.some(source=>!googleId.test(source.id ?? '') || typeof source.label!=='string')) throw new Error('Invalid Drive source configuration');
  let cached;
  const available=Boolean(env.GOOGLE_SERVICE_ACCOUNT_EMAIL && env.GOOGLE_SERVICE_ACCOUNT_KEY);

  const priceConfigured=available && googleId.test(priceId ?? '') &&
    (readWorkbook ? /^[A-Z]{3}$/.test(env.PRICE_BOOK_CURRENCY ?? '') : format==='' && Boolean(range?.trim()));

  async function token() {
    if (cached?.expires>Date.now()+60000) return cached.value;
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const now=Math.floor(Date.now()/1000);
    const audience='https://oauth2.googleapis.com/token';
    const scopes=['https://www.googleapis.com/auth/drive.readonly','https://www.googleapis.com/auth/spreadsheets.readonly'];
    const jwt=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:env.GOOGLE_SERVICE_ACCOUNT_EMAIL,scope:scopes.join(' '),aud:audience,iat:now,exp:now+3600});
    let signature;
    try {
      signature=createSign('RSA-SHA256').update(jwt).sign(env.GOOGLE_SERVICE_ACCOUNT_KEY.replace(/\\n/g,'\n'),'base64url');
    } catch { throw new PriceBookError('configuration'); }
    const response=await fetcher(audience,{method:'POST',redirect:'error',signal:AbortSignal.timeout(6000),
      body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:jwt+'.'+signature})});
    if (!response.ok) throw new PriceBookError(response.status>=500 || response.status===429 ? 'unavailable' : 'authorization');
    const data=await response.json();
    if (typeof data.access_token!=='string' || !data.access_token) throw new PriceBookError('authorization');
    cached={value:data.access_token,expires:Date.now()+Number(data.expires_in)*1000};
    return cached.value;
  }

  const get = async (url,auth) => {
    const response=await fetcher(url,{headers:{authorization:'Bearer '+auth},redirect:'error',signal:AbortSignal.timeout(6000)});
    if ([401,403].includes(response.status)) throw new PriceBookError('authorization');
    if ([404,410].includes(response.status)) throw new PriceBookError('file');
    if (response.status===400 && url.startsWith('https://sheets.googleapis.com/')) throw new PriceBookError('format');
    if (!response.ok) throw new PriceBookError('unavailable');
    return response;
  };

  return {
    status: { configured:available, priceBook:priceConfigured, documents:configured.map(x=>x.label) },
    async read(question,wants,hint='') {
      const sources={};
      const missing=[];
      let prices=[];
      let priceIssue;
      const failPrice=error=>{
        priceIssue=error instanceof PriceBookError ? error.message : 'unavailable';
        console.warn(JSON.stringify({event:'price_book_lookup_failed',reason:priceIssue}));
      };
      if (wants.pricing && !priceConfigured) failPrice(new PriceBookError('configuration'));
      const needsPrice=wants.pricing && !priceIssue;
      if (!wants.knowledge && !needsPrice) return {sources,missing,prices,priceIssue};
      try {
        if (!available) throw new PriceBookError('configuration');
        const auth=await token();
        await Promise.all([
          needsPrice && (async()=>{
            try {
              let rows,reference;
              if (readWorkbook) {
                const {readSheet}=await import('read-excel-file/node');
                const url='https://www.googleapis.com/drive/v3/files/'+priceId;
                const metadata=await (await get(url+'?fields=mimeType,trashed&supportsAllDrives=true',auth)).json();
                if (metadata.trashed) throw new PriceBookError('file');
                if (metadata.mimeType!==xlsx) throw new PriceBookError('format');
                const response=await get(url+'?alt=media&supportsAllDrives=true',auth);
                const file=await bytes(response,2_000_000);
                try {
                  rows=publishedWorkbookRows(await readSheet(file,'Price Book'),env.PRICE_BOOK_CURRENCY);
                } catch { throw new PriceBookError('format'); }
                reference='https://drive.google.com/file/d/'+priceId+'/view';
              } else {
                const url='https://sheets.googleapis.com/v4/spreadsheets/'+priceId+'/values/'+encodeURIComponent(range)+'?valueRenderOption=UNFORMATTED_VALUE';
                const {values}=await (await get(url,auth)).json();
                const headers=['sku','name','unit','currency','amount','status'];
                if (values?.length>2001 || headers.some((value,index)=>String(values?.[0]?.[index]).trim().toLowerCase()!==value)) throw new PriceBookError('format');
                rows=values.slice(1).map((row,index)=>[...headers.map((_,column)=>row[column]),index+2]);
                reference='https://docs.google.com/spreadsheets/d/'+priceId;
              }
              prices=matchingPrices(rows,question,hint);
              if (!prices.length) priceIssue='unmatched';
              else sources['Google Drive master price book']={reference,range:priceRange,entries:prices};
            } catch (error) { failPrice(error); }
          })(),
          wants.knowledge && (async()=> {
            if (!configured.length) missing.push('Approved company documents');
            const ranked = await Promise.allSettled(configured.map(async source=>{
              const url='https://www.googleapis.com/drive/v3/files/'+source.id;
              const metadata = await (await get(url+'?fields=name,modifiedTime,webViewLink,trashed,mimeType&supportsAllDrives=true',auth)).json();
              const mime=metadata.mimeType;
              if (metadata.trashed || ![gdoc,docx,'application/pdf','text/plain'].includes(mime)) throw new Error();
              const path=mime===gdoc ? '/export?mimeType=text%2Fplain' : '?alt=media&supportsAllDrives=true';
              const text=(await documentText(await get(url+path,auth),mime)).slice(0,60000);
              const words=terms(question+' '+(wants.pricing?'quote template':''));
              const passages=text.match(/[\s\S]{1,1150}/g) ?? [];
              const ranked=passages.map(value=>({value,score:[...terms(value+' '+source.label)].filter(word=>words.has(word)).length}))
                .sort((a,b)=>b.score-a.score).slice(0,2);
              return {source,metadata,ranked,score:ranked[0]?.score ?? 0};
            }));
            ranked.filter(x=>x.status==='fulfilled' && x.value.score>0).map(x=>x.value)
              .sort((a,b)=>b.score-a.score).slice(0,3).forEach(({source,metadata,ranked})=>{
                sources['Google Drive / '+source.label]={modified:metadata.modifiedTime,
                  reference:metadata.mimeType===gdoc ? 'https://docs.google.com/document/d/'+source.id+'/edit' : 'https://drive.google.com/file/d/'+source.id+'/view',
                  excerpts:ranked.filter(x=>x.score>0).map(x=>redact(x.value,1150))};
              });
            if (ranked.some(x=>x.status==='rejected')) missing.push('Some configured Google Drive documents');
            if (configured.length && !Object.keys(sources).some(key=>key.startsWith('Google Drive /'))) missing.push('A matching approved company document');
          })(),
        ]);
      } catch (error) {
        if (wants.knowledge) missing.push('Approved company documents');
        if (needsPrice) failPrice(error);
      }
      return {sources,missing,prices,priceIssue};
    },
  };
}
