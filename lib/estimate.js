import { mentionsMoney } from './ai.js';
import { redact } from './security.js';

function prose(value) {
  if (typeof value!=='string') return '';
  const text=redact(value,500).replace(/[\r\n<>\[\]`*#]/g,' ').trim();
  return mentionsMoney(text) ? '' : text;
}

export function renderEstimate(plan,entries) {
  if (!Array.isArray(plan?.options) || plan.options.length>2) return '';
  const approved=new Map(entries.map(item=>[item.sku,item]));
  const selected=new Map();
  const lines=[];
  const depends=prose(plan.dependsOn);
  if (depends) lines.push(depends);
  for (const option of plan.options) {
    const item=approved.get(option?.sku);
    const when=prose(option?.when);
    if (!item || selected.has(item.sku) || !when || /(?:add-on|custom quote)/i.test(item.unit)) return '';
    selected.set(item.sku,item);
  }
  const amounts=[...selected.values()];
  if (new Set(amounts.map(item=>item.currency)).size>1) return '';
  const format=(amount,currency)=>new Intl.NumberFormat('en-US',{style:'currency',currency,
    minimumFractionDigits:amount%1===0 ? 0 : 2}).format(amount);
  for (const [index,option] of plan.options.entries()) {
    const item=selected.get(option.sku);
    lines.push('**Option '+(index+1)+' — '+prose(item.name)+' — '+format(Number(item.amount),item.currency)+'**\n'+prose(option.when)+' (price-book item '+item.sku+').');
  }
  if (amounts.length===2) {
    const values=amounts.map(item=>Number(item.amount));
    const currency=amounts[0].currency;
    const low=Math.min(...values);
    const high=Math.max(...values);
    if (low!==high) lines.push('**Estimated range** '+format(low,currency)+'–'+format(high,currency)+'.');
  }
  const fixed=selected.get(plan.recommendedSku);
  const assumptions=prose(plan.assumptions);
  if (fixed && assumptions) {
    lines.push('**Fixed draft estimate — '+format(Number(fixed.amount),fixed.currency)+'**\n'+
      'Assumptions: '+assumptions+' Operations must confirm the scope and approve the quote before it is issued.');
  } else {
    const question=prose(plan.question);
    if (question) lines.push(question);
  }
  return lines.join('\n\n');
}
