import { marked } from 'marked';

function inline(parent,tokens) {
  for (const token of tokens ?? []) {
    const tag={strong:'strong',em:'em',del:'s',codespan:'code',br:'br'}[token.type];
    if (tag) {
      const element=document.createElement(tag);
      if (token.tokens) inline(element,token.tokens);
      else element.textContent=token.text ?? '';
      parent.append(element);
    } else {
      parent.append(document.createTextNode(token.text ?? token.raw ?? ''));
    }
  }
}
function block(parent,tokens) {
  for (const token of tokens) {
    if (token.type==='space') continue;
    if (token.type==='table') {
      const wrap=document.createElement('div');
      wrap.className='table-scroll';
      wrap.tabIndex=0;
      const table=document.createElement('table');
      const header=table.createTHead().insertRow();
      for (const cell of token.header) {
        const th=document.createElement('th');
        th.scope='col';
        inline(th,cell.tokens);
        header.append(th);
      }
      const tbody=table.createTBody();
      for (const row of token.rows) {
        const tr=tbody.insertRow();
        for (const cell of row) inline(tr.insertCell(),cell.tokens);
      }
      wrap.append(table);
      parent.append(wrap);
    } else if (token.type==='list') {
      const list=document.createElement(token.ordered?'ol':'ul');
      if (token.ordered) list.start=Number(token.start)||1;
      for (const item of token.items) {
        const li=document.createElement('li');
        block(li,item.tokens);
        list.append(li);
      }
      parent.append(list);
    } else {
      const tag={heading:'h3',code:'pre',blockquote:'blockquote',hr:'hr'}[token.type] ?? 'p';
      const element=document.createElement(tag);
      if (token.type==='blockquote') block(element,token.tokens ?? []);
      else if (token.tokens) inline(element,token.tokens);
      else element.textContent=token.text ?? token.raw ?? '';
      parent.append(element);
    }
  }
}
export function renderMarkdown(element,text) {
  try { block(element,marked.lexer(text,{gfm:true})); }
  catch { element.textContent=text; }
}
