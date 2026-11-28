type ActionEvent = {
  eventName?: string;
  eventArgs?: { jobUUID?: string };
  auth?: { accountUUID?: string; staffUUID?: string; accessToken?: string };
};

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const page = (content: string) => ({ eventResponse: `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer"><title>Jeff Electric AI</title>
</head><body style="margin:0;font:16px system-ui">${content}</body></html>` });

export async function handler(event: ActionEvent) {
  const action = event.eventName?.toLowerCase();
  if (action !== 'jeff_ai_job' && action !== 'jeff_ai_company') return {};
  const job = action === 'jeff_ai_job' ? event.eventArgs?.jobUUID : null;
  const { accountUUID: account, staffUUID: staff, accessToken: oauth } = event.auth ?? {};
  if (!uuid.test(account ?? '') || !uuid.test(staff ?? '') || !oauth ||
      (action === 'jeff_ai_job' && !uuid.test(job ?? ''))) {
    return page('<p style="padding:24px">Open Jeff Electric AI from an authorized ServiceM8 account or job.</p>');
  }

  try {
    const url = new URL(process.env.APP_ORIGIN ?? '');
    if (url.protocol !== 'https:' || url.href !== url.origin + '/') throw new Error();
    const key = process.env.LAUNCH_SECRET;
    if (!key || key.length < 43) throw new Error();
    const response = await fetch(new URL('/api/app?op=launch', url), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(9500),
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ account, staff, job, oauth }),
    });
    if (response.status === 403) return page('<p style="padding:24px">Jeff Electric AI is available to authorized leadership accounts.</p>');
    if (!response.ok) throw new Error();
    const { ticket } = await response.json();
    if (typeof ticket !== 'string' || !/^[a-zA-Z0-9_-]{43}$/.test(ticket)) throw new Error();
    return page(`<iframe title="Jeff Electric AI" id="app" referrerpolicy="no-referrer" src="${url.origin}/#${ticket}" style="display:block;width:100%;height:100vh;border:0"></iframe>
<script src="https://platform.servicem8.com/sdk/1.0/sdk.js"></script>
<script>
const bridge = window.SMClient?.init();
const frame = document.getElementById('app');
bridge?.resizeWindow(900,800)?.catch(()=>{});
window.addEventListener('message', event => {
  if (event.source !== frame.contentWindow || event.origin !== ${JSON.stringify(url.origin)}) return;
  if (event.data === 'jeff-ai-back') bridge?.closeWindow();
});
</script>`);
  } catch {
    return page('<p style="padding:24px">Jeff Electric AI is temporarily unavailable. Close this window and try again.</p>');
  }
}
