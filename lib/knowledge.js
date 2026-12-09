import { createSign } from 'node:crypto';
import { redact } from './security.js';

const xlsx='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const docx='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const gdoc='application/vnd.google-apps.document';

const googleId = /^[a-zA-Z0-9_-]{12,200}$/;
const terms = value => new Set((value.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}-]*/gu) ?? [])
  .filter(term=>term.length>=3 || /\d/.test(term))
  .filter(term=>!['the','with','for','from','job','what','and','this','draft','generate','quote','approved','price','pricing','scope'].includes(term)));

const numbers = {one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
export function lightCount(value) {
  const hit = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)[ -]+(?:(?:new|additional|more|standard|led) +)*(?:recessed(?: can)?|can|wafer|down)[ -]*(?:lights?|lighting|fixtures?|s)?\b/i.exec(value);
  return hit ? Number(numbers[hit[1].toLowerCase()] ?? hit[1]) : null;
}

// These aliases refer to the stand-alone entries in the approved Release 3 workbook.
export function commonPriceRequest(question,previous='') {
  if (/\b(?:sku|id|item)[ #:-]+[a-z0-9-]*\d[a-z0-9-]*\b/i.test(question)) return null;
  const normalize=value=>value.toLowerCase().replace(/\buprade\b/g,'upgrade')
    .replace(/\bfani[ -]+nstall\b/g,'fan install');
  const text=normalize(question);
  const earlier=normalize(previous);
  const amps=text.match(/\b(100|125|150|200)\s*(?:a\b|amps?\b|(?=panel\b)|(?=[.!?]?\s*$))/);
  const panel=text.match(/\bpanel\s+(?:upgrad\w*|replac\w*)\b|\b(?:upgrad\w*|replac\w*)\s+(?:(?:the|a|an|my|our)\s+)?(?:electrical\s+)?(?:\d+\s*[- ]?\s*(?:a|amps?)\s+)?panel\b/);
  const fan=/\b(?:ceiling\s+)?fan\s+(?:install\w*|replac\w*)\b|\b(?:install\w*|replac\w*|swap\w*)\s+(?:(?:a|an|the|my)\s+)?(?:(?:existing|new)\s+)?(?:ceiling\s+)?fan\b/;
  const panelFollowup=amps && /\bpanel\b/.test(earlier) && (/^\s*(?:it(?:'s| is)\s+)?\d+\s*(?:a|amps?)?\s*[.!]?\s*$/i.test(text) || /\bsame (?:location|spot)\b/.test(text));
  const replacingFan=/\b(?:replac\w*|swap\w*|existing)\b/.test(text);
  const newFan=/\b(?:new (?:location|spot)|where there (?:is|was) no fan)\b/;
  const shortFanAnswer=/^\s*(?:just )?(?:replace it|swap it|existing fan|(?:a )?new (?:location|spot)|same spot)[.!]?\s*$/.test(text);
  const shortDistance=/^\s*(?:yes[,.]?\s*)?(?:under|within|up to|less than)\s+10\s*(?:ft|feet)[.!]?\s*$/.test(text);
  const fanFollowup=fan.test(earlier) && (shortFanAnswer || (shortDistance && newFan.test(earlier)));
  if (/\b(?:same[ -]visit|add[ -]on|subpanel|bathroom|exhaust|attic|whole[ -]house|outdoor|industrial|relocat\w*|meter|service entrance|utility|rewir\w*)\b/.test(text)) return null;
  if (panel && fan.test(text)) return {clarification:'What amperage is the panel, and is the ceiling fan replacing an existing fan or going in a new spot?'};
  if (panel || panelFollowup) {
    if (amps && /\breplac\w*\b|\bsame (?:location|spot)\b/.test(text) && !/\b(?:from|to)\s+\d/.test(text)) {
      return {sku:({100:'16',125:'16',150:'17',200:'18'})[amps[1]]};
    }
    return {options:['16','17','18'],clarification:'Are we replacing the panel in the same spot? If you know its size, tell me 100/125, 150, or 200 amps. If you’re unsure, just say so.'};
  }
  if (fan.test(text) || fanFollowup) {
    if (fanFollowup && shortDistance) return {sku:'52'};
    if (newFan.test(text)) {
      if (/\b(?:up to|under|within|less than)\s+10\s*(?:ft\b|feet\b)/.test(text)) return {sku:'52'};
      return {followup:'ceiling fan install at a new spot',clarification:'For the standard new-spot price, is the wiring route easy to reach and 10 feet or less? If you’re unsure, Operations can check.'};
    }
    if (replacingFan || (fanFollowup && /\bsame spot\b/.test(text))) return {sku:'8'};
    return {options:['8','52'],followup:'ceiling fan install',clarification:'Is there already a ceiling fan in that spot? Reply “replace it” or “new spot.”'};
  }
  return null;
}

export function matchingPrices(rows,question,{candidates=false}={}) {
  const normalized=question.toLowerCase().replace(/\b(?:replace|replaced|replacing|swap|swapping)\b/g,'replacement')
    .replace(/\bfan[ -]rated\b/g,'fan-rated').replace(/\bfans\b/g,'fan');
  const words=terms(normalized);
  const matches=new Map();
  const seen=new Set();
  const duplicated=new Set();
  for (const [index,row] of rows.entries()) {
    const [sku,name,unit,currency,amount,status,line,scope,exclusions] = row.map(x=>String(x ?? '').trim());
    const key=sku.toUpperCase();
    if (seen.has(key)) duplicated.add(key);
    seen.add(key);
    if (!sku || !name || !unit || status?.toLowerCase()!=='approved' ||
        !/^[A-Z]{3}$/.test(currency ?? '') || !/^\d{1,8}(\.\d{1,2})?$/.test(amount ?? '')) continue;
    matches.set(key,{sku,name,unit,currency,amount,row:Number(line) || index+2,scope:redact(scope,450),exclusions:redact(exclusions,450)});
  }
  const entries=[...matches.entries()].filter(([key])=>!duplicated.has(key)).map(([,item])=>item);
  if (candidates) {
    const score=item=>[...terms(item.name)].filter(word=>words.has(word)).length;
    return entries.filter(item=>!/(?:add-on|custom quote)/i.test(item.unit) && Number(item.amount)>0)
      .sort((a,b)=>score(b)-score(a)).slice(0,150);
  }
  const explicitIds=new Set([...question.matchAll(/\b(?:sku|id|item)[ #:-]+([a-z0-9-]+)\b/gi)].map(match=>match[1].toLowerCase()));
  const exact=entries.filter(item=>(!/^[0-9]+$/.test(item.sku) && words.has(item.sku.toLowerCase())) || explicitIds.has(item.sku.toLowerCase()));
  if (explicitIds.size) return exact.length===explicitIds.size ? exact.slice(0,8) : [];
  if (exact.length) return exact.slice(0,8);
  return entries.filter(item=>{
    if (/^fan-rated box correction\b/i.test(item.name) && item.unit==='Same-Visit Add-On') {
      if (/\b(?:no|without) (?:a )?(?:new box|box (?:upgrade|replacement|correction))\b/.test(normalized)) return false;
      if (words.has('box') && words.has('fan-rated') && /\b(?:box|brace) (?:or brace )?(?:upgrade|replacement|correction|reinforcement)\b/.test(normalized)) return true;
    }
    const name=item.unit==='Stand-alone' ? item.name.replace(/\s*[-—–]\s*first$/i,'') : item.name;
    const nameWords=[...terms(name)];
    return nameWords.length>=2 && nameWords.every(word=>words.has(word));
  }).slice(0,8);
}

export function publishedWorkbookRows(rows,currency) {
  const headers=rows[5];
  if (!/^[A-Z]{3}$/.test(currency ?? '') ||
      ![[0,'ID'],[2,'Service'],[3,'Pricing mode'],[15,'Published price'],[18,'Included scope'],[19,'Exclusions / approval']]
        .every(([index,label])=>headers?.[index]===label)) throw new Error('Unexpected master price book layout');
  const fixed=new Set(['Lead Acquisition','Same-Visit Add-On','Stand-alone']);
  return rows.slice(6,2006).flatMap((row,index)=>{
    const [id,,service,mode]=row;
    const amount=row[15];
    if (!id || typeof service!=='string' || !fixed.has(mode) || typeof amount!=='number' ||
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
  const { getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(data), {
    isEvalSupported: false, useSystemFonts: false, disableFontFace: true, useWorkerFetch: false, verbosity: 0,
  });
  try {
    const pages = [];
    for (let number = 1; number <= Math.min(pdf.numPages, 30); number++) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      pages.push(items.filter(item => 'str' in item)
        .map(item => item.str + (item.hasEOL ? '\n' : ' ')).join(''));
      page.cleanup();
    }
    return pages.join('\n\n');
  } finally {
    await pdf.loadingTask.destroy();
  }
}

export function makeKnowledge(fetcher,env,readCatalog) {
  const priceId=env.PRICE_SHEET_ID;
  const range=env.PRICE_SHEET_RANGE;
  const readWorkbook=env.PRICE_SOURCE_FORMAT==='published-workbook';
  const priceRange=readWorkbook ? 'Price Book tab, published prices' : range;
  const configured=JSON.parse(env.DRIVE_SOURCES_JSON ?? '[]');
  if (!Array.isArray(configured) || configured.length > 15 ||
      configured.some(source=>!googleId.test(source.id ?? '') || typeof source.label!=='string')) throw new Error('Invalid Drive source configuration');
  let cached;
  const available=Boolean(env.GOOGLE_SERVICE_ACCOUNT_EMAIL && env.GOOGLE_SERVICE_ACCOUNT_KEY);

  async function token() {
    if (cached?.expires>Date.now()+60000) return cached.value;
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const now=Math.floor(Date.now()/1000);
    const audience='https://oauth2.googleapis.com/token';
    const scopes=['https://www.googleapis.com/auth/drive.readonly','https://www.googleapis.com/auth/spreadsheets.readonly'];
    const jwt=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:env.GOOGLE_SERVICE_ACCOUNT_EMAIL,scope:scopes.join(' '),aud:audience,iat:now,exp:now+3600});
    const signature=createSign('RSA-SHA256').update(jwt).sign(env.GOOGLE_SERVICE_ACCOUNT_KEY.replace(/\\n/g,'\n'),'base64url');
    const response=await fetcher(audience,{method:'POST',redirect:'error',signal:AbortSignal.timeout(6000),
      body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:jwt+'.'+signature})});
    if (!response.ok) throw new Error('Drive authorization failed');
    const data=await response.json();
    if (typeof data.access_token!=='string') throw new Error('Drive authorization failed');
    cached={value:data.access_token,expires:Date.now()+Number(data.expires_in)*1000};
    return cached.value;
  }

  const get = async (url,auth) => {
    const response=await fetcher(url,{headers:{authorization:'Bearer '+auth},redirect:'error',signal:AbortSignal.timeout(6000)});
    if (!response.ok) throw new Error('Drive source unavailable');
    return response;
  };

  const directBook=available && googleId.test(priceId ?? '') && !!priceRange;
  const status={configured:available,priceBook:directBook,documents:configured.map(x=>x.label)};
  return {
    status,
    async getStatus() {
      if (directBook || !readCatalog) return status;
      const catalog=await readCatalog().catch(()=>null);
      return catalog ? {...status,configured:true,priceBook:true,priceBookCheckedAt:catalog.checked_at} : status;
    },
    async read(question,wants) {
      const sources={};
      const missing=[];
      let prices=[];
      if (!wants.knowledge && !wants.pricing) return {sources,missing,prices};
      if (wants.pricing && !directBook && readCatalog) {
        try {
          const catalog=await readCatalog();
          if (!catalog || !googleId.test(catalog.drive_file_id)) throw new Error('Catalog unavailable');
          prices=matchingPrices(catalog.published_rows,question,{candidates:wants.estimate});
          if (!prices.length) missing.push('Matching approved master price book entries. Provide the exact item or SKU.');
          else sources['Google Drive master price book']={reference:'https://drive.google.com/file/d/'+catalog.drive_file_id+'/view',
            range:'Price Book tab, published prices, verified '+new Date(catalog.checked_at).toISOString().slice(0,10),entries:prices};
        } catch { missing.push('Current Google Drive master price book'); }
      }
      const fetchPrices=wants.pricing && (directBook || !readCatalog);
      if (!fetchPrices && (!wants.knowledge || !configured.length)) {
        if (wants.knowledge && !wants.pricing) missing.push('Approved company documents');
        return {sources,missing,prices};
      }
      try {
        if (!available) throw new Error();
        const auth=await token();
        await Promise.all([
          fetchPrices && (async()=> {
            try {
              if (!googleId.test(priceId ?? '') || !priceRange) throw new Error();
              let rows,reference;
              if (readWorkbook) {
                const {readSheet}=await import('read-excel-file/node');
                const response=await get('https://www.googleapis.com/drive/v3/files/'+priceId+'?alt=media&supportsAllDrives=true',auth);
                if (response.headers.get('content-type')?.split(';')[0]!==xlsx) throw new Error('Unexpected price book file type');
                rows=publishedWorkbookRows(await readSheet(await bytes(response,2_000_000),'Price Book'),env.PRICE_BOOK_CURRENCY);
                reference='https://drive.google.com/file/d/'+priceId+'/view';
              } else {
                const url='https://sheets.googleapis.com/v4/spreadsheets/'+priceId+'/values/'+encodeURIComponent(range)+'?valueRenderOption=UNFORMATTED_VALUE';
                const {values}=await (await get(url,auth)).json();
                const headers=['sku','name','unit','currency','amount','status'];
                if (headers.some((value,index)=>String(values?.[0]?.[index]).trim().toLowerCase()!==value)) throw new Error();
                rows=values.slice(1,2001);
                reference='https://docs.google.com/spreadsheets/d/'+priceId;
              }
              prices=matchingPrices(rows,question,{candidates:wants.estimate});
              if (!prices.length) missing.push('Matching approved master price book entries. Provide the exact item or SKU.');
              else sources['Google Drive master price book']={reference,range:priceRange,entries:prices};
            } catch { missing.push('Current Google Drive master price book'); }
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
      } catch {
        missing.push(...(wants.knowledge?['Approved company documents']:[]),...(fetchPrices?['Current Google Drive master price book']:[]));
      }
      return {sources,missing,prices};
    },
  };
}
