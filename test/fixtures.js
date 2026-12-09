export const priceRows=[
  [8,'Ceiling fan replacement — first','Stand-alone','USD',185,'approved'],
  [52,'Ceiling fan — new location up to 10 ft','Stand-alone','USD',340,'approved'],
  ['FAN-HIGH','Ceiling fan replacement with high-ceiling access','Stand-alone','USD',420,'approved'],
  ['EX-110','Exterior fixture replacement','fixture','USD',185,'approved'],
  ['EX-115','Exterior LED fixture','each','USD',80,'draft'],
  ['IN-210','Interior fixture inspection','visit','USD',115,'approved'],
];

export function fictionalReply(question,context,wants) {
  if (wants.translation) return /buenos días/i.test(question)?'Good morning.':'Gracias por confirmar el horario. Nos vemos el martes.';
  if (wants.pricing) return '**Draft quote**\n\n- Replace the exterior fixtures within the agreed scope.\n- Confirm fixture finish, quantities and access before finalizing.\n- Excludes concealed wiring repairs.';
  if (wants.photos) return '**Fictional photo example**\n\nThe mock record describes a wall-mounted exterior light. Have a qualified electrician check mounting, weather protection and wiring in person.';
  if (/draft.*response|draft.*reply/i.test(question)) return '**Draft customer message**\n\nThanks for your message. We can arrange a weekday visit. Could you confirm a preferred time and fixture finish?';
  if (wants.knowledge && !context.sources['ServiceM8 job']) return '**Fictional readiness SOP**\n\nConfirm access, stock and schedule before assigning the job.';
  if (wants.readiness) return '**Readiness check**\n\n| Item | Status |\n| --- | --- |\n| Fixture finish | Confirm |\n| Site access | Confirm |\n\n- Confirm stock and scheduling before dispatch.';
  const job=context.sources['ServiceM8 job'];
  return job ? '**Job '+job.number+'**\n\n'+job.title+' is currently **'+job.status+'**.' : 'I can help with company procedures, internal drafts and translation.';
}
