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

const notice = (message: string) => page(`<p role="alert" style="padding:24px">${message}</p>`);

function getBackendOrigin(value: string | undefined) {
  try {
    const url = new URL(value ?? '');
    if (url.protocol === 'https:' && url.href === url.origin + '/') return url;
  } catch {}
  return undefined;
}

export async function handler(event: ActionEvent) {
  const action = event.eventName?.toLowerCase();
  if (action !== 'jeff_ai_job' && action !== 'jeff_ai_company') return {};
  const job = action === 'jeff_ai_job' ? event.eventArgs?.jobUUID : null;
  const { accountUUID: account, staffUUID: staff, accessToken: oauth } = event.auth ?? {};
  if (!uuid.test(account ?? '') || !uuid.test(staff ?? '') || !oauth ||
      (action === 'jeff_ai_job' && !uuid.test(job ?? ''))) {
    return notice('ServiceM8 did not supply an authorized account or job. Reopen this add-on from ServiceM8.');
  }

  const url = getBackendOrigin(process.env.APP_ORIGIN);
  const key = process.env.LAUNCH_SECRET;
  if (!url || !key || key.length < 43) {
    return notice('The ServiceM8 add-on launch settings are incomplete. Contact your Jeff Electric administrator.');
  }

  try {
    const response = await fetch(new URL('/api/app?op=launch', url), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(9500),
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ account, staff, job, oauth }),
    });
    if (response.status === 401) {
      return notice('The backend requires separate sign-in and refused the ServiceM8 launch. Contact your Jeff Electric administrator.');
    }
    if (response.status === 403) {
      const failure = await response.json().catch(() => null);
      if (failure?.code === 'leadership_required') {
        return notice('Jeff Electric AI is available to authorized leadership accounts.');
      }
      return notice('The backend did not authorize this ServiceM8 launch. Contact your Jeff Electric administrator.');
    }
    if (response.status === 503) {
      return notice('The Jeff Electric AI backend is unavailable or its setup is incomplete. Contact your Jeff Electric administrator.');
    }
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
    return notice('Jeff Electric AI is temporarily unavailable. Close this window and try again.');
  }
}
