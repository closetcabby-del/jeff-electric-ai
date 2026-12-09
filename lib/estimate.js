import { mentionsMoney, needsCatalogKnowledge } from './ai.js';
import { redact } from './security.js';

function prose(value) {
  if (typeof value!=='string') return '';
  const text=redact(value,500).replace(/[\r\n<>\[\]`*#]/g,' ').trim();
  const asksForCatalog=needsCatalogKnowledge(text) &&
    (text.includes('?') || /\b(?:provide|supply|look up|enter|send|tell me|give me|confirm|find)\b/i.test(text));
  return mentionsMoney(text) || asksForCatalog ? '' : text;
}

export function renderEstimate(plan,entries) {
  const empty={content:'',quoteItems:[],reviewNotice:'',quoteOptions:[]};
  if (!Array.isArray(plan?.options) || plan.options.length>3) return empty;
  const approved=new Map(entries.map(item=>[item.sku,item]));
  const scenarios=[];
  for (const option of plan.options) {
    const skus=option?.skus;
    const when=prose(option?.when);
    if (!Array.isArray(skus) || !skus.length || skus.length>6 || new Set(skus).size!==skus.length || !when) return empty;
    const items=skus.map(sku=>approved.get(sku));
    if (items.some(item=>!item || /(?:add-on|custom quote)/i.test(item.unit) ||
      !/^\d{1,8}(\.\d{1,2})?$/.test(item.amount) || Number(item.amount)<=0)) return empty;
    const key=items.map(item=>item.sku).sort().join(',');
    if (scenarios.some(scenario=>scenario.key===key)) return empty;
    const cents=items.reduce((sum,item)=>sum+Math.round(Number(item.amount)*100),0);
    scenarios.push({key,items,cents,when});
  }
  const currencies=new Set(scenarios.flatMap(scenario=>scenario.items.map(item=>item.currency)));
  if (currencies.size>1) return empty;
  const [currency]=currencies;
  const format=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency,
    minimumFractionDigits:cents%100===0 ? 0 : 2}).format(cents/100);
  const lines=[];
  const depends=prose(plan.dependsOn);
  if (depends) lines.push(depends);
  const assumptions=prose(plan.assumptions);
  const changes=prose(plan.changesIf);
  const fixed=Number.isInteger(plan.recommendedIndex) && assumptions ? scenarios[plan.recommendedIndex] : undefined;
  const evidence=scenario=>scenario.items.map(item=>prose(item.name)+' (item '+item.sku+')').join(' + ');
  for (const [index,scenario] of scenarios.entries()) {
    if (scenarios.length===1 && fixed) continue;
    const label=scenarios.length>1 ? 'Option '+(index+1) : 'Draft estimate';
    const recommendation=scenario===fixed ? ' (Recommended)' : '';
    lines.push('**'+label+recommendation+' — '+format(scenario.cents)+'**\n'+scenario.when+'\n'+evidence(scenario)+'.');
  }
  if (scenarios.length>1) {
    const values=scenarios.map(scenario=>scenario.cents);
    const low=Math.min(...values);
    const high=Math.max(...values);
    if (low!==high) lines.push('**Estimated range** '+format(low)+'–'+format(high)+'.');
  }
  if (fixed) {
    lines.push('**Fixed draft estimate — '+format(fixed.cents)+'**\n'+fixed.when+'\n'+evidence(fixed)+
      '.\nAssumptions: '+assumptions+' Operations must confirm the scope and approve the quote before it is issued.');
  }
  if (changes) lines.push(changes);
  const question=prose(plan.question);
  const questionEnd=question.indexOf('?');
  if (!fixed && questionEnd>=0 && !needsCatalogKnowledge(question)) lines.push(question.slice(0,questionEnd+1));
  const quoteItems=fixed && currency==='USD'
    ? fixed.items.map(({sku,name,unit,amount})=>({sku,name,unit,amount})) : [];
  const reviewNotice=quoteItems.length
    ? ['Confirm these assumptions before creating the quote: '+assumptions,changes].filter(Boolean).join(' ') : '';
  const quoteOptions=currency==='USD' ? scenarios.map((scenario,index)=>({
    index,when:scenario.when,amount:scenario.cents/100,recommended:scenario===fixed,
    items:scenario.items.map(({sku,name,unit,amount})=>({sku,name,unit,amount})),
    notice:[scenario.when,scenario===fixed ? reviewNotice : changes].filter(Boolean).join(' '),
  })) : [];
  return {content:lines.join('\n\n'),quoteItems,reviewNotice,quoteOptions};
}
