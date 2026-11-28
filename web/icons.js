const paths = {
  back:'<path d="m12 19-7-7 7-7"/><path d="M5 12h14"/>',
  history:'<path d="M3 12a9 9 0 1 1 2.6 6.4M3 5v7h7m2-4v5l3 2"/>',
  new:'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8m-4-4h8"/>',
  settings:'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="var(--background)"/><circle cx="15" cy="17" r="2" fill="var(--background)"/>',
  sparkles:'<path d="M10 2l2.1 5.9L18 10l-5.9 2.1L10 18l-2.1-5.9L2 10l5.9-2.1L10 2Zm9 12 1 2.5 2 1-2 1L19 22l-1-3.5-2-1 2-1L19 14Z"/>',
  quote:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 13h8m-8 4h6"/>',
  photos:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  readiness:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2m-6 9 2 2 4-4"/>',
  reply:'<path d="M21 11.5a7.5 7.5 0 0 1-7.5 7.5H4l2-3a7.5 7.5 0 1 1 15-4.5Z"/><path d="M9 11h7m-7 3h4"/>',
  summary:'<path d="M5 5h14M5 10h14M5 15h14M5 20h8"/>',
  translate:'<path d="M3 5h12m-6-2v2m4 0c-1 5-4 8-9 10m2-7c2 4 4 6 8 8m.5 5 4-9 4 9m-6.5-3h5"/>',
  send:'<path d="M12 19V5m-6 6 6-6 6 6"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  repeat:'<path d="M20 7v5h-5M4 17v-5h5m-4-3a8 8 0 0 1 13-3l2 6M4 12l2 6a8 8 0 0 0 13-3"/>',
  diary:'<path d="M4 20V5a2 2 0 0 1 2-2h14v17H6a2 2 0 1 1 0-4h14M8 7h8m-8 4h6"/>',
};
export function icon(name) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  for (const [key,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.65','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'})) svg.setAttribute(key,value);
  svg.innerHTML=paths[name] ?? '';
  return svg;
}
