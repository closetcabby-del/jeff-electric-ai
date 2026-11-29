// Editorial descriptions identify the work. Prices, units and eligibility come from the current item.
const services = new Map(Object.entries({
  'standard electrical diagnostic - first hour': 'have an electrician troubleshoot one issue for up to an hour',
  'extended troubleshooting - each additional 30 minutes': 'spend another 30 minutes troubleshooting after the first hour',
  'service-upgrade assessment + load calculation': 'assess your electrical service and calculate how much power you need',
  'standard switch or receptacle replacement': 'replace one standard light switch or outlet',
  'standard device': 'replace another standard switch or outlet',
  'gfci receptacle replacement': 'replace one ground-fault (GFCI) outlet',
  'gfci': 'replace another ground-fault (GFCI) outlet',
  'ceiling fan replacement': 'replace your ceiling fan',
  'ceiling fan': 'replace another ceiling fan',
  'interior fixture replacement': 'replace an indoor light fixture',
  'interior fixture': 'replace another indoor light fixture',
  'exterior fixture replacement': 'replace an outdoor light fixture',
  'exterior fixture': 'replace another outdoor light fixture',
  'four-wafer lighting package': 'install four low-profile recessed lights',
  'six-wafer lighting package': 'install six low-profile recessed lights',
  'eight-wafer lighting package': 'install eight low-profile recessed lights',
  'additional wafer': 'install another recessed light in the same area on the same switch',
  'chandelier replacement — up to 9 ft': 'replace a chandelier on a ceiling up to 9 feet high',
  'chandelier replacement — 10 to 16 ft': 'replace a chandelier on a ceiling 10 to 16 feet high',
  '100/125a panel replacement': 'replace a 100- or 125-amp electrical panel',
  '150a panel replacement': 'replace a 150-amp electrical panel',
  '200a panel replacement': 'replace a 200-amp electrical panel',
  '100/150a overhead service rebuild': 'rebuild a 100- or 150-amp overhead electrical service',
  '200a overhead service upgrade': 'upgrade an overhead electrical service to 200 amps',
  '200a underground service upgrade': 'upgrade an underground electrical service to 200 amps',
  'meter socket or meter-main replacement': 'replace the meter socket or combined meter and main breaker',
  'service mast, riser and weatherhead replacement': 'replace the mast, riser and weatherhead where the overhead power line enters the building',
  '60a attached-building subpanel': 'install a 60-amp subpanel in an attached building',
  '100a attached-building subpanel': 'install a 100-amp subpanel in an attached building',
  'existing subpanel replacement': 'replace an existing electrical subpanel',
  '30–60a dedicated equipment circuit': 'install a dedicated 30- to 60-amp circuit for your equipment',
  'whole-home surge + grounding/bonding upgrade': 'install whole-home surge protection and upgrade the grounding and bonding',
  '30a generator inlet + listed interlock': 'install a 30-amp generator inlet and a matching panel interlock',
  '50a generator inlet + listed interlock': 'install a 50-amp generator inlet and a matching panel interlock',
  'manual transfer switch / critical-load panel': 'set up a manual generator transfer system for selected circuits',
  'level 2 ev charger — panel adjacent': 'install a Level 2 electric vehicle charger next to your electrical panel',
  'whole-home electrical safety inspection': 'inspect your home’s electrical system and give you a written list of priorities',
  'real-estate electrical inspection + written report': 'inspect the property’s electrical system and give you a written report',
  'standard single-pole breaker 15-30a': 'replace a standard 15- to 30-amp single-pole breaker',
  'standard single-pole 15-30a': 'replace a standard 15- to 30-amp single-pole breaker',
  'single-pole afci or gfci breaker': 'replace a single-pole breaker with arc-fault or ground-fault protection',
  'single-pole afci or gfci': 'replace a single-pole breaker with arc-fault or ground-fault protection',
  'dimmer, smart switch or occupancy sensor': 'install a dimmer, smart switch or motion sensor',
  'new standard receptacle or switch — up to 15 ft': 'install a new outlet or switch with up to 15 feet of wiring',
  'new gfci or weather-resistant receptacle — up to 15 ft': 'install a new ground-fault or weather-resistant outlet within 15 feet of an existing power source',
  'dryer or range receptacle replacement — existing circuit': 'replace the outlet for your dryer or range on the existing circuit',
  'smoke or co alarm replacement': 'replace one smoke or carbon monoxide alarm',
  'smoke or co alarm': 'replace another smoke or carbon monoxide alarm',
  'whole-home smoke / co alarm package — up to 6': 'replace up to six compatible smoke or carbon monoxide alarms',
  'ceiling fan — new location up to 10 ft': 'install a ceiling fan in a new location on a ceiling up to 10 feet high',
  'fan-rated box correction': 'reinforce or replace the mounting box that supports the fan',
  'bathroom exhaust fan replacement': 'replace your bathroom exhaust fan',
  'video doorbell on existing doorbell wiring': 'install a video doorbell using the existing wiring',
  'floodlight camera on existing fixture wiring': 'install a floodlight camera using the existing light wiring',
  'customer-supplied wired camera installation': 'install a wired camera you provide',
  'additional wired camera': 'install another wired camera',
  'tv power relocation / receptacle behind tv': 'install an outlet behind your TV',
  'dedicated 15a or 20a circuit — up to 25 ft': 'install a dedicated 15- or 20-amp circuit with up to 25 feet of wiring',
  'dedicated 20a kitchen, bath or garage circuit — up to 25 ft': 'install a dedicated 20-amp circuit for a kitchen, bathroom or garage, with up to 25 feet of wiring',
  'dryer or range 30–50a circuit — up to 25 ft': 'install a 30- to 50-amp dryer or range circuit with up to 25 feet of wiring',
  'whole-home surge protector': 'install a whole-home surge protector',
  'pool or spa light replacement — existing niche': 'replace a pool or spa light in its existing housing',
  'open-splice correction — first accessible location': 'enclose one accessible exposed wire connection in a junction box',
  'additional accessible splice correction': 'enclose another accessible exposed wire connection',
  'aluminum branch-wiring evaluation': 'check the aluminum wiring on your home’s circuits and give you written recommendations',
  'emergency make-safe visit — first 2 hours': 'have an electrician spend up to two hours isolating a hazard and making the area temporarily safe where possible',
  'generator-readiness assessment + load plan': 'assess your generator options and recommend which loads to power',
  'standby-generator electrical safety inspection': 'inspect the electrical connections and transfer equipment for your standby generator',
  'communications raceway - up to 25 ft': 'install up to 25 feet of protective conduit for communications cables',
  'chandelier lamp socket replacement': 'replace one chandelier bulb socket',
  'additional chandelier lamp socket': 'replace another bulb socket in the same chandelier',
  'standard two-pole 15-60a': 'replace a standard 15- to 60-amp two-pole breaker',
  'single-pole dual-function afci/gfci': 'replace a single-pole breaker with both arc-fault and ground-fault protection',
  'two-pole gfci 15-60a': 'replace a 15- to 60-amp two-pole ground-fault breaker',
  'ground bar / neutral-ground separation': 'install a grounding bar and separate the ground and neutral connections',
  'doorbell transformer': 'replace your doorbell transformer',
}));

// A changed workbook scope keeps its original wording in Quote details until its new summary is reviewed.
const inclusions = new Map(Object.entries({
  'Customer-supplied fan on fan-rated box up to 10 ft; assemble, install and test.': 'We’ll assemble, install and test the fan you provide. This price covers ceilings up to 10 feet high with an existing mounting box rated to support a fan.',
  'One additional customer-supplied fan under the same conditions.': 'You provide the fan, and the same installation conditions apply.',
  'Customer-supplied standard fixture up to 10 ft on an existing box.': 'You provide the light. This price covers an existing mounting box on a ceiling up to 10 feet high.',
  'One customer-supplied exterior fixture on an existing box with normal ladder access; weather sealing and test included.': 'You provide the light. We’ll mount it on the existing box, seal it against the weather and test it. This assumes we can reach it with a standard ladder.',
  'One standard device in an accessible existing box; test and plate included.': 'We’ll use the existing box, fit the cover plate and test the new switch or outlet. The box needs to be accessible.',
  'One GFCI device in an accessible existing box; test and plate included.': 'We’ll use the existing box, fit the cover plate and test the outlet. The box needs to be accessible.',
  'One technician, one focused issue, up to 60 minutes of on-site troubleshooting and a repair recommendation.': 'We’ll check the issue on site and explain what repair we recommend.',
  'Customer-supplied fan in an existing opening with compatible duct and wiring; install and test.': 'You provide the fan. We’ll fit it in the existing opening and test it, provided the duct and wiring are compatible.',
  'Fan-rated box, control and wiring from an accessible nearby source; customer-supplied fan installed and tested.': 'You provide the fan. We’ll install the mounting box, control and wiring from a nearby accessible power source, then install and test the fan.',
  'Four standard wafers, one area/switch and accessible attic or ceiling space.': 'This covers one area on one switch, with access through the attic or ceiling.',
  'Six standard wafers, one area/switch and accessible attic or ceiling space.': 'This covers one area on one switch, with access through the attic or ceiling.',
  'Eight standard wafers, one area/switch and accessible attic or ceiling space.': 'This covers one area on one switch, with access through the attic or ceiling.',
}));

export function serviceLine(name, price, sameVisit, scope) {
  const label = name.replace(/\s*[-—–]\s*same[- ]visit(?: add-on)?$/i, '')
    .replace(/\s*[-—–]\s*(?:first|stand-alone)$/i, '').trim();
  const key = label.toLowerCase();
  if (sameVisit && key === 'fan-rated box correction' && scope === 'Replace or reinforce one accessible box while installing a qualifying fan.') {
    return 'If we need to reinforce or replace an accessible mounting box, we can do that on the same visit for an extra ' + price + '.';
  }
  const action = services.get(key);
  if (action) return sameVisit
    ? 'If you need us to ' + action + ' during the same visit, we estimate an extra ' + price + '.'
    : 'We estimate ' + price + ' to ' + action + '.';
  const subject = label.replace(/^[A-Z](?=[a-z])/, letter => letter.toLowerCase());
  return sameVisit ? 'If you add ' + subject + ' during the same visit, we estimate an extra ' + price + '.'
    : 'Our estimate for ' + subject + ' is ' + price + '.';
}

export const scopeSentence = scope => inclusions.get(scope);
