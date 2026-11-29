import { AppError, isUuid, redact } from './security.js';

import { billingRows } from './native-quote.js';

const root = 'https://api.servicem8.com/api_1.0/';
const jobRelation = id => `related_object eq 'job' and related_object_uuid eq '${id}'`;
const direct = id => `job_uuid eq '${id}'`;
const active = row => row.active === undefined || String(row.active) === '1';
const basic = (row, fields) => Object.fromEntries(fields.filter(k => row[k] != null).map(k => [k,redact(row[k],1200)]));
const resources = {
  notes: ['note', jobRelation, ['note','text','timestamp','edit_date'], true],
  emails: ['email', jobRelation, ['direction','subject','body_text','text_body','body','message','timestamp'], true],
  texts: ['sms', jobRelation, ['direction','message','body','timestamp'], true],
  attachments: ['attachment', jobRelation, ['attachment_name','file_type','attachment_source','edit_date'], true],
  materials: ['jobmaterial', direct, ['name','quantity'], false],
  payments: ['jobpayment', direct, ['amount','timestamp'], false],
  schedule: ['jobactivity', direct, ['start_date','end_date'], false],
  allocations: ['joballocation', direct, ['allocation_date','window_start_time','window_end_time'], false],
  checklist: ['jobchecklist', direct, ['name','item','description','action_required','completed','is_completed','completed_timestamp'], false],
};

export function makeService(fetcher, env) {
  function requireValidatedInstallation() {
    if (env.SM8_PERMISSION_VALIDATED !== 'true') throw new AppError(503,'ServiceM8 permissions have not been verified for this installation.');
  }

  async function request(session, path, options = {}) {
    return fetcher(root+path,{
      ...options, signal:AbortSignal.timeout(6500), redirect:'manual',
      headers:{authorization:'Bearer '+session.oauth,'x-impersonate-uuid':session.staff,accept:'application/json',...options.headers},
    });
  }

  async function json(session,path) {
    let response;
    try {
      response = await request(session,path);
    } catch {
      throw new AppError(502,'ServiceM8 is temporarily unavailable. Try reopening the assistant.');
    }
    if (!response.ok) throw new AppError([401,403,404].includes(response.status)?403:502,'ServiceM8 data is unavailable or access was denied.');
    const row = await response.json().catch(()=>null);
    if (row === null || typeof row !== 'object') throw new AppError(502,'ServiceM8 returned an unavailable record.');
    return row;
  }

  async function job(session) {
    if (!isUuid(session.job)) throw new AppError(403,'Open this request from a job card.');
    // The vendor requires an active, valid staff identity for impersonation.
    // A fresh per-staff response controls access to this job and its saved conversations.
    const row = await json(session,'job/'+session.job+'.json');
    if (String(row.uuid).toLowerCase() !== session.job || !active(row)) throw new AppError(403,'This job is unavailable.');
    return row;
  }

  async function records(session,key) {
    const [path,relation,,related] = resources[key];
    const params = new URLSearchParams({$filter:relation(session.job),limit:'30'});
    const payload = await json(session,path+'.json?'+params);
    const data = Array.isArray(payload) ? payload : payload.data ?? payload.records;
    if (!Array.isArray(data)) throw new Error('Unexpected ServiceM8 list response');
    return data.filter(row => active(row) && (related
      ? (String(row.related_object).toLowerCase()==='job' && String(row.related_object_uuid).toLowerCase()===session.job)
      : String(row.job_uuid).toLowerCase()===session.job)).slice(0,30);
  }

  async function images(session,attachments) {
    const matches = attachments.filter(row => isUuid(row.uuid) && /^(jpe?g|png|webp)$/i.test(row.file_type ?? '')).slice(0,2);
    const allowedHosts = (env.SM8_MEDIA_HOSTS ?? '').split(',').map(x=>x.trim()).filter(Boolean);
    const files = await Promise.allSettled(matches.map(async row => {
      let response = await request(session,'attachment/'+row.uuid+'.file');
      if (response.status === 302) {
        const url = new URL(response.headers.get('location'));
        if (url.protocol !== 'https:' || url.username || url.password || url.port || !allowedHosts.includes(url.hostname)) throw new Error('Unapproved attachment host');
        response = await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(6500)});
      }
      const mime = response.headers.get('content-type')?.split(';')[0];
      if (!response.ok || !['image/jpeg','image/png','image/webp'].includes(mime) || !response.body ||
          Number(response.headers.get('content-length'))>2000000) throw new Error('Unsupported image');
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > 2000000) throw new Error('Image exceeds limit');
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks);
      const valid = mime==='image/jpeg' ? bytes[0]===255 && bytes[1]===216 && bytes[2]===255
        : mime==='image/png' ? bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))
        : bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP';
      if (!valid) throw new Error('Invalid image');
      return 'data:'+mime+';base64,'+bytes.toString('base64');
    }));
    return files.filter(result=>result.status==='fulfilled').map(result=>result.value);
  }

  return {
    job,
    async quoteBill(s) {
      requireValidatedInstallation();
      const query=new URLSearchParams({$filter:direct(s.job)+' and active eq 1'});
      const response=await request(s,'jobmaterial.json?'+query);
      if (!response.ok) throw new AppError(403,'ServiceM8 could not open billing for this job.');
      if (response.headers.get('x-next-cursor') || /rel="next"/i.test(response.headers.get('link')??'')) throw new AppError(409,'Review this longer billing list in ServiceM8.');
      return billingRows(await response.json(),s.job);
    },
    async addQuoteLine(s,item) {
      requireValidatedInstallation();
      const unitPrice=item.amount.toFixed(2);
      const response=await request(s,'jobmaterial.json',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({uuid:item.uuid,job_uuid:s.job,name:item.name,quantity:String(item.quantity),
          price:unitPrice,displayed_amount:unitPrice,displayed_amount_is_tax_inclusive:'0'})});
      if ([401,403].includes(response.status)) throw new AppError(403,'ServiceM8 has not granted billing access. Reopen the add-on after its permissions are updated.');
      if (response.status===429) throw new AppError(429,'ServiceM8 is busy. Wait a minute, then reopen the quote review.');
      if (!response.ok) {
        const detail=await response.json().catch(()=>null);
        const reason=typeof detail?.message==='string'?detail.message:'';
        const validation=response.status===400 && reason.length<240 && !/[<>@/\\]|bearer|token|password|secret|api.key/i.test(reason);
        const code=Number.isInteger(detail?.errorCode)?', code '+detail.errorCode:'';
        const message=validation && reason ? ' '+redact(reason,240) : '';
        throw new AppError(502,'ServiceM8 declined the billing item (HTTP '+response.status+code+').'+message+' Reopen the quote review before retrying.');
      }
    },
    async produceQuote(s) {
      requireValidatedInstallation();
      const response=await fetcher('https://api.servicem8.com/platform_produce_document',{method:'POST',redirect:'error',signal:AbortSignal.timeout(25000),
        headers:{authorization:'Bearer '+s.oauth,'x-impersonate-uuid':s.staff,'content-type':'application/json',accept:'application/octet-stream'},
        body:JSON.stringify({objectType:'Job',objectUUID:s.job,templateType:'Quote',outputFormat:'pdf',storeToDiary:true})});
      if ([401,403].includes(response.status)) {
        const body=await response.text();
        const details=(response.headers.get('www-authenticate')??'')+' '+body.slice(0,4000);
        const required=[...new Set(details.match(/\b(?:manage|read|publish|generate)_[a-z_]{2,40}\b/g)??[])];
        const reason=required.length?' ServiceM8 requested '+required.join(', ')+'.':'';
        throw new AppError(403,'ServiceM8 requires the native billing screen to finish this document.'+reason);
      }
      if (!response.ok || !response.body) throw new AppError(502,'ServiceM8 did not confirm the quote document.');
      const reader=response.body.getReader();
      let prefix='';
      try {
        while(prefix.length<5) {
          const chunk=await reader.read();
          if (chunk.done) break;
          prefix+=Buffer.from(chunk.value.subarray(0,5-prefix.length)).toString('latin1');
        }
      } finally { await reader.cancel(); }
      if (prefix!=='%PDF-') throw new AppError(502,'ServiceM8 did not return a quote PDF.');
    },
    async requireActiveStaff(session) {
      if (!isUuid(session.staff)) throw new AppError(403,'ServiceM8 staff access is unavailable.');
      const row = await json(session,'staff/'+session.staff+'.json');
      if (String(row.uuid).toLowerCase() !== session.staff || String(row.active) !== '1') {
        throw new AppError(403,'This ServiceM8 staff membership is no longer active.');
      }
    },
    view: row => ({number:redact(row.generated_job_id,40) || '—',title:redact(row.job_name || row.job_description,100).split('\n')[0] || 'Service job', status:redact(row.status,40) || 'Unknown'}),
    async context(session,row,wants) {
      requireValidatedInstallation();
      const result = {sources:{'ServiceM8 job':basic(row,['generated_job_id','job_name','status','job_description'])},missing:[],images:[]};
      const categories = new Set();
      if (wants.history) ['notes','emails','texts'].forEach(x=>categories.add(x));
      if (wants.photos || wants.finance) categories.add('attachments');
      if (wants.finance) categories.add('payments');
      if (wants.scope || wants.finance) categories.add('materials');
      if (wants.readiness) ['schedule','allocations','checklist'].forEach(x=>categories.add(x));
      await Promise.all([...categories].map(async key => {
        try {
          let rows = await records(session,key);
          if (key==='schedule') rows=rows.filter(row=>String(row.activity_was_scheduled)==='1');
          result.sources['ServiceM8 '+key] = rows.slice(0,8).map(row=>basic(row,resources[key][2]));
          if (key==='attachments' && wants.photos) {
            result.images = await images(session,rows);
            if (!result.images.length) result.missing.push('Usable job photos');
            else if (result.images.length < rows.filter(item=>/^(jpe?g|png|webp)$/i.test(item.file_type ?? '')).length) result.missing.push('Some job photos were outside the analysis limit or unavailable');
          }
          if ((key==='schedule' || key==='allocations') && wants.readiness) {
            const ids=[...new Set(rows.map(x=>x.staff_uuid).filter(isUuid))].slice(0,8);
            const staff=await Promise.allSettled(ids.map(id=>json(session,'staff/'+id+'.json')));
            result.sources['ServiceM8 '+key+' assignees']=staff.filter(item=>item.status==='fulfilled').map(item=>basic(item.value,['first','last','first_name','last_name']));
            if (staff.some(item=>item.status==='rejected')) result.missing.push('Some assigned staff names');
          }
        } catch { result.missing.push('ServiceM8 '+key); }
      }));
      if (wants.customer && isUuid(row.company_uuid)) {
        try {
          const customer=await json(session,'company/'+row.company_uuid+'.json');
          if (customer.uuid!==row.company_uuid || !active(customer)) throw new Error();
          result.sources['ServiceM8 customer']=basic(customer,['name']);
        } catch { result.missing.push('ServiceM8 customer'); }
      }
      return result;
    },
    async diary(s,content) {
      requireValidatedInstallation();
      const response = await request(s,'diary.json',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({job_uuid:s.job,content})});
      if (response.status!==201) throw new Error('Diary creation not confirmed');
      const receipt = await response.json();
      if (!receipt.created || !isUuid(receipt.uuid)) throw new Error('Diary receipt unavailable');
      return receipt.uuid;
    },
  };
}
