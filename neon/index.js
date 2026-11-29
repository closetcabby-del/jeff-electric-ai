import api from '../api/app.js';
import html from '../public/index.html' with { type: 'text' };
import css from '../public/app.css' with { type: 'text' };
import script from '../public/app.js' with { type: 'text' };
import icon from '../public/favicon.png';
import { createFetchHandler } from './http.js';

const page = { type: 'text/html; charset=utf-8', body: html };
const assets = new Map([
  ['/', page], ['/index.html', page],
  ['/app.css', { type: 'text/css; charset=utf-8', body: css }],
  ['/app.js', { type: 'text/javascript; charset=utf-8', body: script }],
  ['/favicon.png', { type: 'image/png', body: icon }],
]);

function restrictedApi(request, response) {
  // Without an override Neon injects the branch's default database owner.
  for (const name of ['DATABASE_URL', 'DATABASE_URL_UNPOOLED']) {
    const url = new URL(process.env[name]);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.username !== 'jeff_ai_app') {
      throw new Error('A restricted application database login is required.');
    }
  }
  return api(request, response);
}

export default { fetch: createFetchHandler(restrictedApi, assets) };
