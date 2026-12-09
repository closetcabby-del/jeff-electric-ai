import { AppError, digest, equalSecret, isUuid, redact } from './security.js';
import { charge, route } from './ai.js';
import { renderEstimate } from './estimate.js';
import { quoteSummary, quoteDetails, savedQuoteView } from './quotes.js';
import { nativeQuote } from './native-quote.js';
import { commonPriceRequest, lightCount } from './knowledge.js';
import { modelReservation, models } from './store.js';

const tokenPattern=/^[A-Za-z0-9_-]{43}$/;
const actions=['quote','photos','readiness','reply','summary','translate'];
const bearer = req => req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : '';

async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new AppError(415,'Expected a JSON request.');
  if (req.body && typeof req.body==='object') {
    if (Buffer.byteLength(JSON.stringify(req.body))>16000) throw new AppError(413,'Request is too large.');
    if (Array.isArray(req.body)) throw new AppError(400,'Invalid request.');
    return req.body;
  }
  let content=typeof req.body==='string' ? req.body : '';
  if (!content) for await (const chunk of req) {
    content+=chunk.toString();
    if (Buffer.byteLength(content)>16000) throw new AppError(413,'Request is too large.');
  }
  if (Buffer.byteLength(content)>16000) throw new AppError(413,'Request is too large.');
  try {
    const value=JSON.parse(content);
    if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error();
    return value;
  } catch { throw new AppError(400,'Invalid request.'); }
}

function administrators(env) {
  try {
    // Keep the existing environment binding for release and rollback compatibility.
    const configured=JSON.parse(env.LEADERSHIP_JSON ?? '{}');
    if (!configured || typeof configured!=='object' || Array.isArray(configured)) return new Map();
    const entries=Object.entries(configured);
    if (entries.some(([label,id])=>!label.trim() || !isUuid(id))) return new Map();
    const map=new Map(entries.map(([label,id])=>[id.toLowerCase(),label]));
    return map.size===entries.length ? map : new Map();
  } catch { return new Map(); }
}

function checkSettings(data) {
  const validBudget = data.budget === null || (Number.isSafeInteger(data.budget) && data.budget >= 0 && data.budget <= 100_000_000);
  if (!models.includes(data.model) || !validBudget ||
      !Number.isInteger(data.retention) || data.retention<1 || data.retention>90 ||
      typeof data.disabled!=='boolean' || typeof data.readonly!=='boolean') throw new AppError(400,'Check the settings values.');
  return data;
}

export function makeApp({store,service,knowledge,ai,env,demo=false}) {
  const admins=administrators(env);
  if (!isUuid(env.SM8_ACCOUNT_UUID)) throw new Error('Missing account identity');
  const accountId=env.SM8_ACCOUNT_UUID.toLowerCase();
  const servicePermissionValidated = demo || env.SM8_PERMISSION_VALIDATED==='true';
  const writeApproved = demo || env.DIARY_WRITE_APPROVED==='true';
  const isDisabled = settings => settings.disabled || env.EMERGENCY_DISABLED==='true';
  const canWrite = settings => servicePermissionValidated && writeApproved && !settings.readonly && !isDisabled(settings);
  const chatBlock = (settings,session) => {
    if (!ai.configured) return new AppError(503,'The OpenAI connection is not configured.');
    if (settings.budget===0) return new AppError(429,'The monthly AI spending limit is $0.');
    if (session.job && !servicePermissionValidated) return new AppError(503,'ServiceM8 permissions have not been verified for job chat.');
    return null;
  };
  const isAccount = s => s.account===accountId;
  const canManage = s => admins.has(s.staff);

  return async function handler(req,res) {
    const op = new URL(req.url,'http://localhost').searchParams.get('op');
    const json=(status,data)=>{res.statusCode=status;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data));};
    const auth=bearer(req);
    res.setHeader('Cache-Control','private, no-store');
    let streaming=false;

    try {
      if (op==='purge' && req.method==='GET') {
        if (!equalSecret(auth,env.CRON_SECRET)) throw new AppError(403,'Access denied.');
        await store.purge();
        return json(200,{ok:true});
      }
      if (req.method!=='POST') throw new AppError(405,'Method unavailable.');
      if (op==='launch') {
        if (!equalSecret(auth,env.LAUNCH_SECRET)) throw new AppError(403,'Access denied.');
        const data=await body(req);
        const {account,staff,job,oauth}=data;
        if (!isUuid(account) || !isUuid(staff) || (job!==null && !isUuid(job)) ||
          typeof oauth!=='string' || !/^[\x21-\x7e]{1,2048}$/.test(oauth)) throw new AppError(400,'Invalid launch.');
        const s={account:account.toLowerCase(),staff:staff.toLowerCase(),job:job?.toLowerCase() ?? '',oauth};
        // The server-to-server launch authenticates the native event, including its staff and job.
        if (!isAccount(s)) throw new AppError(403,'Access denied.');
        await store.audit(s,'launch');
        return json(200,{ticket:await store.ticket(s)});
      }
      if (op==='exchange') {
        const {ticket}=await body(req);
        if (typeof ticket!=='string' || !tokenPattern.test(ticket)) throw new AppError(403,'Launch expired. Reopen Jeff Electric AI from ServiceM8.');
        const session=await store.exchange(ticket,accountId);
        if (!session) throw new AppError(403,'Launch expired. Reopen Jeff Electric AI from ServiceM8.');
        return json(200,{token:session.token,canManage:canManage(session)});
      }
      const s=tokenPattern.test(auth) ? await store.session(auth) : undefined;
      if (!s || !isAccount(s)) throw new AppError(403,'Session unavailable. Reopen Jeff Electric AI from ServiceM8.');
      if (op==='settings' || op==='saveSettings') {
        if (!canManage(s)) throw new AppError(403,'Organization settings are restricted to authorized administrators.');
        await service.requireActiveStaff(s);
      }
      const settings=await store.settings(s.account);
      if (op==='settings') {
        const usage=await store.usage(s.account);
        const audit=(await store.auditList(s)).map(row=>({...row,staff:admins.get(row.staff) ?? 'Staff member'}));
        return json(200,{settings,usage,audit,models,administrators:[...admins.values()],knowledge:knowledge.getStatus ? await knowledge.getStatus() : knowledge.status,
          openai:ai.configured,writeApproved,demo,servicePermissionValidated});
      }
      if (op==='saveSettings') {
        const value=checkSettings(await body(req));
        await store.audit(s,'settings_save_requested');
        await store.saveSettings(s.account,value);
        await store.audit(s,'settings_saved');
        return json(200,{ok:true});
      }
      if (isDisabled(settings)) throw new AppError(503,'Jeff Electric AI is disabled. Settings remain available.');
      const unavailableChat=chatBlock(settings,s);
      if (op==='chat' && unavailableChat) throw unavailableChat;
      if ((op==='propose' || op==='commit') && (!s.job || !canWrite(settings))) {
        throw new AppError(403,'Saving to the job diary is disabled.');
      }
      const data=await body(req);
      const job=s.job ? await service.job(s) : null;
      if (!s.job) await service.requireActiveStaff(s);
      if (op==='bootstrap') {
        const nativeQuoteBlock=!job ? 'Open Jeff Electric AI from the ServiceM8 job card to create a PDF.'
          : job.status!=='Quote' ? 'This job is in '+job.status+' status. ServiceM8 PDFs can be created from jobs in Quote status.'
          : settings.quote_writes!==true || !servicePermissionValidated
            ? 'Quote PDFs are disabled for this installation. Ask Operations to check the ServiceM8 quote permissions.'
            : null;
        return json(200,{nativeQuoteEnabled:!nativeQuoteBlock,nativeQuoteBlock,
          job:job ? service.view(job) : null,demo,chatEnabled:!unavailableChat,
          chatDisabledReason:unavailableChat?.message ?? null,diaryEnabled:!!job && canWrite(settings),
        });
      }
      if (op==='quoteReview' || op==='quoteCreate') {
        const auditEvent=op==='quoteReview' ? 'quote_review' : 'quote_create';
        try {
          if (!settings.quote_writes || !servicePermissionValidated || !s.job) throw new AppError(403,'Native quote creation is unavailable for this job.');
          const result=await nativeQuote(op,{s,job,data,store,knowledge,service,retention:settings.retention});
          await store.audit(s,auditEvent+(result.billingReady?'_handed_off':'_completed')).catch(()=>{});
          return json(200,result);
        } catch (error) {
          await store.audit(s,auditEvent+'_failed_'+(error instanceof AppError ? error.status : 500)).catch(()=>{});
          throw error;
        }
      }
      if (op==='history') return json(200,await store.list(s,settings.retention));
      if (['read','remove','propose','commit'].includes(op) && !isUuid(data.id)) throw new AppError(400,'Select a conversation first.');
      if (op==='read') return json(200,await store.read(s,data.id,settings.retention));
      if (op==='remove') {
        if (!await store.remove(s,data.id)) throw new AppError(404,'Conversation unavailable.');
        await store.audit(s,'conversation_deleted',data.id);
        return json(200,{ok:true});
      }

      if (op==='propose' || op==='commit') {
        const conv=await store.read(s,data.id,settings.retention);
        const reply=conv.messages[data.message];
        if (!Number.isInteger(data.message) || reply?.role!=='assistant') throw new AppError(400,'Choose an assistant response.');
        const content=redact(savedQuoteView(reply).content,1000).trim();
        if (!content) throw new AppError(400,'This response has no text to save.');
        const fingerprint=digest(content);
        if (op==='propose') {
          const proposal=await store.propose(s,fingerprint);
          await store.audit(s,'diary_proposed',proposal);
          return json(200,{proposal,content,job:service.view(job).number,demo});
        }
        if (data.confirmed!==true || !isUuid(data.proposal) || !await store.claim(s,data.proposal,fingerprint)) throw new AppError(409,'This confirmation expired or was already used.');
        try {
          const current=await store.settings(s.account);
          if (!canWrite(current)) throw new Error();
          await store.audit(s,'diary_requested',data.proposal);
          const receipt=await service.diary(s,content);
          await store.finish(data.proposal,'saved',receipt);
          await store.audit(s,'diary_saved',receipt);
          return json(200,{receipt,demo});
        } catch {
          await store.finish(data.proposal,'unknown',null);
          await store.audit(s,'diary_needs_review',data.proposal);
          throw new AppError(502,'Diary outcome could not be confirmed. Review the job diary before taking further action.');
        }
      }

      if (op!=='chat') throw new AppError(404,'Request unavailable.');
      if (data.id && !isUuid(data.id)) throw new AppError(400,'Invalid conversation.');
      const conv=data.id ? await store.read(s,data.id,settings.retention) : null;
      if (data.regenerate && (!conv || conv.messages.at(-1)?.role!=='assistant')) throw new AppError(400,'There is no response to regenerate.');
      const prior=conv?.messages ?? [];
      const request=data.regenerate ? prior.at(-2) : {role:'user',content:typeof data.question==='string' ? data.question.trim() : '',action:data.action};
      if (!request?.content || request.content.length>4000 || (request.action && !actions.includes(request.action))) throw new AppError(400,'Enter a message of up to 4,000 characters.');
      const question=redact(request.content,4000);
      const history=data.regenerate ? prior.slice(0,-2) : prior;
      const previous=history.filter(item=>item.role==='user').at(-1)?.content;
      const last=history.at(-1);
      const quoteThread=!!(last?.quoteDetails || last?.pricing || history.at(-2)?.action==='quote' || (last?.role==='assistant' && /\b(?:draft quote|updated estimate|price book)\b/i.test(last.content)));
      const serviceRequest=!request.action || request.action==='quote' ? commonPriceRequest(question,last?.priceGuide ?? previous) : null;
      const wants=route(question,request.action ?? (serviceRequest ? 'quote' : undefined),previous,quoteThread);
      const reservedMicros=modelReservation(settings.model);
      const period=await store.reserve(s,reservedMicros);
      await store.audit(s,'chat_requested',conv?.id);
      const jobData=job && !wants.translation ? await service.context(s,job,wants) : {sources:{},missing:[],images:[]};
      const hints=wants.pricing ? [job?.job_name,job?.job_description,previous,
        ...(jobData.sources['ServiceM8 emails'] ?? []).filter(email=>!/^out/i.test(email.direction ?? ''))
          .slice(0,3).map(email=>email.body_text || email.text_body || email.message || email.body || email.subject)] : [];
      const unsure=/^\s*(?:i (?:do not|don['’]t) know|not sure|unsure|no idea)[.!?\s]*$/i.test(question);
      const openEstimate=wants.pricing && typeof ai.planEstimate==='function' &&
        !/\b(?:sku|id|item)[ #:-]+[a-z0-9-]*\d[a-z0-9-]*\b/i.test(question) &&
        !/^(?:please\s+)?(?:also\s+)?(?:add|include|plus)\b/i.test(question) &&
        (wants.quickQuote || /\b(?:range|ballpark|assum\w*|fixed|options?|what would you quote)\b/i.test(question));
      const selected=wants.quickQuote && !openEstimate ? serviceRequest : null;
      const lookups=selected?.sku ? [selected.sku] : selected?.options;
      const lookup=lookups ? lookups.map(sku=>'Price item '+sku).join(' ')
        : selected?.clarification ? question
        : [question,...hints.map(value=>redact(value,1200))].join(' ');
      const jobScope=[job?.job_name,job?.job_description].map(value=>redact(value,600)).filter(Boolean);
      const recentRequests=history.filter(item=>item.role==='user').slice(-3).map(item=>item.content);
      const company=await knowledge.read(openEstimate ? [question,...jobScope].join(' ') : lookup,{...wants,estimate:openEstimate});
      const estimateEntries=openEstimate ? company.prices.splice(0) : [];
      const bookSource=company.sources['Google Drive master price book'];
      const referenceOptions=selected?.options ? quoteSummary(company.prices) : '';
      if (selected?.clarification) company.prices=[];
      const count=wants.pricing ? lightCount(question) : null;
      let quoteNotice=company.missing.includes('Current Google Drive master price book') ? '' : selected?.clarification ?? '';
      if (quoteNotice && referenceOptions) quoteNotice='Here are the published options. Choose the one that fits the job before making a draft.\n\n'+referenceOptions+'\n\n'+quoteNotice;
      if (!openEstimate && count!==null && !company.prices.some(p=>lightCount(p.name)===count && !/add-on/i.test(p.unit))) {
        company.prices=company.prices.filter(p=>!/\b(wafer|recessed|can light|downlight)/i.test(p.name));
        quoteNotice='I couldn’t verify a price for '+count+' recessed '+(count===1?'light':'lights')+' in our price book. '+(count===1?'That light is':'Those lights are')+' excluded from the estimate.';
      }
      if (!quoteNotice && quoteThread && wants.pricing && /^(?:please\s+)?(?:also\s+)?(?:add|include|plus)\b/i.test(question) && !/^(?:please\s+)?(?:also\s+)?(?:add|include)\s+(?:it|that|them|those|these|the same)\b/i.test(question)) {
        const added=await knowledge.read(question,{pricing:true});
        if (!added.prices.length) quoteNotice='I couldn’t verify a price for the additional work in our price book. It is excluded from this estimate.';
      }
      const sources={...jobData.sources,...company.sources};
      const pricing=company.sources['Google Drive master price book'];
      if (pricing) sources['Google Drive master price book']={reference:pricing.reference,
        entries:company.prices.map(({sku,name,unit,scope,exclusions})=>({sku,name,unit,scope,exclusions}))};
      const context={sources,missing:[...jobData.missing,...company.missing],images:jobData.images};
      res.statusCode=200;
      res.setHeader('Content-Type','text/event-stream; charset=utf-8');
      res.setHeader('X-Accel-Buffering','no');
      res.flushHeaders();
      streaming=true;
      const emit=(type,payload)=>res.write('data: '+JSON.stringify({type,...payload})+'\n\n');
      emit('status',{});
      const hasPrice=wants.pricing && company.prices.length>0;
      const bookUnavailable=wants.pricing && company.missing.includes('Current Google Drive master price book');
      const direct=!!quoteNotice || openEstimate || (wants.quickQuote && (hasPrice || bookUnavailable));
      let result={content:'',usage:{input_tokens:0,output_tokens:0}};
      try {
        if (openEstimate) {
          const {plan,usage}=await ai.planEstimate({model:settings.model,question,recentRequests,jobScope,entries:estimateEntries});
          result={...renderEstimate(unsure && plan ? {...plan,question:''} : plan,estimateEntries),usage};
        } else if (!direct) result=await ai.stream({model:settings.model,question,history,context,wants,emit});
      } catch (error) {
        await store.audit(s,'chat_failed',conv?.id);
        throw error;
      }
      const spent=charge(settings.model,result.usage);
      await store.settle(s.account,period,spent.actual,spent.input,spent.output,reservedMicros);
      const missing=context.missing.length ? '\n\n**Unavailable or incomplete:** '+context.missing.join('; ')+'.' : '';
      const citations=Object.entries(company.sources)
        .filter(([name,source])=>name.startsWith('Google Drive / ') && /^https:\/\/(?:docs\.google\.com\/document\/d\/[\w-]+\/edit|drive\.google\.com\/file\/d\/[\w-]+\/view)$/.test(source.reference))
        .map(([name,source])=>({label:name.slice('Google Drive / '.length).slice(0,120),url:source.reference,modified:source.modified}));
      if (pricing && /^https:\/\/(?:drive\.google\.com\/file\/d\/[\w-]+\/view|docs\.google\.com\/spreadsheets\/d\/[\w-]+)$/.test(pricing.reference)) {
        citations.unshift({label:'Master price book',url:pricing.reference});
      }
      const response={role:'assistant',content:redact(result.content,12000),citations};
      if (wants.pricing) response.pricing=true;
      if (hasPrice) {
        response.quoteItems=company.prices.map(({sku,name,unit,amount})=>({sku,name,unit,amount}));
        response.content=[quoteSummary(company.prices),response.content].filter(Boolean).join('\n\n');
        response.quoteDetails=quoteDetails(company.prices,pricing?.range,context.missing);
      } else if (openEstimate) {
        const guidance=result.content || (unsure
          ? 'That’s okay. Operations can confirm the site details before setting a fixed price.'
          : 'What are we working on? A short description of what you can see is enough.');
        const limitation=!estimateEntries.length ? 'I couldn’t verify pricing from the price book for this request.' : '';
        response.content=[limitation,guidance].filter(Boolean).join('\n\n');
        if (bookSource) response.quoteDetails='Source: '+bookSource.range;
        if (result.quoteOptions?.length) response.quoteOptions=result.quoteOptions;
        if (result.quoteItems?.length) {
          response.quoteItems=result.quoteItems;
          response.quoteNotice=result.reviewNotice;
        }
      } else if (wants.pricing) {
        const status=bookUnavailable ? 'I can’t check the price book right now, so I can’t give you a reliable estimate yet.' : 'I couldn’t find a price for this work in our price book.';
        response.content=[status,response.content].filter(Boolean).join('\n\n');
      } else response.content+=missing;
      if (quoteNotice) {
        if (selected?.followup) response.priceGuide=selected.followup;
        response.quoteNotice=quoteNotice;
        response.content=hasPrice ? response.content+'\n\n'+quoteNotice : quoteNotice;
      }
      const messages=[...history,{...request,content:question},response].slice(-60);
      const saved=await store.save(s,conv,question.slice(0,72),messages);
      await store.audit(s,'chat_completed',saved.id);
      emit('complete',{conversation:saved});
      res.end();
    } catch (error) {
      const status=error instanceof AppError ? error.status : 500;
      const message=error instanceof AppError ? error.message : 'Jeff Electric AI could not complete the request. Try again.';
      if (streaming) {
        res.end('data: '+JSON.stringify({type:'error',message})+'\n\n');
      } else json(status,{error:message});
    }
  };
}
