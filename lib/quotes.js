import { serviceLine, scopeSentence } from './quote-wording.js';

// ServiceM8 stores typographic punctuation in billing names as ASCII.
export function billingNameKey(name) {
  return name.trim().toLowerCase().replaceAll('—','--').replaceAll('–','-')
    .replace(/[‘’]/g,"'").replace(/[“”]/g,'"');
}

const addOn = item => ['Same-Visit Add-On', 'Conditional same-visit add-on'].includes(item.unit);

function priceLine(item) {
  const amount = new Intl.NumberFormat('en-US', {
    style: 'currency', currency: item.currency, currencyDisplay: item.currency === 'USD' ? 'symbol' : 'code',
    minimumFractionDigits: Number(item.amount) % 1 === 0 ? 0 : 2,
  }).format(Number(item.amount));
  const unit = ['Stand-alone', 'Lead Acquisition'].includes(item.unit) || addOn(item) ? '' : ' per ' + item.unit;
  return serviceLine(item.name, '**' + amount + unit + '**', addOn(item), item.scope);
}

export function quoteSummary(prices) {
  const base = prices.filter(item => !addOn(item));
  const lines = base.map(priceLine);
  if (base.length === 1) lines.push(scopeSentence(base[0].scope));
  lines.push(...prices.filter(addOn).map(priceLine));
  return lines.filter(Boolean).join('\n\n');
}

export function quoteDetails(prices, range, missing) {
  const sections = prices.map(item => [
    '**' + item.name + '**',
    item.scope,
    item.exclusions,
    'Price-book item ' + item.sku + ' · row ' + item.row,
  ].filter(Boolean).join('\n\n'));
  if (range) sections.push(String(range));
  if (missing.length) sections.push('Unavailable: ' + missing.join(', '));
  return sections.join('\n\n');
}

// Render the earlier compact format from the prices saved with that reply, including any follow-up text.
function previousSummary(item) {
  const marker = '*Draft unit pricing.*';
  const end = item.content.indexOf('\n\n' + marker);
  if (end < 0 || !item.content.startsWith('**')) return item;
  const entries = item.content.slice(0,end).split('\n\n');
  const lines = [];
  for (const entry of entries) {
    const match = /^\*\*(\+?)([^*\n]+?)\*\* · (.+)$/.exec(entry);
    if (!match) {
      // A compact draft had at most one verbatim scope paragraph, also stored in its details.
      if (!lines.length || !item.quoteDetails.split('\n\n').includes(entry)) return item;
      continue;
    }
    const [, plus, savedPrice, name] = match;
    const price = plus ? savedPrice.replace(/ if needed on the same visit$/, '') : savedPrice;
    if (!/^(?:\$|[A-Z]{3}\s)[\d,]+(?:\.\d{2})?(?: per [^\n*]+)?$/.test(price)) return item;
    const sections = item.quoteDetails.split('\n\n');
    const index = sections.findIndex(section => section.startsWith('**') &&
      section.slice(2,-2).replace(/\s*[-—–]\s*same[- ]visit(?: add-on)?$/i,'') === name);
    const scope = index < 0 ? '' : sections[index+1];
    lines.push(serviceLine(name, '**' + price + '**', Boolean(plus), scope));
    if (!plus && entries.includes(scope)) lines.push(scopeSentence(scope));
  }
  return {...item, content:lines.filter(Boolean).join('\n\n') + item.content.slice(end + 2 + marker.length)};
}

// Older saved drafts stored the verified amounts in a Markdown table.
export function savedQuoteView(item) {
  if (item.quoteDetails) return previousSummary(item);
  const verifiedTable=item.content.startsWith('**Draft quote**') && item.content.includes('\n\n**Verified reference prices**\n\n| SKU |');
  if (!verifiedTable) {
    if (!item.quoteItems && /\b(?:draft quote|updated quote|price book)\b/i.test(item.content) && /\$\s*\d/.test(item.content))
      return {...item,needsPriceReview:true,content:'This earlier reply included pricing that was never verified. Generate a fresh quote to check the current price book.'};
    return item;
  }
  const header = '\n\n**Verified reference prices**\n\n| SKU | Item | Unit | Unit price | Range row |\n| --- | --- | --- | --- | --- |\n';
  const offset = item.content.lastIndexOf(header);
  if (offset < 0) return item;
  const block = item.content.slice(offset + header.length).split('\n\n')[0];
  const prices = [];
  for (const line of block.split('\n')) {
    const match = /^\| ([^|]+) \| ([^|]+) \| ([^|]+) \| ([A-Z]{3}) (\d+(?:\.\d{1,2})?) \| (\d+) \|$/.exec(line);
    if (!match) return item;
    const [, sku, name, unit, currency, amount, row] = match;
    prices.push({sku, name, unit, currency, amount, row});
  }
  return {...item, content: quoteSummary(prices), quoteDetails: item.content};
}
