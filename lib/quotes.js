const addOn = item => ['Same-Visit Add-On', 'Conditional same-visit add-on'].includes(item.unit);

function priceLine(item) {
  const amount = new Intl.NumberFormat('en-US', {
    style: 'currency', currency: item.currency, currencyDisplay: item.currency === 'USD' ? 'symbol' : 'code',
    minimumFractionDigits: Number(item.amount) % 1 === 0 ? 0 : 2,
  }).format(Number(item.amount));
  const name = item.name.replace(/\s*[-—–]\s*same[- ]visit(?: add-on)?$/i, '');
  if (addOn(item)) return '**+' + amount + ' if needed on the same visit** · ' + name;
  const unit = ['Stand-alone', 'Lead Acquisition'].includes(item.unit) ? '' : ' per ' + item.unit;
  return '**' + amount + unit + '** · ' + name;
}

export function quoteSummary(prices) {
  const base = prices.filter(item => !addOn(item));
  const lines = base.map(priceLine);
  if (base.length === 1 && base[0].scope && base[0].scope.length <= 150) lines.push(base[0].scope);
  lines.push(...prices.filter(addOn).map(priceLine));
  return lines.join('\n\n') + '\n\n*Draft unit pricing.*';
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

// Older saved drafts stored the verified amounts in a Markdown table.
export function savedQuoteView(item) {
  if (item.quoteDetails || !item.content.startsWith('**Draft quote**')) return item;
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
