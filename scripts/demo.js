import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { account, fictionalRuntime, jobs, launchSecret, leaders, newStaff, blockedStaff } from './fictional.js';

export async function startDemo(port=0,options) {
  const runtime=await fictionalRuntime(options);
  const assets=new Map([['/',['index.html','text/html']],['/app.js',['app.js','application/javascript']],['/app.css',['app.css','text/css']],['/favicon.png',['favicon.png','image/png']]]);
  const server=createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost');
    if (url.pathname==='/api/app') return runtime.app(req,res);
    if (url.pathname==='/demo') {
      const staff={...leaders,NewEmployee:newStaff,RestrictedEmployee:blockedStaff}[url.searchParams.get('as') ?? 'AdminOne'];
      const job=url.searchParams.get('job')==='company'?'':jobs[url.searchParams.get('job')==='2'?1:0];
      if (!staff) {res.writeHead(403).end();return;}
      const ticket=await runtime.store.ticket({account,staff,job,oauth:'test-oauth'});
      res.writeHead(302,{location:'/#'+ticket,'cache-control':'no-store'}).end();
      return;
    }
    const asset=assets.get(url.pathname);
    if (!asset) {res.writeHead(404).end();return;}
    res.writeHead(200,{'content-type':asset[1],'cache-control':'no-store',
      'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'"});
    res.end(await readFile(new URL('../public/'+asset[0],import.meta.url)));
  });
  await new Promise((resolve,reject)=>server.listen(port,'127.0.0.1',resolve).once('error',reject));
  return {base:'http://127.0.0.1:'+server.address().port,
    async close() { await new Promise(resolve=>server.close(resolve)); await runtime.db.close(); },
    ...runtime,launchSecret,
  };
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const demo=await startDemo(Number(process.env.DEMO_PORT ?? 4173));
  console.log('Fictional Jeff Electric AI: '+demo.base+'/demo');
}
