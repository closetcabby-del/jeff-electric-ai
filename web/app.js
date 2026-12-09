import { billingNameKey, savedQuoteView } from '../lib/quotes.js';
import { icon } from './icons.js';
import { renderMarkdown } from './markdown.js';

const byId=id=>document.getElementById(id);
const node=(tag,text,css)=>{
  const element=document.createElement(tag);
  if (text) element.textContent=text;
  if (css) element.className=css;
  return element;
};
for (const item of document.querySelectorAll('[data-icon]')) item.append(icon(item.dataset.icon));
const quickActions=[
  ['quote','Generate a quote','Prepare a draft quote for this job using verified master price book entries.'],
  ['photos','Analyze job photos','Review the available job photos and describe visible observations and what needs on-site verification.'],
  ['readiness','Check job readiness','Check job readiness and list outstanding tasks, blockers and missing details.'],
  ['reply','Draft customer response','Draft a customer response based on the latest job communications.'],
  ['summary','Summarize job','Summarize this job, communications, schedule and key next steps.'],
  ['translate','Translate message','Translate this between English and Spanish: '],
];
const input=byId('question');
const messages=byId('messages');
const scroll=byId('scroll');
const panel=byId('panel');
const dialog=byId('dialog');
let token, current, selectedAction, busy=false, loaded=false, job, simulated=false, showPanel=false;
let nativeQuoteEnabled=false,nativeQuoteBlock;
let canManage=false, chatEnabled=false, diaryEnabled=false;

function error(message='') {
  byId('error').textContent=message;
  byId('error').hidden=!message;
}
function button(text,css,click,symbol) {
  const element=node('button',null,css);
  element.type='button';
  if (symbol) element.append(icon(symbol));
  element.append(document.createTextNode(text));
  element.addEventListener('click',click);
  return element;
}
async function api(op,data={},auth=token) {
  const response=await fetch('/api/app?op='+op,{method:'POST',headers:{
    'content-type':'application/json',...(auth?{authorization:'Bearer '+auth}:{}),
  },body:JSON.stringify(data)});
  if (!response.ok) {
    const failure=await response.json().catch(()=>({}));
    throw new Error(failure.error || 'The assistant is temporarily unavailable.');
  }
  return op==='chat' ? response : response.json();
}
function sync() {
  input.disabled=!loaded || !chatEnabled || busy;
  byId('send').disabled=input.disabled || !input.value.trim();
  byId('new').disabled=!loaded || !chatEnabled || busy;
  byId('history').disabled=!loaded || busy;
  byId('settings').hidden=!canManage;
  byId('settings').disabled=!canManage || busy;
  byId('quick').querySelectorAll('button').forEach(element=>element.disabled=busy);
}
function navigate(target) {
  showPanel=target;
  panel.hidden=!target;
  byId('chat').hidden=!!target;
  byId('composer-wrap').hidden=!!target;
  byId('back-label').textContent=target?'Back to chat':job?'Back to job':'Back';
  scroll.scrollTop=0;
}
function viewMessage(item,index,last) {
  const row=node('article',null,'message '+item.role);
  const bubble=node('div',null,'bubble');
  bubble.setAttribute('aria-label',item.role==='assistant'?'Jeff Electric AI':'You');
  if (item.role==='assistant') {
    bubble.classList.add('markdown');
    item=savedQuoteView(item);
    renderMarkdown(bubble,item.content);
    const replyBlocks=Array.from(bubble.children);
    let sourceArea=bubble;
    if (item.quoteDetails) {
      const details=node('details',null,'quote-details');
      details.append(node('summary','Quote details'));
      const body=node('div');
      renderMarkdown(body,item.quoteDetails);
      details.append(body);
      bubble.append(details);
      sourceArea=details;
    }
    if (item.citations?.length) {
      const sources=node('ul',null,'citations');
      for (const source of item.citations) {
        if (!/^https:\/\/(?:docs\.google\.com\/document\/d\/[\w-]+\/edit|docs\.google\.com\/spreadsheets\/d\/[\w-]+|drive\.google\.com\/file\/d\/[\w-]+\/view)$/.test(source.url)) continue;
        const entry=node('li');
        const link=node('a',source.label);
        Object.assign(link,{href:source.url,target:'_blank',rel:'noopener noreferrer'});
        entry.append(link);
        if (source.modified) entry.append(document.createTextNode(' · updated '+source.modified.slice(0,10)));
        sources.append(entry);
      }
      if (sources.childElementCount) sourceArea.append(sources);
    }
    const tools=node('div',null,'message-tools');
    tools.append(button('Copy','message-tool',async event=>{
      try {
        const target=event.currentTarget;
        const text=item.quoteDetails ? replyBlocks.map(block=>block.innerText).join('\n\n') : item.content;
        await navigator.clipboard.writeText(text);
        target.textContent='Copied';
      } catch { error('Clipboard access is unavailable. Select the response text to copy it.'); }
    },'copy'));
    if (last && item.pricing && !nativeQuoteEnabled && nativeQuoteBlock) {
      tools.append(node('p',nativeQuoteBlock,'quote-availability'));
    } else if (last && item.pricing && nativeQuoteEnabled && !item.quoteOptions?.length && !item.quoteItems?.length) {
      tools.append(node('p','A PDF needs a verified estimate option. Confirm the scope or ask for a specific price-book item.','quote-availability'));
    }
    if (nativeQuoteEnabled && item.quoteOptions?.length) {
      const choices=node('fieldset',null,'quote-options');
      choices.append(node('legend','Choose an estimate option'));
      let selection;
      const generate=button('Generate quote PDF','primary',()=>quoteReview(index,selection),'quote');
      generate.hidden=true;
      generate.disabled=true;
      for (const option of item.quoteOptions) {
        const radio=Object.assign(node('input'),{type:'radio',name:'quote-option-'+index,value:option.index});
        const label=node('label');
        const text='Option '+(option.index+1)+' · '+dollars(option.amount)+(option.recommended?' · Recommended':'');
        label.append(radio,node('span',text+' — '+option.when));
        choices.append(label);
        radio.addEventListener('change',()=>{
          if (!radio.checked) return;
          selection=option.index;
          generate.hidden=false;
          generate.disabled=false;
        });
      }
      tools.append(choices,generate);
    } else if (nativeQuoteEnabled && item.quoteItems?.length) {
      tools.append(button('Create ServiceM8 quote','secondary',()=>quoteReview(index),'quote'));
    }
    if (last && job && chatEnabled && !item.quoteItems && !item.quoteOptions?.length && (item.quoteDetails || item.needsPriceReview)) tools.append(button('Check current prices','secondary',()=>send(true),'quote'));
    if (last && chatEnabled) tools.append(button('Regenerate','message-tool',()=>send(true),'repeat'));
    if (job && diaryEnabled) tools.append(button('Save to job diary','message-tool',()=>saveDiary(index),'diary'));
    row.append(bubble,tools);
  } else row.append(bubble), bubble.textContent=item.content;
  return row;
}
function render() {
  const list=current?.messages ?? [];
  messages.replaceChildren(...list.map((item,index)=>viewMessage(item,index,index===list.length-1)));
}
function confirm(title,preview) {
  byId('dialog-title').textContent=title;
  byId('preview').textContent=preview;
  dialog.returnValue='cancel';
  dialog.showModal();
  return new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue==='confirm'),{once:true}));
}
async function withBusy(task) {
  if (busy) return;
  busy=true;
  sync();
  error();
  try { await task(); }
  catch (failure) { error(failure.message); }
  finally { busy=false; sync(); }
}
async function quoteReview(message,option) {
  return withBusy(async()=>{
    const id=current.id;
    const review=await api('quoteReview',{id,message,option});
    sectionTitle(option===undefined ? 'Create ServiceM8 quote' : 'Review quote PDF');
    const guided=option!==undefined;
    panel.append(node('p','Job #'+review.job+(guided
      ? '. Confirm the selected option. ServiceM8 will save the PDF to the job diary.'
      : '. Select the items to include. ServiceM8 will save the quote to the job diary.')));
    if (review.notice) panelMessage(review.notice);
    if (review.existing.length) {
      panel.append(node('h3','Already on the job'));
      for (const row of review.existing) panel.append(node('p',row.quantity+' × '+row.name+' at '+dollars(row.amount)));
    }
    const form=node('form');
    const entries=review.choices.map(item=>{
      const selected=Object.assign(node('input'),{type:'checkbox',checked:!item.extra});
      const label=node('label');
      label.append(selected,document.createTextNode(' '+item.name+' · '+dollars(item.amount)+(item.extra?' (optional)':'')));
      const quantity=Object.assign(node('input'),{type:'number',min:1,max:item.single?1:999,step:1,value:1,readOnly:item.single});
      quantity.setAttribute('aria-label','Quantity for '+item.name);
      if (guided) {
        selected.checked=true;
        form.append(node('p','1 × '+item.name+' · '+dollars(item.amount)));
      } else {
        form.append(label,quantity);
      }
      return {item,selected,quantity};
    });
    const submit=Object.assign(node('button',option===undefined ? 'Create quote' : 'Generate quote PDF','primary'),{type:'submit'});
    const feedback=node('p','','notice error');
    feedback.setAttribute('role','alert');
    feedback.hidden=true;
    const subtotal=node('p');
    subtotal.setAttribute('role','status');
    function updateSubtotal() {
      let sum=review.existing.reduce((total,line)=>total+line.quantity*line.amount,0);
      for (const {item,selected,quantity} of entries) {
        if (selected.checked && !review.existing.some(line=>billingNameKey(line.name)===billingNameKey(item.name)))
          sum+=quantity.valueAsNumber*item.amount;
      }
      subtotal.textContent=Number.isFinite(sum)?'Subtotal before tax: '+dollars(sum):'Enter a quantity.';
    }
    form.addEventListener('input',updateSubtotal);
    updateSubtotal();
    form.append(subtotal,submit,feedback);
    panel.append(form);
    form.addEventListener('submit',event=>{
      event.preventDefault();
      if (busy || submit.disabled) return;
      const lines=entries.filter(x=>x.selected.checked).map(x=>({sku:x.item.sku,quantity:x.quantity.valueAsNumber}));
      feedback.hidden=true;
      if (!lines.length) { feedback.textContent='Select at least one item.';feedback.hidden=false;return; }
      return withBusy(async()=>{
        submit.disabled=true;
        try {
          const result=await api('quoteCreate',{id,message,option,lines,reviewKey:review.reviewKey,confirmed:true,billingHandoff:true});
          sectionTitle('ServiceM8 quote');
          const finish=result.billingReady===true && result.created===false;
          panelMessage(finish?'Your billing items are saved. Open ServiceM8 to finish the quote.':
            result.already?'The quote is already in the job diary.':'Your quote is in the job diary.');
          const link=node('a',finish?'Finish quote in ServiceM8':'Review and send in ServiceM8','primary');
          const ios=/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
          link.href=ios?'com.servicem8://job/'+result.job+(finish?'/billing':'/diary'):'https://go.servicem8.com/openjob/'+result.job;
          link.target='_blank'; link.rel='noopener noreferrer';
          panel.append(link,node('p',finish?'In Billing, open Quote and save it to the diary. You can send it when you’re ready.':
            'Open the quote in the diary, check the total and recipient, then choose Email or SMS and tap Send.'));
          if (finish && result.reason) {
            const details=node('details');
            details.append(node('summary','Why finish in ServiceM8?'),node('p',result.reason));
            panel.append(details);
          }
        } catch (failure) { submit.disabled=false;feedback.textContent=failure.message;feedback.hidden=false; }
      });
    });
  });
}
const dollars=amount=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(amount);

async function saveDiary(message) {
  return withBusy(async()=>{
    const id=current.id;
    const proposed=await api('propose',{id,message});
    const title=(proposed.demo?'Simulate saving to job ':'Save to job ')+proposed.job+' diary?';
    if (!await confirm(title,proposed.content)) return;
    await api('commit',{id,message,proposal:proposed.proposal,confirmed:true});
    const notice=node('p',proposed.demo?'Saved to the fictional job diary.':'Saved to the ServiceM8 job diary.','notice');
    notice.setAttribute('role','status');
    messages.append(notice);
    scroll.scrollTop=scroll.scrollHeight;
  });
}
async function send(regenerate=false) {
  if (!loaded || !chatEnabled || busy) return;
  const question=input.value.trim();
  if (!regenerate && !question) return;
  return withBusy(async()=>{
    const prior=current;
    let partial='';
    if (regenerate) messages.lastElementChild?.remove();
    else {
      messages.append(viewMessage({role:'user',content:question}));
      input.value='';
    }
    const thinking=node('div','Working on your request…','bubble markdown');
    const loading=node('article',null,'message assistant');
    loading.append(thinking);
    messages.append(loading);
    scroll.scrollTop=scroll.scrollHeight;
    try {
      const response=await api('chat',{id:prior?.id,question,action:selectedAction,regenerate});
      const reader=response.body.getReader();
      const decoder=new TextDecoder();
      let buffer='', completed=false;
      try {
        for (;;) {
          const chunk=await reader.read();
          if (chunk.done) break;
          buffer+=decoder.decode(chunk.value,{stream:true});
          let boundary;
          while ((boundary=buffer.indexOf('\n\n'))!==-1) {
            const frame=buffer.slice(0,boundary);
            buffer=buffer.slice(boundary+2);
            if (!frame.startsWith('data: ')) continue;
            const event=JSON.parse(frame.slice(6));
            if (event.type==='error') throw new Error(event.message);
            if (event.type==='complete') {
              current=event.conversation;
              completed=true;
            }
            if (event.type==='delta') {
              const atBottom=scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight < 120;
              partial+=event.text;
              thinking.replaceChildren();
              renderMarkdown(thinking,partial);
              if (atBottom) scroll.scrollTop=scroll.scrollHeight;
            }
          }
        }
      } finally { reader.releaseLock(); }
      if (!completed) throw new Error('The response was interrupted. Try again.');
      selectedAction=undefined;
      render();
      scroll.scrollTop=scroll.scrollHeight;
    } catch (failure) {
      current=prior;
      render();
      if (!regenerate) input.value=question;
      scroll.scrollTop=scroll.scrollHeight;
      throw failure;
    }
  });
}
function showActions() {
  byId('quick').replaceChildren(...quickActions.filter(([key])=>job || key==='translate').map(([key,label,prompt])=>{
    const item=button('','',()=>{
      const draft=input.value.trim();
      selectedAction=key;
      if (key==='quote' && !draft) {
        input.value=prompt;
        return send();
      }
      if (key!=='quote' || !draft) input.value=prompt;
      input.focus();
      input.setSelectionRange(input.value.length,input.value.length);
      sync();
    });
    const symbol=node('span',null,'action-icon');
    symbol.append(icon(key));
    item.replaceChildren(symbol,node('span',label));
    return item;
  }));
}
function sectionTitle(text) {
  panel.replaceChildren(node('h2',text));
  navigate(true);
}
function panelMessage(message,alert=false) {
  const notice=node('p',message,'notice'+(alert?' error':''));
  notice.setAttribute('role',alert?'alert':'status');
  panel.append(notice);
}
async function history() {
  sectionTitle('Conversation history');
  try {
    const list=await api('history');
    if (!showPanel || panel.firstChild?.textContent!=='Conversation history') return;
    if (!list.length) panelMessage('No conversations yet.');
    for (const entry of list) {
      const row=node('div',null,'history-row');
      row.append(button(entry.title,'secondary',async()=>{
        try {
          current=await api('read',{id:entry.id});
          render();
          navigate(false);
        } catch (failure) { panelMessage(failure.message,true); }
      }),button('Delete','secondary',async()=>{
        if (!await confirm('Delete this conversation?',entry.title)) return;
        try {
          await api('remove',{id:entry.id});
          if (current?.id===entry.id) { current=undefined; render(); }
          await history();
        } catch (failure) { panelMessage(failure.message,true); }
      }));
      panel.append(row);
    }
  } catch (failure) { panelMessage(failure.message,true); }
}
async function showSettings() {
  if (!canManage) return;
  sectionTitle('Settings');
  try {
    const data=await api('settings');
    if (!showPanel || panel.firstChild?.textContent!=='Settings') return;
    const form=node('form');
    const select=node('select');
    data.models.forEach(model=>{const option=node('option',model); option.value=model; select.append(option);});
    select.value=data.settings.model;
    const field=(label,control)=>{
      const wrapper=node('label',label+' ');
      wrapper.append(control);
      form.append(wrapper);
    };
    const number=(value,min,max,step)=>{
      const field=node('input');
      Object.assign(field,{type:'number',value,min,max,step,required:true});
      return field;
    };
    const toggle=checked=>Object.assign(node('input'),{type:'checkbox',checked});
    const budget=number(data.settings.budget===null?'':data.settings.budget/1000000,0,100,.01);
    budget.required=false;
    budget.placeholder='No app limit';
    const retention=number(data.settings.retention,1,90,1);
    const readonly=toggle(data.settings.readonly);
    const disabled=toggle(data.settings.disabled);
    field('AI model',select);
    field('Monthly app limit (USD, optional)',budget);
    field('Conversation retention (days)',retention);
    field('Keep job diary notes read-only',readonly);
    field('Emergency disable',disabled);
    form.append(Object.assign(node('button','Save settings','primary'),{type:'submit'}));
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const submit=form.querySelector('button');
      submit.disabled=true;
      try {
        await api('saveSettings',{model:select.value,budget:budget.value===''?null:Math.round(budget.valueAsNumber*1000000),retention:retention.valueAsNumber,readonly:readonly.checked,disabled:disabled.checked});
        await bootstrap();
        await showSettings();
        panelMessage('Settings saved.');
      } catch (failure) { panelMessage(failure.message,true); }
      finally { submit.disabled=false; }
    });
    panel.append(form,node('h3','Organization administrators'),node('p',data.administrators.join(', ')),
      node('h3','Integrations'),
      node('p',data.demo?'Fictional testing environment':data.servicePermissionValidated?'ServiceM8 permission review recorded':'ServiceM8 permission review pending'),
      node('p',data.openai?'OpenAI configured':'OpenAI setup pending'),
      node('p',data.writeApproved?'Diary write approval configured':'Diary writes awaiting release approval'),
      node('h3','Company knowledge'),
      node('p',data.knowledge.priceBook?'Master price book configured':'Master price book setup pending'));
    if (data.knowledge.priceBookCheckedAt) panel.append(node('p','Published prices last checked '+new Date(data.knowledge.priceBookCheckedAt).toLocaleString()));
    if (data.knowledge.documents?.length) panel.append(node('p',data.knowledge.documents.join(', ')));
    panel.append(node('h3','AI usage this month'),
      node('p',data.usage.requests+' requests · '+data.usage.input_tokens+' input tokens · '+data.usage.output_tokens+' output tokens · $'+(Number(data.usage.micros)/1e6).toFixed(4)+' estimated or reserved'),
      node('h3','Audit log'));
    for (const entry of data.audit) {
      panel.append(node('p',new Date(entry.at).toLocaleString()+' · '+entry.staff+' · '+entry.event.replaceAll('_',' ')+(entry.ref?' · '+entry.ref:'')));
    }
  } catch (failure) { panelMessage(failure.message,true); }
}
async function bootstrap() {
  loaded=false;
  try {
    const data=await api('bootstrap');
    job=data.job;
    nativeQuoteEnabled=data.nativeQuoteEnabled;
    nativeQuoteBlock=data.nativeQuoteBlock;
    simulated=data.demo;
    chatEnabled=data.chatEnabled;
    diaryEnabled=data.diaryEnabled;
    byId('job').hidden=!job;
    if (job) {
      byId('job-number').textContent='Job #'+job.number;
      byId('job-title').textContent=job.title;
      byId('job-status').textContent=job.status;
    }
    byId('connection').textContent=job?'Connected to this job.':'Connected to ServiceM8.';
    byId('connection').classList.add('connected');
    byId('welcome-text').textContent=job?'I’ve reviewed the available job information. What would you like to do?':'What would you like to look up or draft?';
    byId('welcome').hidden=!chatEnabled;
    if (chatEnabled) showActions();
    render();
    loaded=true;
    error(chatEnabled?'':'AI chat is disabled. '+data.chatDisabledReason+' You can view available job details and your conversation history.');
  } catch (failure) {
    job=undefined;
    chatEnabled=false;
    diaryEnabled=false;
    current=undefined;
    byId('connection').textContent='Connection unavailable';
    byId('connection').classList.remove('connected');
    byId('welcome').hidden=true;
    byId('job').hidden=true;
    messages.replaceChildren();
    error(failure.message);
  }
  if (!showPanel) navigate(false);
  sync();
}
async function start() {
  const ticket=location.hash.slice(1);
  window.history.replaceState(null,'',location.pathname);
  try {
    if (!ticket) throw new Error('Open Jeff Electric AI from ServiceM8.');
    ({token,canManage}=await api('exchange',{ticket}));
    await bootstrap();
  } catch (failure) {
    byId('connection').textContent='Connection unavailable';
    error(failure.message);
  }
}
byId('composer').addEventListener('submit',event=>{event.preventDefault();send();});
input.addEventListener('input',sync);
input.addEventListener('keydown',event=>{
  if (event.key==='Enter' && !event.shiftKey && !event.isComposing && !navigator.maxTouchPoints) {
    event.preventDefault();
    send();
  }
});
byId('new').addEventListener('click',()=>{
  current=undefined;
  selectedAction=undefined;
  input.value='';
  error();
  render();
  navigate(false);
  sync();
  input.focus();
});
byId('back').addEventListener('click',()=>{
  if (showPanel) navigate(false);
  else if (window.parent!==window) window.parent.postMessage('jeff-ai-back','*');
  else if (!simulated) location.assign('https://go.servicem8.com/app/launch');
});
byId('history').addEventListener('click',history);
byId('settings').addEventListener('click',showSettings);
start();
