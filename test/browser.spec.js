import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { after,before,test } from 'node:test';
import { chromium,devices } from 'playwright-core';
import { startDemo } from '../scripts/demo.js';

let demo,browser;
before(async()=>{
  demo=await startDemo();
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH==='bundled' ? undefined : process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage'],timeout:10000});
  await mkdir('test-output',{recursive:true});
});
after(async()=>{await browser?.close(); await demo?.close();});

test('desktop chat, one-tap quote, settings, confirmation and history',async()=>{
  const context=await browser.newContext({viewport:{width:1280,height:900},permissions:['clipboard-read','clipboard-write']});
  const page=await context.newPage();
  const exceptions=[];
  page.on('pageerror',error=>exceptions.push(error.message));
  await page.goto(demo.base+'/demo');
  await page.getByRole('heading',{name:'Replace exterior light fixtures'}).waitFor();
  assert.equal(await page.locator('#quick button').count(),6);
  await page.screenshot({path:'test-output/desktop.png'});
  await page.getByRole('button',{name:'Generate a quote'}).click();
  await page.getByText('$185 per fixture',{exact:true}).waitFor();
  await page.getByText(/This job is in Work Order status/).waitFor();
  const details=page.locator('.quote-details');
  assert.equal(await details.getAttribute('open'),null);
  await details.getByText('Quote details',{exact:true}).click();
  await details.getByText(/Price-book item EX-110/).waitFor();
  await page.getByRole('button',{name:'Copy',exact:true}).click();
  await page.getByRole('button',{name:'Copied',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'We estimate $185 per fixture to replace an outdoor light fixture.');
  await page.getByRole('button',{name:'Settings'}).click();
  const cap=page.getByLabel('Monthly app limit (USD, optional)');
  await cap.fill('');
  await page.getByLabel('Keep job diary notes read-only').uncheck();
  await page.getByRole('button',{name:'Save settings'}).click();
  await page.getByText('Settings saved.',{exact:true}).waitFor();
  assert.equal(await cap.inputValue(),'');
  assert.equal(await cap.getAttribute('placeholder'),'No app limit');
  await page.getByRole('button',{name:'Back to chat'}).click();
  await page.getByRole('button',{name:'Save to job diary'}).click();
  await page.getByRole('dialog').getByText(/Simulate saving to job 1042/).waitFor();
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.getByRole('dialog').waitFor({state:'hidden'});
  assert.equal(demo.diary.length,0);
  await page.getByRole('button',{name:'Save to job diary'}).click();
  await page.getByRole('button',{name:'Confirm',exact:true}).click();
  await page.getByText('Saved to the fictional job diary.').waitFor();
  await page.getByRole('button',{name:'New conversation'}).click();
  await page.getByRole('button',{name:'Conversation history'}).click();
  await page.getByRole('button',{name:/Prepare a draft quote/}).click();
  await page.getByText('$185 per fixture',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Regenerate'}).click();
  await page.getByText('$185 per fixture',{exact:true}).waitFor();
  assert.deepEqual(exceptions,[]);
  await context.close();
});

test('iPhone-sized touch viewport, dark mode, quick actions and persistent composer',async()=>{
  const {defaultBrowserType,...phone}=devices['iPhone 13'];
  const context=await browser.newContext({...phone,colorScheme:'dark'});
  const page=await context.newPage();
  await page.goto(demo.base+'/demo?as=AdminThree');
  await page.getByText('Connected to this job.').waitFor();
  const geometry=await page.evaluate(()=>{
    const grid=document.getElementById('quick');
    const footer=document.querySelector('footer');
    return {body:document.body.scrollWidth,width:innerWidth,columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,
      footer:footer.getBoundingClientRect().bottom,height:innerHeight,dark:matchMedia('(prefers-color-scheme: dark)').matches};
  });
  assert.equal(geometry.columns,2);
  assert.equal(geometry.width,geometry.body);
  assert.equal(geometry.height,geometry.footer);
  assert.equal(geometry.dark,true);
  await page.getByRole('button',{name:'Generate a quote'}).click();
  await page.getByText('$185 per fixture',{exact:true}).waitFor();
  assert.equal(await page.locator('.markdown table:visible').count(),0);
  assert.equal(await page.locator('.quote-details[open]').count(),0);
  await page.screenshot({path:'test-output/iphone-dark.png'});
  await page.getByRole('button',{name:'Translate message'}).click();
  await page.locator('#question').fill('Translate buenos días');
  await page.getByRole('button',{name:'Send message'}).click();
  await page.getByText('Good morning.').waitFor();
  await page.getByRole('button',{name:'Analyze job photos'}).click();
  await page.getByRole('button',{name:'Send message'}).click();
  await page.getByText('Fictional photo example').waitFor();
  await context.close();
});

test('standalone request cannot open job information',async()=>{
  const page=await browser.newPage();
  await page.goto(demo.base);
  await page.getByRole('alert').getByText('Open Jeff Electric AI from ServiceM8.').waitFor();
  assert.equal(await page.locator('#question').isDisabled(),true);
  assert.equal(await page.locator('#job').isVisible(),false);
  await page.close();
});

test('production-mode job view supports new staff and keeps denied views limited',async t=>{
  const runtime=await startDemo(0,{demo:false});
  t.after(()=>runtime.close());
  const context=await browser.newContext();
  t.after(()=>context.close());
  const page=await context.newPage();
  await page.goto(runtime.base+'/demo?as=NewEmployee');
  await page.getByRole('heading',{name:'Replace exterior light fixtures'}).waitFor();
  await page.getByText(/AI chat is disabled/).waitFor();
  assert.equal(await page.locator('#settings').isVisible(),false);
  assert.equal(await page.locator('#question').isDisabled(),true);
  await page.getByRole('button',{name:'Conversation history'}).click();
  await page.getByText('No conversations yet.').waitFor();

  await page.goto(runtime.base+'/demo?as=RestrictedEmployee');
  await page.getByRole('alert').getByText('ServiceM8 data is unavailable or access was denied.').waitFor();
  assert.equal(await page.locator('#job').isVisible(),false);
  assert.equal(await page.locator('#settings').isVisible(),false);
  assert.equal(await page.locator('#question').isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'Conversation history'}).isDisabled(),true);
});

test('a quote job reviews current prices before creating a native document and leaving Send to staff',async()=>{
  const page=await browser.newPage();
  await page.goto(demo.base+'/demo?job=2');
  await page.getByText('Connected to this job.').waitFor();
  await page.locator('#question').fill('Quote for SKU EX-110');
  await page.getByRole('button',{name:'Send message'}).click();
  await page.getByRole('button',{name:'Create ServiceM8 quote',exact:true}).click();
  await page.getByText('Subtotal before tax: $185.00',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Create quote',exact:true}).click();
  await page.getByText('Your quote is in the job diary.',{exact:true}).waitFor();
  assert.match(await page.getByRole('link',{name:'Review and send in ServiceM8'}).getAttribute('href'),/openjob\//);
  await page.close();
});

test('the PDF action appears after choosing an estimate option on a phone viewport',async t=>{
  const plan={
    dependsOn:'The location changes the work.',
    options:[{skus:['8'],when:'Replace an existing fan.'},{skus:['52'],when:'Install at a new spot.'},
      {skus:['FAN-HIGH'],when:'Replace an existing fan with high-ceiling access.'}],
    recommendedIndex:0,assumptions:'Existing wiring and box are usable.',changesIf:'New wiring changes the scope.',question:'',
  };
  const estimateDemo=await startDemo(0,{planEstimate:async()=>({plan,usage:{input_tokens:50,output_tokens:50}})});
  t.after(()=>estimateDemo.close());
  const {defaultBrowserType,...phone}=devices['iPhone 13'];
  const context=await browser.newContext(phone);
  t.after(()=>context.close());
  const page=await context.newPage();
  await page.goto(estimateDemo.base+'/demo?job=2');
  await page.locator('#question').fill('How much to install a fan? Show the options.');
  await page.getByRole('button',{name:'Send message'}).click();
  const alternative=page.getByRole('radio',{name:/Option 3/});
  await alternative.waitFor();
  const pdf=page.getByRole('button',{name:'Generate quote PDF',exact:true});
  assert.equal(await pdf.isVisible(),false);
  await alternative.check();
  await pdf.click();
  await page.getByRole('heading',{name:'Review quote PDF'}).waitFor();
  await page.getByText(/Subtotal before tax: \$420/).waitFor();
  await pdf.click();
  await page.getByText('Your quote is in the job diary.',{exact:true}).waitFor();
});
