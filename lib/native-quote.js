import { AppError, digest, isUuid } from './security.js';
import { billingNameKey as normalized } from './quotes.js';

const conflict = message => new AppError(409,message);
const isExtra = unit => ['Same-Visit Add-On','Conditional same-visit add-on'].includes(unit);
const money = value => {
  const amount = Number(value);
  if (value == null || String(value).trim()==='' || !Number.isFinite(amount)) throw conflict('Review this job’s billing amounts in ServiceM8 first.');
  return amount;
};

export async function nativeQuote(op,{s,job,data,store,knowledge,service,retention}) {
  if (!s.job || job?.status!=='Quote') throw conflict('Open a job with Quote status to create a ServiceM8 quote.');
  if (!isUuid(data.id) || !Number.isInteger(data.message)) throw new AppError(400,'Select a saved estimate.');
  const thread=await store.read(s,data.id,retention);
  const reply=thread.messages[data.message];
  if (reply?.role!=='assistant') throw conflict('Generate a fresh estimate to verify its prices first.');
  const hasOptions=Array.isArray(reply.quoteOptions) && reply.quoteOptions.length>0;
  const option=hasOptions && Number.isInteger(data.option) ? reply.quoteOptions.find(item=>item.index===data.option) : undefined;
  if (hasOptions && !option) throw conflict('Choose an estimate option first.');
  const saved=option ? option.items : reply.quoteItems;
  if (!Array.isArray(saved) || !saved.length) throw conflict('Generate a fresh estimate to verify its prices first.');
  const lookup=await knowledge.read(saved.map(item=>'SKU '+item.sku).join(', '),{pricing:true});
  const choices=saved.map(item=>{
    const live=lookup.prices.find(p=>p.sku===item.sku);
    if (!live || live.currency!=='USD' || Number(live.amount)!==Number(item.amount) || live.name!==item.name || live.unit!==item.unit)
      throw conflict('A price-book item changed or is unavailable. Generate a fresh estimate.');
    return {sku:live.sku,name:live.name,amount:money(live.amount),extra:isExtra(live.unit),single:/\s[-—–]\sfirst\b/i.test(live.name) || live.unit==='Lead Acquisition'};
  });
  const existing=await service.quoteBill(s);
  if (option) {
    const chosenNames=new Set(choices.map(item=>normalized(item.name)));
    const alternativeNames=new Set(reply.quoteOptions.flatMap(item=>item.items)
      .map(item=>normalized(item.name)).filter(name=>!chosenNames.has(name)));
    if (existing.some(item=>alternativeNames.has(normalized(item.name))))
      throw conflict('This job already has a billing line from another estimate option. Review Billing in ServiceM8 before switching options.');
  }
  const reviewKey=digest(JSON.stringify([data.id,data.message,option?.index ?? null,choices,existing]));
  if (op==='quoteReview') return {choices,existing,reviewKey,job:service.view(job).number,notice:option?.notice ?? reply.quoteNotice};
  if (data.confirmed!==true || !Array.isArray(data.lines) || !data.lines.length || data.lines.length>choices.length)
    throw new AppError(400,'Select the items to include and confirm the quote.');
  if (option && (data.lines.length!==choices.length || data.lines.some(line=>line?.quantity!==1)))
    throw new AppError(400,'The PDF must use all items and quantities from the selected option.');
  const seen=new Set();
  const selected=data.lines.map(({sku,quantity})=>{
    const item=choices.find(x=>x.sku===sku);
    if (!item || seen.has(sku) || !Number.isSafeInteger(quantity) || quantity<1 || quantity>999 || (item.single && quantity!==1))
      throw new AppError(400,'Check the selected items and quantities.');
    seen.add(sku);
    const hash=digest(JSON.stringify(['jeff-native-line',s.account,s.job,sku]));
    const uuid=hash.slice(0,8)+'-'+hash.slice(8,12)+'-5'+hash.slice(13,16)+'-a'+hash.slice(17,20)+'-'+hash.slice(20,32);
    return {...item,uuid,quantity};
  }).sort((a,b)=>a.sku.localeCompare(b.sku));
  const add=[];
  for (const item of selected) {
    const matches=existing.filter(x=>x.uuid===item.uuid || normalized(x.name)===normalized(item.name));
    if (!matches.length) add.push(item);
    else if (matches.length!==1 || normalized(matches[0].name)!==normalized(item.name) || matches[0].quantity!==item.quantity || matches[0].amount!==item.amount)
      throw conflict('A matching item already has different billing details. Review it in ServiceM8 before creating the quote.');
  }
  if (selected.every(x=>x.extra) && !existing.some(x=>!selected.some(item=>normalized(item.name)===normalized(x.name))))
    throw conflict('A same-visit extra needs a qualifying service on this job.');
  const expected=[...existing,...add.map(x=>({uuid:x.uuid,name:x.name,amount:x.amount,quantity:x.quantity}))].sort((a,b)=>a.uuid.localeCompare(b.uuid));
  const billDigest=rows=>digest(JSON.stringify(rows.map(x=>[x.uuid,normalized(x.name),x.quantity,x.amount])));
  const documentDigest=rows=>digest(JSON.stringify(rows));
  const target=documentDigest(expected);
  if (data.reviewKey!==reviewKey) throw conflict('The job’s billing changed. Reopen the quote review to see the latest items.');
  const lock=await store.startQuote(s,target);
  if (lock.already) return {created:true,job:s.job,already:true};
  let generating=false;
  try {
    for (const item of add) await service.addQuoteLine(s,item);
    const fresh=await service.job(s);
    const finalBill=await service.quoteBill(s);
    if (fresh.status!=='Quote' || billDigest(finalBill)!==billDigest(expected) || existing.some(row=>JSON.stringify(row)!==JSON.stringify(finalBill.find(x=>x.uuid===row.uuid))))
      throw conflict('The job changed. Review the billing lines in ServiceM8 before generating a quote.');
    await store.quoteStage(lock.id,'quote_writing','quote_generating');
    generating=true;
    await service.produceQuote(s);
    await store.quoteStage(lock.id,'quote_generating','quote_saved',documentDigest(finalBill));
    return {created:true,job:s.job};
  } catch (err) {
    // A network interruption after submission may mean the PDF was already filed.
    const known=err instanceof AppError && err.status===403;
    const next=generating && !known ? 'quote_uncertain' : 'quote_retry';
    await store.quoteStage(lock.id,generating?'quote_generating':'quote_writing',next);
    if (generating && known) {
      if (data.billingHandoff===true) return {created:false,billingReady:true,job:s.job,reason:err.message};
      throw new AppError(403,'Your billing items are saved. Open Billing on the ServiceM8 job to finish the quote.');
    }
    if (next==='quote_uncertain') throw conflict('Check the job diary before retrying. ServiceM8 may already have created this quote.');
    throw err;
  }
}

export function billingRows(rows,job) {
  if (!Array.isArray(rows)) throw new AppError(502,'ServiceM8 could not verify the job’s billing items.');
  return rows.filter(x=>String(x.active??1)==='1').map(x=>{
    if (!isUuid(x.uuid) || x.job_uuid?.toLowerCase()!==job || !x.name) throw conflict('Review the billing items in ServiceM8 first.');
    return {uuid:x.uuid.toLowerCase(),name:String(x.name),quantity:money(x.quantity),amount:money(x.price),
      ...(x.tax_rate_uuid?{tax:x.tax_rate_uuid}:{})};
  }).sort((a,b)=>a.uuid.localeCompare(b.uuid));
}
