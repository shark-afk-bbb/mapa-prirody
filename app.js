/* Mapa přírody – samostatná webová aplikace (PWA)
   Data: localStorage v zařízení + volitelná synchronizace přes Supabase.
   Body, druhy i okruhy leží v jedné tabulce "items"; okruh má data.kind = "trip", karta druhu v atlasu "species". */
(() => {
'use strict';

// ---------- konstanty
const MN = ['Leden','Únor','Březen','Duben','Květen','Červen','Červenec','Srpen','Září','Říjen','Listopad','Prosinec'];
const MS = ['Led','Úno','Bře','Dub','Kvě','Čvn','Čvc','Srp','Zář','Říj','Lis','Pro'];
const MLOC = ['lednu','únoru','březnu','dubnu','květnu','červnu','červenci','srpnu','září','říjnu','listopadu','prosinci'];
// kategorie: každý bod má jednu hlavní (barva) a vlastní pole podle kategorie; zápisky se řadí pod stejné kategorie
const TYPES = {
  priroda:{l:'Příroda',hex:'#17955a'}, historie:{l:'Historie',hex:'#9a5b2b'}, pamatky:{l:'Památky',hex:'#4f46e5'},
  festivaly:{l:'Festivaly',hex:'#ea7a00'}, zazitky:{l:'Zážitky',hex:'#0891b2'}
};
// která pole formuláře patří ke které kategorii (prvky s data-for v index.html)
const NO_MONTHS = new Set(['historie']);
const OLD_CAT = {misto:'zazitky', zajimavost:'historie', geologie:'priroda', tip:'zazitky', kultura:'zazitky', akce:'zazitky'};   // převod ze starších verzí
// pole specifická pro kategorii, ukládají se do it.f
const FIELDS = {
  place:'Místo', person:'Osobnost', event:'Událost', territory:'Území', hours:'Otevírací doba', price:'Cena', duration:'Doba trvání', subject:'Co se slaví'
};
const RECUR = {rocne:'Každý rok', n:'Jednou za několik let', roky:'Jen v určitých letech', neprav:'Nepravidelně'};
const normTag = t => String(t || '').trim().replace(/^#+/, '').toLowerCase().replace(/[\s,;]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const parseTags = s => [...new Set(String(s || '').split(/[\s,;]+/).map(normTag).filter(Boolean))].slice(0, 40);
const cat = k => TYPES[k] ? k : (OLD_CAT[k] || null);
const GROUPS = {savci:'Savci',ptaci:'Ptáci',more:'Mořský život',plazi:'Plazi a obojživelníci',ryby:'Ryby',hmyz:'Hmyz a bezobratlí',rostliny:'Rostliny a houby'};
const HABS = {vzduch:'Ve vzduchu',stromy:'Na stromech',zeme:'Na zemi',voda:'U vody, na vodě',podvodou:'Pod vodou'};
// prostředí je seznam (druh může žít na víc místech); starší záznamy mají jen jeden text
const cleanHabs = h => { const a = Array.isArray(h) ? h : [h]; return Object.keys(HABS).filter(k => a.includes(k)); };
const habsText = h => h.map((k,i) => i ? HABS[k][0].toLowerCase() + HABS[k].slice(1) : HABS[k]).join(', ');
const TAGS = {...Object.fromEntries(Object.entries(TYPES).map(([k,v]) => [k, v.l])), jine:'Jiné'};   // kategorie zápisků
const K_ITEMS = 'mapa.items.v2', K_DIRTY = 'mapa.dirty.v2', K_UI = 'mapa.ui.v2', K_SYNC = 'mapa.lastSync', K_PH = 'mapa.fotky', K_PHN = 'mapa.fotky.nove', K_PHX = 'mapa.fotky.smazat';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const plural = (n,a,b,c) => n===1 ? a : (n>=2 && n<=4 ? b : c);
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2,6);
const lsGet = (k,d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch(e) { return d; } };
const lsSet = (k,v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch(e) { return false; } };
const fmtDate = t => t ? new Date(t).toLocaleDateString('cs-CZ',{day:'numeric',month:'numeric',year:'numeric'}) : '';
const isHttps = u => /^https:\/\//.test(u || '');
const km = (a,b) => { const R = 6371, r = Math.PI/180, dLa = (b.lat-a.lat)*r, dLo = (b.lng-a.lng)*r;
  const h = Math.sin(dLa/2)**2 + Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dLo/2)**2; return 2*R*Math.asin(Math.sqrt(h)); };
const fmtKm = d => d < 10 ? d.toFixed(1).replace('.',',') + ' km' : Math.round(d).toLocaleString('cs-CZ') + ' km';

// ---------- stav
let store = lsGet(K_ITEMS, null);           // id -> bod nebo okruh (včetně smazaných s deleted:true)
let dirty = new Set(lsGet(K_DIRTY, []));     // id záznamů, které čekají na odeslání
const ui = lsGet(K_UI, {});
const st = {months:new Set([new Date().getMonth()+1]), multi:false, types:Object.fromEntries(Object.keys(TYPES).map(k => [k,true])),
  group:'', hab:'', q:'', ghost:!!ui.ghost, tab:'map', trip:ui.trip || null, me:null,
  view:'atlas', aMonths:new Set(), aGroup:'', aHab:'', aStatus:'', aq:'',
  where:'', near:null, nearKm:100, nearMsg:'', pStatus:'',       // „Kde“ platí pro všechny pohledy
  mCat:'', mEra:'', mStatus:'', mUnesco:false, mSort:'name', mq:''};   // atlas má vlastní filtry; prázdné měsíce = celý rok
if (ui.types) for (const k in st.types) if (typeof ui.types[k] === 'boolean') st.types[k] = ui.types[k];
if (!Object.values(st.types).some(Boolean)) for (const k in st.types) st.types[k] = true;
const saveUi = () => lsSet(K_UI, {types:st.types, ghost:st.ghost, base:ui.base, view:ui.view, trip:st.trip});

const live = () => Object.values(store || {}).filter(i => !i.deleted && !i.kind);
const species = () => Object.values(store || {}).filter(i => !i.deleted && i.kind === 'species');
const trips = () => Object.values(store || {}).filter(i => !i.deleted && i.kind === 'trip').sort((a,b) => b.updated - a.updated);
let storeFull = false;                       // zápis se nevešel do prohlížeče: musí to být vidět
const persist = () => { storeFull = !lsSet(K_ITEMS, store); lsSet(K_DIRTY, [...dirty]); };

function cleanTrip(x) {
  const t = {kind:'trip', id:String(x.id || uid('t')), name:String(x.name || '').slice(0,200),
    stops:Array.isArray(x.stops) ? x.stops.map(String).slice(0,100) : [],
    start:x.start && isFinite(+x.start.lat) && isFinite(+x.start.lng) ? {lat:+x.start.lat, lng:+x.start.lng} : null,
    updated:+x.updated || 0, deleted:!!x.deleted};
  return t;
}
const cleanNotes = a => Array.isArray(a) ? a.filter(z => z && z.text).map(z => ({
  id:String(z.id || uid('n')), tag:cat(z.tag) || 'jine', text:String(z.text).slice(0,20000),
  src:String(z.src || '').slice(0,500), link:String(z.link || '').slice(0,500), at:+z.at || 0})) : [];
const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');   // hledání bez ohledu na háčky a čárky
const spKey = s => fold(s).trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
// stupně ohrožení podle Červeného seznamu
const IUCN = {LC:['málo dotčený','#1f7a45'], NT:['téměř ohrožený','#5f7300'], VU:['zranitelný','#946200'], EN:['ohrožený','#b34700'], CR:['kriticky ohrožený','#b3202c'],
  EW:['vyhynulý ve volné přírodě','#4a3a55'], EX:['vyhynulý','#1c1c1c'], DD:['chybí údaje','#5b6d74']};
// nebezpečnost pro člověka: stupeň vybírá uživatelka, aplikace ho nikdy neurčuje sama
const DANGER = {none:['Neškodné','✓','#1f7a45'], care:['Opatrnost na místě','!','#946200'], high:['Nebezpečné','⚠','#b3202c']};
const DHOW = {bite:'jed při kousnutí nebo bodnutí', eat:'jedovaté při snědení', touch:'jedovaté nebo dráždivé na dotek', force:'síla, zuby nebo drápy', ill:'může přenášet nemoci'};
// název období pod „Kdy“ podle skupiny
const actName = g => g === 'ptaci' ? 'Hnízdění' : g === 'rostliny' ? 'Kvetení a plody' : 'Doba vyšší aktivity';
// rostliny a houby mají jen dvě možnosti s vlastním zněním
const DHOW_R = {touch:'jedovaté po doteku', eat:'jedovaté po požití'};
const dhow = g => g === 'rostliny' ? DHOW_R : DHOW;
const INFO = 3;                               // verze doplňování údajů: 1 = základ, 2 = i potrava a nebezpečnost, 3 = i léčivé účinky (jen rostliny a houby)
const needInfo = s => s.info < (s.group === 'rostliny' ? 3 : 2);
// denní aktivita živočichů, v pořadí během dne
const DAYT = {svitani:'svítání', rano:'ráno', poledne:'poledne', odpoledne:'odpoledne', soumrak:'soumrak', noc:'noc'};
// části rostlin a hub, které se sbírají; vybírá je vždy uživatelka
const PARTS = {koren:'kořen', oddenek:'oddenek nebo hlíza', nat:'nať', list:'list', kvet:'květ', plod:'plod', semeno:'semeno', kura:'kůra', pupen:'pupeny', houba:'plodnice houby'};
// druhy památek: název, značka, barva
const MCAT = {pyr:['Pyramidy a hrobky','🔺','#a8781c'], chram:['Chrámy a kostely','🛕','#7b4fd6'], hrad:['Hrady, zámky a paláce','🏰','#4f46e5'], arch:['Archeologická místa','🏺','#9a5b2b'],
  mesto:['Historická města','🏘️','#b5523b'], tech:['Pevnosti, mosty a věže','🗼','#5b6d74'], socha:['Sochy a pomníky','🗿','#6b7a45'], jine:['Jiné','🏛️','#3f6f8f']};
const cleanMo = m => { m = m && typeof m === 'object' ? m : {}; const t = (k,n) => String(m[k] || '').slice(0, n);
  // starší karty měly jediné pole „kdo ji postavil“ (builder): vládce; architekt …
  let patron = t('patron',400), architect = t('architect',400);
  if (m.builder && !patron && !architect) { const a = String(m.builder).slice(0,400).split(/;\s*architekt\s+/i); patron = a[0].trim(); architect = (a[1] || '').trim(); }
  return {cat:MCAT[m.cat] ? m.cat : '', country:t('country',120), year:t('year',120), patron, architect,
    patronInfo:t('patronInfo',3000), architectInfo:t('architectInfo',3000), why:t('why',4000), culture:t('culture',200), style:t('style',200), hist:t('hist',6000), unesco:!!m.unesco}; };
// další fotky na kartě; own = fotka je v IndexedDB pod klíčem „id karty#id fotky“
const cleanGal = a => Array.isArray(a) ? a.filter(g => g && g.id && (g.own || isHttps(g.url))).slice(0,60).map(g => ({id:String(g.id), label:String(g.label || '').slice(0,80),
  url:g.own ? '' : String(g.url).slice(0,800), src:String(g.src || '').slice(0,500), credit:String(g.credit || '').slice(0,300), own:!!g.own})) : [];
const cleanAreas = a => Array.isArray(a) ? a.filter(x => x && x.id && Array.isArray(x.rings)).slice(0,60).map(x => ({id:String(x.id), name:String(x.name || 'Oblast').slice(0,120),
  rings:x.rings.filter(r => Array.isArray(r) && r.length > 2).slice(0,60).map(r => r.slice(0,400).map(p => [+p?.[0], +p?.[1]]).filter(p => isFinite(p[0]) && isFinite(p[1]))).filter(r => r.length > 2),
  countries:Array.isArray(x.countries) ? x.countries.map(String).slice(0,20) : []})).filter(x => x.rings.length) : [];
// karta druhu: na rozdíl od bodu nemá souřadnice; body na ni odkazují přes it.sp
function cleanSpecies(x) {
  const s = {kind:'species', id:String(x.id || uid('sp_')), type:'priroda', name:String(x.name || '').slice(0,200), latin:String(x.latin || '').slice(0,200),
    group:GROUPS[x.group] ? x.group : '', habitat:cleanHabs(x.habitat), status:['seen','want'].includes(x.status) ? x.status : '',
    months:Array.isArray(x.months) ? [...new Set(x.months.map(Number).filter(m => m>=1 && m<=12))] : [],
    tags:Array.isArray(x.tags) ? [...new Set(x.tags.map(normTag).filter(Boolean))].slice(0,40) : [], f:{},
    note:String(x.note || '').slice(0,5000), link:String(x.link || '').slice(0,500), photo:String(x.photo || '').slice(0,800), photoSrc:String(x.photoSrc || '').slice(0,500), own:String(x.own || '').slice(0,40), gallery:cleanGal(x.gallery), photoLabel:String(x.photoLabel || '').slice(0,80), photoCredit:String(x.photoCredit || '').slice(0,300),
    order:String(x.order || '').slice(0,120), family:String(x.family || '').slice(0,120), genus:String(x.genus || '').slice(0,120),
    iucn:IUCN[x.iucn] ? x.iucn : '', iucnCz:IUCN[x.iucnCz] ? x.iucnCz : '', winter:String(x.winter || '').slice(0,3000), food:String(x.food || '').slice(0,3000), actNote:String(x.actNote || '').slice(0,3000),
    act:Array.isArray(x.act) ? [...new Set(x.act.map(Number).filter(m => m>=1 && m<=12))].sort((a,b) => a-b) : [],
    danger:DANGER[x.danger] ? x.danger : '', dangerHow:Array.isArray(x.dangerHow) ? Object.keys(DHOW).filter(k => x.dangerHow.includes(k)) : [], dangerNote:String(x.dangerNote || '').slice(0,3000),
    areas:cleanAreas(x.areas), day:Array.isArray(x.day) ? Object.keys(DAYT).filter(k => x.day.includes(k)) : [],
    heal:String(x.heal || '').slice(0,4000), healNote:String(x.healNote || '').slice(0,3000), healPart:Array.isArray(x.healPart) ? Object.keys(PARTS).filter(k => x.healPart.includes(k)) : [],
    healM:Array.isArray(x.healM) ? [...new Set(x.healM.map(Number).filter(m => m>=1 && m<=12))].sort((a,b) => a-b) : [], info:+x.info || 0,
    notes:cleanNotes(x.notes), updated:+x.updated || 0, deleted:!!x.deleted};
  return s.name ? s : null;
}
function clean(x) {
  if (!x) return null;
  if (x.kind === 'trip') return cleanTrip(x);
  if (x.kind === 'species') return cleanSpecies(x);
  if (x.kind) return null;
  const n = v => typeof v === 'number' ? v : parseFloat(v);
  const it = {
    id:String(x.id || uid('i')), type:cat(x.type) || 'zazitky', name:String(x.name || '').slice(0,200),
    latin:String(x.latin || '').slice(0,200), group:GROUPS[x.group] ? x.group : '', habitat:cleanHabs(x.habitat),
    months:Array.isArray(x.months) ? x.months.map(Number).filter(m => m>=1 && m<=12) : [],
    tags:Array.isArray(x.tags) ? [...new Set(x.tags.map(normTag).filter(Boolean))].slice(0,40) : [],
    f:cleanF(x.f),
    lat:n(x.lat), lng:n(x.lng), note:String(x.note || '').slice(0,2000), link:String(x.link || '').slice(0,500),
    notes:cleanNotes(x.notes), sp:String(x.sp || ''),
    updated:+x.updated || 0, deleted:!!x.deleted
  };
  // kategorie Akce byla zrušena: vlastní akce se převedou na Zážitky a počet dní zůstane v popisu
  if (x.type === 'akce' && it.f.days) { it.note = [it.note, `Počet dní: ${it.f.days}`].filter(Boolean).join('\n'); delete it.f.days; }
  it.status = ['seen','want'].includes(x.status) ? x.status : ''; it.country = String(x.country || '').slice(0,120);
  if (it.type === 'pamatky') Object.assign(it, {mo:cleanMo(x.mo), note:String(x.note || '').slice(0,6000),
    photo:String(x.photo || '').slice(0,800), photoSrc:String(x.photoSrc || '').slice(0,500), own:String(x.own || '').slice(0,40), gallery:cleanGal(x.gallery), photoLabel:String(x.photoLabel || '').slice(0,80), photoCredit:String(x.photoCredit || '').slice(0,300), info:+x.info || 0});
  return it.name && isFinite(it.lat) && isFinite(it.lng) ? it : null;
}
function cleanF(f) {
  const o = {}; if (!f || typeof f !== 'object') return o;
  for (const k of [...Object.keys(FIELDS), 'days', 'recur', 'every', 'year', 'years']) {
    if (f[k] === undefined || f[k] === null || f[k] === '') continue;
    o[k] = String(f[k]).slice(0, 300);
  }
  if (o.recur && !RECUR[o.recur]) delete o.recur;
  return o;
}
// kategorie bodu pro filtr: hlavní kategorie + kategorie zápisků
const topicsOf = it => new Set([it.type, ...it.notes.map(n => n.tag).filter(t => TYPES[t])]);
// opakování festivalu jako text, včetně příštího termínu
function recurText(f) {
  const y = new Date().getFullYear();
  if (f.recur === 'rocne') return 'každý rok';
  if (f.recur === 'neprav') return 'nepravidelně';
  if (f.recur === 'n') {
    const n = parseInt(f.every, 10), base = parseInt(f.year, 10);
    if (!(n > 0)) return 'jednou za několik let';
    let txt = n === 1 ? 'každý rok' : n <= 4 ? `každé ${n} roky` : `každých ${n} let`;
    if (base > 0) { let k = base; while (k < y) k += n; txt += ` (příště ${k})`; }
    return txt;
  }
  if (f.recur === 'roky') {
    const ys = (String(f.years || '').match(/\d{4}/g) || []).map(Number).sort((a,b) => a-b);
    if (!ys.length) return 'jen v určitých letech';
    const nx = ys.find(v => v >= y);
    return `v letech ${ys.join(', ')}` + (nx ? ` (příště ${nx})` : ' (další termín zatím není známý)');
  }
  return '';
}
// řádky s poli podle kategorie (pro popup)
function fieldRows(it) {
  const f = it.f, rows = [];
  if (it.type === 'festivaly' && f.recur) rows.push(['Koná se', recurText(f)]);
  for (const k of Object.keys(FIELDS)) if (f[k]) rows.push([FIELDS[k], k === 'days' ? `${f[k]} ${plural(+f[k], 'den', 'dny', 'dní')}` : f[k]]);
  return rows;
}
// krátký popis pod názvem v seznamu
function subLine(it) {
  if (it.type === 'historie') return [it.f.event, it.f.person, it.f.territory].filter(Boolean).join(' · ') || 'historie';
  const parts = [it.f.place, monthsText(it)].filter(Boolean);
  if (it.type === 'festivaly' && it.f.recur) parts.push(recurText(it.f));
  return parts.join(' · ');
}

// ---------- měsíce
const allYear = () => st.months.size === 0;
const inMonths = (it, set = st.months) => !it.months.length || set.size === 0 || it.months.some(m => set.has(m));
const monthsText = it => !it.months.length ? 'celoročně' : [...it.months].sort((a,b)=>a-b).map(m => MS[m-1]).join(', ');
function monthsLabel() {
  const ms = [...st.months].sort((a,b)=>a-b);
  if (!ms.length) return 'Celý rok na mapě';
  if (ms.length === 1) return `Kam v ${MLOC[ms[0]-1]}`;
  const consecutive = ms.every((m,i) => i === 0 || m === ms[i-1] + 1);
  if (consecutive) return `Kam v ${MLOC[ms[0]-1]} až ${MLOC[ms[ms.length-1]-1]}`;
  return `Kam v ${ms.slice(0,-1).map(m => MLOC[m-1]).join(', ')} a ${MLOC[ms[ms.length-1]-1]}`;
}

// ---------- mapa
const map = L.map('map', {worldCopyJump:true, minZoom:2, maxZoom:18, zoomSnap:.5, preferCanvas:true});
const v = ui.view; map.setView(v ? [v[0],v[1]] : [25,10], v ? v[2] : 2.5);
map.on('moveend', () => { const c = map.getCenter(); ui.view = [+c.lat.toFixed(3), +c.lng.toFixed(3), map.getZoom()]; saveUi(); if (st.tab === 'trip') renderNear(); });

const BASES = {
  'Mapa': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:19,
    attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}),
  'Satelit': L.layerGroup([
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {maxZoom:18,
      attribution:'Snímky &copy; Esri, Maxar, Earthstar Geographics'}),
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {maxZoom:18})
  ]),
  'Terén': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {maxZoom:17,
    attribution:'&copy; OpenStreetMap, SRTM | &copy; <a href="https://opentopomap.org">OpenTopoMap</a>'})
};
(BASES[ui.base] || BASES['Mapa']).addTo(map);
L.control.layers(BASES, null, {position:'topright'}).addTo(map);
map.on('baselayerchange', e => { ui.base = e.name; saveUi(); });
map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');

// tlačítko "moje poloha"
const LocCtl = L.Control.extend({options:{position:'topleft'}, onAdd() {
  const d = L.DomUtil.create('div', 'leaflet-bar');
  d.innerHTML = '<a href="#" role="button" title="Moje poloha" aria-label="Moje poloha" style="font-size:18px;line-height:30px">&#9673;</a>';
  L.DomEvent.on(d.firstChild, 'click', e => { L.DomEvent.preventDefault(e); L.DomEvent.stopPropagation(e); locate(true); });
  return d;
}});
map.addControl(new LocCtl());
let meMarker = null;
function locate(fly, then) {
  if (!navigator.geolocation) { toast('Tohle zařízení neumí zjistit polohu.'); return; }
  navigator.geolocation.getCurrentPosition(p => {
    st.me = {lat:p.coords.latitude, lng:p.coords.longitude}; st.nearPt = null;
    if (!meMarker) meMarker = L.marker([st.me.lat, st.me.lng], {icon:L.divIcon({className:'me-dot', iconSize:[18,18]}), zIndexOffset:1000}).bindTooltip('Tady jsem').addTo(map);
    else meMarker.setLatLng([st.me.lat, st.me.lng]);
    if (fly) map.flyTo([st.me.lat, st.me.lng], Math.max(map.getZoom(), 11), {duration:.8});
    then && then(st.me);
    if (st.tab === 'trip') renderTrip();
  }, () => toast('Polohu se nepodařilo zjistit. Povol aplikaci přístup k poloze.'), {enableHighAccuracy:true, timeout:15000, maximumAge:60000});
}
function toast(msg) { $('status').textContent = msg; }

const markers = L.layerGroup().addTo(map);
const tripLayer = L.layerGroup().addTo(map);
const byId = new Map();

function matches(it) {
  if (![...topicsOf(it)].some(c => st.types[c])) return false;
  if ((st.pStatus && statusOf(it) !== st.pStatus) || !inPlace(it)) return false;
  if (st.group || st.hab) {
    if (it.type !== 'priroda') return false;
    if (st.group && it.group !== st.group) return false;
    if (st.hab && !it.habitat.includes(st.hab)) return false;
  }
  if (st.q) {
    const q = st.q.toLowerCase();
    if (q.startsWith('#')) {                       // #štítek: hledá jen ve štítcích
      const t = normTag(q);
      if (t && !it.tags.some(x => x.startsWith(t))) return false;
    } else {
      const hay = [it.name, it.latin, it.note, ...it.tags, ...Object.values(it.f), ...it.notes.flatMap(n => [n.text, n.src])].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
  }
  return true;
}
const tagChips = tags => tags.map(t => `<button type="button" class="tagc" data-tagq="${esc(t)}">#${esc(t)}</button>`).join('');
function allTags() {
  const c = new Map();
  for (const it of live()) for (const t of it.tags) c.set(t, (c.get(t) || 0) + 1);
  return [...c.entries()].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0],'cs')).map(e => e[0]);
}
function searchTag(t) {
  if (st.view === 'pamatky') { hide('moOv'); st.mq = '#' + t; $('mq').value = st.mq; renderMon(); return; }
  if (st.view === 'atlas') { hide('spOv'); st.aq = '#' + t; $('aq').value = st.aq; renderAtlas(); return; }
  st.q = '#' + t; $('q').value = st.q;
  if (st.tab === 'trip') setTab('map'); else render();
  if (mobile()) sheet(true);
}

function noteHtml(it, n) {
  const link = isHttps(n.link) ? ` · <a href="${esc(n.link)}" target="_blank" rel="noopener">odkaz</a>` : '';
  const src = [n.src ? 'Zdroj: ' + esc(n.src) : '', fmtDate(n.at)].filter(Boolean).join(' · ');
  return `<div class="note"><span class="tg">${esc(TAGS[n.tag] || TAGS.jine)}</span><p>${esc(n.text)}</p>${src || link ? `<div class="src">${src}${link}</div>` : ''}<button class="ne" data-edn="${esc(it.id)}|${esc(n.id)}">Upravit</button></div>`;
}

function popHtml(it) {
  const t = TYPES[it.type];
  const bar = MS.map((m,i) => `<span class="${!it.months.length || it.months.includes(i+1) ? 'y' : ''}${st.months.has(i+1) ? ' now' : ''}">${m[0]}</span>`).join('');
  const tags = [...[...topicsOf(it)].map(k => TYPES[k].l), GROUPS[it.group], habsText(it.habitat)].filter(Boolean);
  const tagTxt = [...new Set(tags)].map(esc).join(' · ');
  const rows = fieldRows(it);
  const fr = rows.length ? `<dl class="fr">${rows.map(([k,v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : '';
  const tg = it.tags.length ? `<div class="tagrow">${tagChips(it.tags)}</div>` : '';
  const bar0 = NO_MONTHS.has(it.type) ? '' : null;
  const link = isHttps(it.link) ? `<p><a href="${esc(it.link)}" target="_blank" rel="noopener">Odkaz</a></p>` : '';
  const notes = it.notes.length ? `<div class="pn"><h4>Zápisník (${it.notes.length})</h4>${[...it.notes].sort((a,b)=>b.at-a.at).map(n => noteHtml(it,n)).join('')}</div>` : '';
  const tr = curTrip(), inTrip = tr && tr.stops.includes(it.id);
  return `<div class="pop" style="--c:${t.hex}"><h3>${esc(it.name)}</h3>${it.latin ? `<div class="lt">${esc(it.latin)}</div>` : ''}<div class="tags">${tagTxt}</div>${bar0 ?? `<div class="bar" aria-label="Měsíce: ${esc(monthsText(it))}">${bar}</div>`}${fr}${it.note ? `<p>${esc(it.note)}</p>` : ''}${tg}${link.replace('>Odkaz<', '>Web<')}${notes}<div class="pa">${Object.entries({seen:'✓ Viděla jsem', want:'★ Chci vidět'}).map(([k,l]) => `<button data-pst="${k}|${esc(it.id)}" aria-pressed="${statusOf(it) === k}">${l}</button>`).join('')}<button data-addn="${esc(it.id)}">+ Zajímavost</button><button data-trip="${esc(it.id)}">${inTrip ? 'Z okruhu pryč' : 'Do okruhu'}</button>${it.latin ? `<button data-occ="${esc(it.latin)}">Výskyty</button>` : ''}${it.type === 'pamatky' ? `<button data-mon="${esc(it.id)}">Karta památky</button>` : it.type !== 'priroda' ? '' : it.sp && store[it.sp] && !store[it.sp].deleted ? `<button data-card="${esc(it.sp)}">Karta druhu</button>` : `<button data-mkcard="${esc(it.id)}">Založit kartu druhu</button>`}<button data-ed="${esc(it.id)}">Upravit</button><button class="del" data-del="${esc(it.id)}">Smazat</button></div></div>`;
}

// ---------- vykreslení
function render() {
  const all = live();
  markers.clearLayers(); byId.clear();
  const vis = [], ghost = [];
  for (const it of all) { if (!matches(it)) continue; (inMonths(it) ? vis : ghost).push(it); }
  if (st.ghost) for (const it of ghost) {
    const mk = L.circleMarker([it.lat,it.lng], {bubblingMouseEvents:false, radius:5, color:'#8a9aa0', weight:1, fillColor:'#8a9aa0', fillOpacity:.35, opacity:.6})
      .bindPopup(() => popHtml(it), {maxWidth:320}).bindTooltip(it.name);
    mk.addTo(markers); byId.set(it.id, mk);
  }
  for (const it of vis) {
    const mk = L.circleMarker([it.lat,it.lng], {bubblingMouseEvents:false, radius:it.notes.length ? 9 : 8, color:'#fff', weight:2, fillColor:TYPES[it.type].hex, fillOpacity:.95})
      .bindPopup(() => popHtml(it), {maxWidth:320}).bindTooltip(it.name);
    mk.addTo(markers); byId.set(it.id, mk);
  }
  const areaRows = renderAreas();
  $('headline').textContent = st.view === 'notes' && mobile() ? 'Zápisník' : monthsLabel();
  document.querySelectorAll('#months button[data-m]').forEach(b => {
    const mm = +b.dataset.m;
    b.setAttribute('aria-pressed', mm === 0 ? allYear() : st.months.has(mm));
    b.querySelector('small').textContent = all.filter(it => matches(it) && inMonths(it, mm ? new Set([mm]) : new Set())).length;
  });
  $('multiBtn').setAttribute('aria-pressed', st.multi);
  document.querySelectorAll('#types button[data-t]:not(.all)').forEach(b => {
    const k = b.dataset.t; b.setAttribute('aria-pressed', !!st.types[k]);
    b.querySelector('span').textContent = `${TYPES[k].l} ${all.filter(it => topicsOf(it).has(k) && inMonths(it)).length}`;
  });
  const order = Object.fromEntries(Object.keys(TYPES).map((k,i) => [k,i]));
  vis.sort((a,b) => order[a.type]-order[b.type] || a.name.localeCompare(b.name,'cs'));
  const nc = it => it.notes.length ? ` · <span class="nc">${it.notes.length} ${plural(it.notes.length,'zápisek','zápisky','zápisků')}</span>` : '';
  $('list').innerHTML = vis.length || areaRows.length
    ? areaRows.join('') + vis.map(it => `<li><button data-go="${esc(it.id)}"><span class="dot" style="background:${TYPES[it.type].hex}"></span><span class="nm">${esc(it.name)}</span>${it.latin ? `<span class="lt">${esc(it.latin)}</span>` : ''}<span class="mo">${esc(subLine(it))}${nc(it)}</span>${it.tags.length ? `<span class="mo tg2">${it.tags.slice(0,6).map(t => '#' + esc(t)).join(' ')}</span>` : ''}</button></li>`).join('')
    : `<li class="empty">${all.length ? 'Pro tyto měsíce a filtry tu nic není. Zkus jiný měsíc, téma nebo přidej vlastní bod.' : 'Mapa je zatím prázdná. Přidej první bod tlačítkem „+ Přidat“.'}</li>`;
  const tl = allTags().slice(0, 14);
  $('tagCloud').innerHTML = tl.length ? tagChips(tl) + (st.q.startsWith('#') ? '<button type="button" class="tagc off" data-tagclear="1">Zrušit štítek</button>' : '') : '';
  renderNotes();
  renderTrip();
  renderAtlas();
  renderMon();
  renderWhere();
  $('status').textContent = `${vis.length} ${plural(vis.length,'bod','body','bodů')} pro zvolené měsíce a filtry · celkem ${all.length}`;
}

function renderNotes() {
  const q = st.q.toLowerCase();
  const rows = [...live(), ...species()].filter(it => [...topicsOf(it)].some(c => st.types[c]) && (!st.group || it.group === st.group) && (!st.hab || it.habitat.includes(st.hab)))
    .map(it => {
      const nameHit = q && [it.name, it.latin].join(' ').toLowerCase().includes(q);
      const ns = it.notes.filter(n => (n.tag === 'jine' || st.types[n.tag]) && (!q || nameHit || [n.text, n.src].join(' ').toLowerCase().includes(q)));
      return {it, ns};
    })
    .filter(r => r.ns.length)
    .sort((a,b) => Math.max(...b.ns.map(n => n.at)) - Math.max(...a.ns.map(n => n.at)));
  const total = [...live(), ...species()].reduce((s,it) => s + it.notes.length, 0);
  $('notes').innerHTML = rows.length
    ? rows.map(({it,ns}) => `<li><button class="hd" data-go="${esc(it.id)}"><span class="dot" style="background:${TYPES[it.type].hex}"></span>${esc(it.name)}</button>${it.latin ? `<div style="font-size:13px;color:var(--mut);font-style:italic">${esc(it.latin)}</div>` : ''}${[...ns].sort((a,b)=>b.at-a.at).map(n => noteHtml(it,n)).join('')}</li>`).join('')
    : `<li class="empty">${total ? 'Těmto filtrům neodpovídá žádný zápisek.' : 'Zápisník je zatím prázdný. Klepni na bod v mapě a zvol „+ Zajímavost“: napiš, co jsi o druhu nebo místě četla a kde.'}</li>`;
}

// ---------- ovládání: měsíce a filtry
$('months').innerHTML = MS.map((m,i) => `<button data-m="${i+1}" title="${MN[i]}">${m}<small>0</small></button>`).join('')
  + `<button data-m="0" title="Celý rok">Rok<small>0</small></button>`
  + `<button class="multi" id="multiBtn" aria-pressed="false" title="Vybírat více měsíců najednou">Více<br>měsíců</button>`;
$('months').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'multiBtn') { st.multi = !st.multi; st.fresh = st.multi; render(); return; }
  const m = +b.dataset.m, key = st.view === 'atlas' ? 'aMonths' : 'months';
  if (m === 0) st[key] = new Set();
  else if (st.multi && st.fresh) { st[key] = new Set([m]); st.fresh = false; }   // první klepnutí po zapnutí začne nový výběr
  else if (st.multi) { st[key].has(m) ? st[key].delete(m) : st[key].add(m); }
  else st[key] = new Set([m]);
  render(); if (key === 'months') refreshOcc();
});
requestAnimationFrame(() => { const b = document.querySelector(`#months button[data-m="${[...st.months][0]}"]`); b && b.scrollIntoView({inline:'center', block:'nearest'}); });
$('types').innerHTML = Object.entries(TYPES).map(([k,t]) => `<button data-t="${k}"><b style="background:${t.hex}"></b><span>${t.l}</span></button>`).join('') + `<button data-t="*" class="all">Vše</button>`;
$('types').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const k = b.dataset.t, keys = Object.keys(TYPES);
  if (k === '*') keys.forEach(x => st.types[x] = true);                         // zobrazit vše
  else if (keys.every(x => st.types[x])) keys.forEach(x => st.types[x] = x === k); // ze "všeho" klepnutí vybere jen tuto
  else { st.types[k] = !st.types[k]; if (!keys.some(x => st.types[x])) keys.forEach(x => st.types[x] = true); }
  saveUi(); render();
});
$('fGroup').addEventListener('change', e => { st.group = e.target.value; render(); });
$('fStat').addEventListener('change', e => { st.pStatus = e.target.value; render(); });
$('fHab').addEventListener('change', e => { st.hab = e.target.value; render(); });
$('q').addEventListener('input', e => { st.q = e.target.value.trim(); render(); });
$('ghost').checked = st.ghost;
$('ghost').addEventListener('change', e => { st.ghost = e.target.checked; saveUi(); render(); });

const mobile = () => innerWidth <= 900;
const sheet = (open) => $('sheet').classList.toggle('open', open);
$('grip').addEventListener('click', () => sheet(!$('sheet').classList.contains('open')));
function setTab(t) {
  st.tab = t; st.view = t; markView();
  for (const [id, k] of [['tabMap','map'],['tabNotes','notes'],['tabTrip','trip']]) $(id).setAttribute('aria-selected', t === k);
  $('list').classList.toggle('hide', t !== 'map'); $('notes').classList.toggle('hide', t !== 'notes'); $('trip').classList.toggle('hide', t !== 'trip');
  $('ghostRow').classList.toggle('hide', t !== 'map');
  document.querySelector('.filters').classList.toggle('hide', t === 'trip');
  if (mobile()) sheet(true);
  render();
}
$('tabMap').addEventListener('click', () => setTab('map'));
$('tabNotes').addEventListener('click', () => setTab('notes'));
$('tabTrip').addEventListener('click', () => setTab('trip'));

function goTo(id) {
  const it = store[id]; if (!it) return;
  if (it.kind === 'species') { openSpecies(id); return; }
  if (st.view !== 'map' && (mobile() || st.view === 'atlas' || st.view === 'pamatky')) setView('map');
  if (!matches(it) || (!inMonths(it) && !st.ghost)) {   // bod je skrytý filtry: ukaž ho
    st.types[it.type] = true; st.q = ''; $('q').value = ''; st.where = ''; st.pStatus = ''; $('fStat').value = '';
    st.group = ''; $('fGroup').value = ''; st.hab = ''; $('fHab').value = '';
    if (!inMonths(it)) st.months = new Set(it.months.slice(0,1));
    render();
  }
  const mk = byId.get(id); if (!mk) return;
  if (mobile()) sheet(false);
  map.flyTo(mk.getLatLng(), Math.max(map.getZoom(), 8), {duration:.8});
  setTimeout(() => mk.openPopup(), 850);
}
$('list').addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) goTo(b.dataset.go); });
$('notes').addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) { goTo(g.dataset.go); return; }
  const n = e.target.closest('[data-edn]'); if (n) { const [i,k] = n.dataset.edn.split('|'); openNote(i,k); }
});

let delArm = null;
map.on('popupopen', ev => {
  ev.popup.getElement().addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    const d = t.dataset;
    if (d.addn) { map.closePopup(); openNote(d.addn); }
    else if (d.edn) { map.closePopup(); const [i,k] = d.edn.split('|'); openNote(i,k); }
    else if (d.pst) {
      const [k, id] = d.pst.split('|'), a = store[id], r = a && a.sp && store[a.sp] && !store[a.sp].deleted ? store[a.sp] : a; if (!r) return;
      const v = r.status === k ? '' : k;
      t.parentElement.querySelectorAll('[data-pst]').forEach(b => b.setAttribute('aria-pressed', b.dataset.pst.startsWith(v + '|')));
      const pop = ev.popup, ll = pop.getLatLng(); saveItem({...r, status:v});
      if (!map.hasLayer(pop)) { const mk = byId.get(id); mk ? mk.openPopup() : toast('Uloženo. Bod teď neodpovídá zvolenému filtru.'); }
    }
    else if (d.mon) { map.closePopup(); openMon(d.mon); }
    else if (d.card) { map.closePopup(); openSpecies(d.card); }
    else if (d.mkcard) { map.closePopup(); const p = store[d.mkcard]; openSpForm(null, {name:p.name, latin:p.latin, group:p.group, habitat:p.habitat, from:p.id}); }
    else if (d.occ) { map.closePopup(); openOccByName(d.occ); }
    else if (d.trip) { toggleStop(d.trip); t.textContent = curTrip()?.stops.includes(d.trip) ? 'Z okruhu pryč' : 'Do okruhu'; }
    else if (d.ed) { map.closePopup(); openForm(store[d.ed]); }
    else if (d.del) {
      if (delArm !== d.del) { delArm = d.del; t.textContent = 'Opravdu smazat?'; return; }
      delArm = null; map.closePopup(); removeItem(d.del);
    }
  });
});
map.on('popupclose', () => { delArm = null; });
document.addEventListener('click', e => {
  const b = e.target.closest('[data-tagq],[data-tagclear]'); if (!b) return;
  e.stopPropagation();
  if (b.dataset.tagclear) { st.q = ''; $('q').value = ''; render(); return; }
  map.closePopup(); searchTag(b.dataset.tagq);
}, true);

// ---------- ukládání
function saveItem(it) {
  it.updated = Date.now();
  store[it.id] = it; dirty.add(it.id); linkSpecies(); persist(); render(); scheduleSync();
}
function removeItem(id) {
  const it = store[id]; if (!it) return;
  saveItem({...it, deleted:true});
}

// ---------- formulář bodu
$('fG').innerHTML = Object.entries(GROUPS).map(([k,v]) => `<option value="${k}">${v}</option>`).join('');
for (const id of ['fH','eH']) {
  $(id).innerHTML = Object.entries(HABS).map(([k,v]) => `<button type="button" data-h="${k}" aria-pressed="false">${v}</button>`).join('');
  $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); });
}
const setHabs = (id, h) => { const a = cleanHabs(h); $(id).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', a.includes(b.dataset.h))); };
const getHabs = id => [...$(id).querySelectorAll('button[aria-pressed=true]')].map(b => b.dataset.h);
$('fMonths').innerHTML = MS.map((m,i) => `<button type="button" data-m="${i+1}" aria-pressed="false">${m}</button>`).join('');
$('fType').innerHTML = Object.entries(TYPES).map(([k,v]) => `<option value="${k}">${v.l}</option>`).join('');
$('fRecur').innerHTML = Object.entries(RECUR).map(([k,v]) => `<option value="${k}">${v}</option>`).join('');
$('fMonths').addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); });
// ukáže jen pole, která patří k vybrané hlavní kategorii
function syncFormFields() {
  const t = $('fType').value;
  document.querySelectorAll('#form [data-for]').forEach(el => el.classList.toggle('hide', !el.dataset.for.split(' ').includes(t)));
  const r = $('fRecur').value;
  $('fEveryBox').classList.toggle('hide', t !== 'festivaly' || r !== 'n');
  $('fYearsBox').classList.toggle('hide', t !== 'festivaly' || r !== 'roky');
}
$('fType').addEventListener('change', syncFormFields);
$('fRecur').addEventListener('change', syncFormFields);
function renderTagSug() {
  const have = new Set(parseTags($('fTags').value));
  const sug = allTags().filter(t => !have.has(t)).slice(0, 20);
  $('fTagSug').innerHTML = sug.map(t => `<button type="button" class="tagc" data-addtag="${esc(t)}">#${esc(t)}</button>`).join('');
}
$('fTags').addEventListener('input', renderTagSug);
$('fTagSug').addEventListener('click', e => {
  const b = e.target.closest('[data-addtag]'); if (!b) return;
  const cur = $('fTags').value.trim();
  $('fTags').value = (cur ? cur + ' ' : '') + '#' + b.dataset.addtag + ' ';
  renderTagSug(); $('fTags').focus();
});
let editing = null, formSp = '';
function openForm(it, latlng, preset) {
  if (it?.type === 'pamatky') { openMonForm(it); return; }   // památka má vlastní, podrobnější formulář
  editing = it || null; const p = preset || {}, f = it?.f || {};
  formSp = it?.sp || p.sp || '';
  $('formTitle').textContent = it ? 'Upravit bod' : 'Nový bod';
  $('fType').value = it?.type || p.type || 'priroda';
  $('fName').value = it?.name || p.name || ''; $('fLatin').value = it?.latin || p.latin || '';
  $('fG').value = it?.group || p.group || 'savci'; setHabs('fH', it?.habitat || p.habitat);
  for (const k of Object.keys(FIELDS)) $('ff_' + k).value = f[k] || (k === 'place' && p.place) || '';
  $('fRecur').value = f.recur || 'rocne'; $('fEvery').value = f.every || ''; $('fYear').value = f.year || ''; $('fYears').value = f.years || '';
  const ms = it?.months || [...st.months];
  document.querySelectorAll('#fMonths button').forEach(b => b.setAttribute('aria-pressed', ms.includes(+b.dataset.m)));
  $('fTags').value = it?.tags?.length ? it.tags.map(t => '#' + t).join(' ') + ' ' : '';
  const ll = it ? L.latLng(it.lat, it.lng) : latlng;
  $('fLat').value = ll ? ll.lat.toFixed(5) : ''; $('fLng').value = ll ? ll.wrap().lng.toFixed(5) : '';
  $('fNote').value = it?.note || p.note || ''; $('fLink').value = it?.link || '';
  syncFormFields(); renderTagSug();
  show('formOv'); setTimeout(() => $('fName').focus(), 30);
}
$('fCancel').addEventListener('click', () => hide('formOv'));
$('form').addEventListener('submit', e => {
  e.preventDefault();
  const lat = parseFloat($('fLat').value.replace(',','.')), lng = parseFloat($('fLng').value.replace(',','.'));
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) { $('fLat').focus(); return; }
  const type = $('fType').value, name = $('fName').value.trim(); if (!name) return;
  // uloží jen pole viditelná pro danou kategorii
  const f = {};
  for (const k of Object.keys(FIELDS)) { const el = $('ff_' + k); if (!el.closest('.hide') && el.value.trim()) f[k] = el.value.trim(); }
  if (type === 'festivaly') {
    f.recur = $('fRecur').value;
    if (f.recur === 'n') { if ($('fEvery').value) f.every = $('fEvery').value; if ($('fYear').value) f.year = $('fYear').value; }
    if (f.recur === 'roky' && $('fYears').value.trim()) f.years = $('fYears').value.trim();
  }
  const it = {
    ...(editing || {}), id:editing?.id || uid('i'), type, name,
    latin:type==='priroda' ? $('fLatin').value.trim() : '', group:type==='priroda' ? $('fG').value : '', habitat:type==='priroda' ? getHabs('fH') : [],
    months:NO_MONTHS.has(type) ? [] : [...document.querySelectorAll('#fMonths button[aria-pressed=true]')].map(b => +b.dataset.m),
    tags:parseTags($('fTags').value), f,
    lat:+lat.toFixed(5), lng:+lng.toFixed(5), note:$('fNote').value.trim(), link:$('fLink').value.trim(),
    notes:editing?.notes || [], deleted:false
  };
  delete it.topics;
  if (editing && (editing.lat !== it.lat || editing.lng !== it.lng)) it.country = '';
  // jiný latinský název = jiný druh, karta se najde nebo založí znovu
  const card = store[formSp];
  it.sp = type === 'priroda' && card && (!it.latin || !card.latin || spKey(card.latin) === spKey(it.latin) || spKey(editing?.latin) === spKey(it.latin)) ? formSp : '';
  hide('formOv');
  if (!inMonths(it)) st.months = new Set(it.months.slice(0,1));
  st.types[type] = true;
  saveItem(it);
});

// přidávání kliknutím
let picking = false, pickPreset = null;
function setPick(v, preset) {
  picking = v; pickPreset = preset || null;
  document.body.classList.toggle('picking', v); $('pickHint').classList.toggle('hide', !v);
  $('pickHint').textContent = pickPreset?.sp ? `Kde žije ${pickPreset.name}? Klepni do mapy nebo místo vyhledej` : 'Klepni do mapy, kam bod patří';
  $('addBtn').classList.toggle('on', v); $('addBtn').textContent = v ? 'Zrušit' : '+ Přidat';
  $('navAdd').classList.toggle('on', v); $('navAdd').setAttribute('aria-label', v ? 'Zrušit přidávání' : 'Přidat');
  if (v && mobile()) sheet(false);
}
// ---------- klepnutí do mapy (jako na Google Mapách / Mapy.com)
const clickLayer = L.layerGroup().addTo(map);
let pickForForm = null, popupWasOpen = false, lastRev = 0;
map.on('preclick', () => { popupWasOpen = !!document.querySelector('.leaflet-popup'); });
// zjistí název a adresu místa (OpenStreetMap / Nominatim, nejvýš 1 dotaz za sekundu)
async function reverseGeo(ll) {
  const wait = 1100 - (Date.now() - lastRev); if (wait > 0) await new Promise(r => setTimeout(r, wait));
  lastRev = Date.now();
  const z = Math.min(18, Math.max(3, Math.round(map.getZoom()) + 3));
  const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=${z}&accept-language=cs&lat=${ll.lat.toFixed(6)}&lon=${ll.wrap().lng.toFixed(6)}`).then(r => r.json());
  if (!r || r.error) return null;
  const parts = String(r.display_name || '').split(', ');
  const name = r.name || parts[0] || '';
  return {name, desc:parts.filter(x => x !== name).slice(0, 4).join(', '), full:parts.slice(0, 3).join(', ')};
}
const coordTxt = ll => `${ll.lat.toFixed(5)}, ${ll.wrap().lng.toFixed(5)}`;
function placeCard(p, loading) {
  return `<div class="pop"><h3>${loading ? 'Zjišťuji, co tu je…' : esc(p.name || 'Místo v mapě')}</h3>${p.desc ? `<div class="tags">${esc(p.desc)}</div>` : ''}<div class="tags">${esc(coordTxt(L.latLng(p.lat, p.lng)))}</div><div class="pa"><button data-padd="1">Přidat sem bod</button><button data-pnear="1">Co je v okolí</button><button data-pclose="1">Zavřít</button></div></div>`;
}
async function showClicked(ll) {
  clickLayer.clearLayers(); searchLayer.clearLayers();
  curPlace = {lat:ll.lat, lng:ll.wrap().lng, name:'', desc:''};
  const mine = curPlace;
  const mk = L.circleMarker(ll, {bubblingMouseEvents:false, radius:8, color:'#fff', weight:3, fillColor:'#c0233f', fillOpacity:1}).addTo(clickLayer);
  mk.bindPopup(placeCard(curPlace, true), {maxWidth:300}).openPopup();
  try {
    const g = await reverseGeo(ll);
    if (curPlace !== mine) return;
    if (g) Object.assign(curPlace, {name:g.name, desc:g.desc});
  } catch (e) { /* offline: karta zůstane jen se souřadnicemi */ }
  if (curPlace === mine) mk.setPopupContent(placeCard(curPlace, false));
}
// doplní pole Místo podle polohy, pokud je prázdné a viditelné
async function fillPlace(ll) {
  const el = $('ff_place');
  if (el.value.trim() || el.closest('.hide')) return;
  try { const g = await reverseGeo(ll); if (g && !el.value.trim()) el.value = g.full; } catch (e) {}
}
map.on('click', e => {
  if (draw) return;
  if (picking) { const p = pickPreset; setPick(false); openForm(null, e.latlng, p); fillPlace(e.latlng); return; }
  if (pickForForm) { finishPick(e.latlng); return; }   // výběr polohy pro otevřený formulář
  if (popupWasOpen) { popupWasOpen = false; return; }   // první klepnutí jen zavře otevřenou kartu
  if ($('sres').innerHTML) { $('sres').innerHTML = ''; return; }
  showClicked(e.latlng);
});
function startPick(target) {                          // target: id polí, id dialogu, ke kterému se vrátit
  hide(target.ov); pickForForm = target;
  if (st.view !== 'map') setView('map');
  $('pickHint').textContent = 'Klepni do mapy, nebo místo vyhledej';
  $('pickHint').classList.remove('hide'); document.body.classList.add('picking');
  const la = parseFloat($(target.lat).value), lo = parseFloat($(target.lng).value);
  if (isFinite(la) && isFinite(lo)) map.panTo([la, lo]);
  if (mobile()) sheet(false);
}
function endPick() { const t = pickForForm; pickForForm = null; $('pickHint').classList.add('hide'); document.body.classList.remove('picking'); show(t.ov); return t; }
function finishPick(ll) {
  const t = endPick(); $(t.lat).value = ll.lat.toFixed(5); $(t.lng).value = ll.wrap().lng.toFixed(5); t.done(ll);
}
$('fPickLoc').addEventListener('click', () => startPick({lat:'fLat', lng:'fLng', ov:'formOv', done:fillPlace}));

// ---------- zápisník
$('nTag').innerHTML = Object.entries(TAGS).map(([k,v]) => `<option value="${k}">${v}</option>`).join('');
let nEdit = null, nDelArm = false;
function openNote(itemId, noteId) {
  const it = store[itemId]; if (!it) return;
  const n = noteId ? it.notes.find(z => z.id === noteId) : null;
  nEdit = {itemId, noteId:n?.id || null}; nDelArm = false;
  $('noteTitle').textContent = n ? 'Upravit zajímavost' : 'Nová zajímavost';
  $('noteFor').textContent = it.name + (it.latin ? ` (${it.latin})` : '');
  $('nTag').value = n?.tag || it.type;
  $('nText').value = n?.text || ''; $('nSrc').value = n?.src || ''; $('nLink').value = n?.link || '';
  $('nDel').classList.toggle('hide', !n); $('nDel').textContent = 'Smazat';
  $('nWiki').textContent = 'Vložit shrnutí z Wikipedie';
  show('noteOv'); setTimeout(() => $('nText').focus(), 30);
}
$('nCancel').addEventListener('click', () => hide('noteOv'));
$('nDel').addEventListener('click', () => {
  if (!nDelArm) { nDelArm = true; $('nDel').textContent = 'Opravdu smazat?'; return; }
  const it = store[nEdit.itemId]; hide('noteOv'); if (!it) return;
  saveItem({...it, notes:it.notes.filter(z => z.id !== nEdit.noteId)});
});
$('noteForm').addEventListener('submit', e => {
  e.preventDefault();
  const it = store[nEdit?.itemId]; if (!it) { hide('noteOv'); return; }
  const text = $('nText').value.trim(); if (!text) return;
  const old = it.notes.find(z => z.id === nEdit.noteId);
  const n = {id:old?.id || uid('n'), tag:$('nTag').value, text, src:$('nSrc').value.trim(), link:$('nLink').value.trim(), at:old?.at || Date.now()};
  hide('noteOv');
  saveItem({...it, notes: old ? it.notes.map(z => z.id === old.id ? n : z) : [...it.notes, n]});
});
// shrnutí z Wikipedie (česká, jinak anglická)
$('nWiki').addEventListener('click', async () => {
  const it = store[nEdit?.itemId]; if (!it) return;
  const btn = $('nWiki'); btn.textContent = 'Hledám na Wikipedii…';
  const tryWiki = async (lang, q) => {
    const s = await fetch(`https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=1&format=json&origin=*`).then(r => r.json());
    const title = s?.query?.search?.[0]?.title; if (!title) return null;
    const p = await fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`).then(r => r.json());
    return p?.extract ? {text:p.extract, title:p.title, url:p.content_urls?.desktop?.page, lang} : null;
  };
  try {
    const r = await tryWiki('cs', it.latin || it.name) || await tryWiki('cs', it.name) || await tryWiki('en', it.latin || it.name);
    if (!r) { btn.textContent = 'Na Wikipedii jsem nic nenašla'; return; }
    $('nText').value = ($('nText').value ? $('nText').value + '\n\n' : '') + r.text;
    if (!$('nSrc').value) $('nSrc').value = `Wikipedie (${r.lang}) – ${r.title}`;
    if (!$('nLink').value && isHttps(r.url)) $('nLink').value = r.url;
    btn.textContent = 'Vloženo – uprav si text podle sebe';
  } catch (err) { btn.textContent = 'Wikipedie teď nejde načíst (offline?)'; }
});

// ---------- okruhy
const curTrip = () => { const t = st.trip && store[st.trip]; return t && !t.deleted ? t : null; };
function ensureTrip() {
  let t = curTrip();
  if (!t) {
    t = cleanTrip({id:uid('t'), name:`Okruh ${new Date().toLocaleDateString('cs-CZ')}`, stops:[], start:st.me});
    st.trip = t.id; saveUi(); store[t.id] = t;
  }
  return t;
}
function saveTrip(t) { st.trip = t.id; saveUi(); saveItem({...t}); }
function toggleStop(id) {
  const t = ensureTrip();
  const stops = t.stops.includes(id) ? t.stops.filter(s => s !== id) : [...t.stops, id];
  saveTrip({...t, stops});
}
const stopItems = t => t.stops.map(id => store[id]).filter(it => it && !it.deleted);
function tripStart(t) { return t.start || st.me || null; }

// pořadí: nejbližší soused + vylepšení 2-opt (vzdušnou čarou)
function optimize(points, start) {
  if (points.length < 3 && !start) return points;
  const rest = [...points], route = [];
  let cur = start || rest.shift();
  if (!start) route.push(cur);
  while (rest.length) {
    let bi = 0, bd = Infinity;
    rest.forEach((p,i) => { const d = km(cur, p); if (d < bd) { bd = d; bi = i; } });
    cur = rest.splice(bi,1)[0]; route.push(cur);
  }
  const full = start ? [start, ...route] : route;
  const len = r => r.reduce((s,p,i) => i ? s + km(r[i-1], p) : 0, 0);
  let improved = true, guard = 0;
  while (improved && guard++ < 50) {
    improved = false;
    for (let i = 1; i < full.length - 2; i++) for (let j = i + 1; j < full.length - 1; j++) {
      const a = full[i-1], b = full[i], c = full[j], d = full[j+1];
      if (km(a,c) + km(b,d) < km(a,b) + km(c,d) - 1e-9) { full.splice(i, j-i+1, ...full.slice(i, j+1).reverse()); improved = true; }
    }
  }
  return start ? full.slice(1) : full;
}

function gmapsLinks(t) {
  const pts = stopItems(t).map(it => `${it.lat},${it.lng}`);
  const s = tripStart(t);
  const all = s ? [`${s.lat},${s.lng}`, ...pts] : pts;
  if (all.length < 2) return [];
  const links = [];
  for (let i = 0; i < all.length - 1; i += 9) {          // Google Mapy berou max. 10 bodů na jeden odkaz
    const seg = all.slice(i, i + 10);
    const u = `https://www.google.com/maps/dir/?api=1&origin=${seg[0]}&destination=${seg[seg.length-1]}` +
      (seg.length > 2 ? `&waypoints=${encodeURIComponent(seg.slice(1,-1).join('|'))}` : '') + '&travelmode=driving';
    links.push(u);
  }
  return links;
}

function renderTrip() {
  tripLayer.clearLayers();
  const list = trips();
  $('tripSel').innerHTML = (list.length ? '' : '<option value="">Zatím žádný okruh</option>') +
    list.map(t => `<option value="${esc(t.id)}"${t.id === st.trip ? ' selected' : ''}>${esc(t.name || 'Bez názvu')}</option>`).join('');
  const t = curTrip();
  $('tripName').value = t ? t.name : '';
  $('tripName').disabled = !t; $('tripSort').disabled = !t || t.stops.length < 2;
  $('tripDel').classList.toggle('hide', !t);
  const s = t ? tripStart(t) : st.me;
  $('tripStart').textContent = t
    ? (t.start ? 'Start: uložená poloha.' : st.me ? 'Start: tvoje aktuální poloha.' : 'Start: první zastávka. Tip: klepni na „Moje poloha jako start“.')
    : 'Okruh založíš tak, že u bodu v mapě klepneš na „Do okruhu“, nebo přidáš body z okolí níže.';
  if (!t) { $('tripStops').innerHTML = ''; $('tripSum').innerHTML = ''; renderNear(); return; }
  const its = stopItems(t);
  let total = 0, prev = s;
  $('tripStops').innerHTML = its.length ? its.map((it, i) => {
    const d = prev ? km(prev, it) : 0; total += d; prev = it;
    return `<li><span><button class="nm" data-go="${esc(it.id)}">${esc(it.name)}</button><br><span class="km">${i === 0 && !s ? 'start' : '+ ' + fmtKm(d)} · ${esc(TYPES[it.type].l)}</span></span><span class="ctl"><button data-up="${i}" aria-label="Posunout výš">&#8593;</button><button data-dn="${i}" aria-label="Posunout níž">&#8595;</button><a href="https://maps.apple.com/?daddr=${it.lat},${it.lng}&dirflg=d" target="_blank" rel="noopener" aria-label="Navigovat v Apple Mapách" title="Navigovat sem">&#10148;</a><button data-rm="${esc(it.id)}" aria-label="Odebrat">&#215;</button></span></li>`;
  }).join('') : '<li class="empty" style="display:block">Okruh je prázdný. Přidej body z okolí níže nebo z mapy přes „Do okruhu“.</li>';
  const links = gmapsLinks(t);
  $('tripSum').innerHTML = its.length
    ? `<p><b>${its.length} ${plural(its.length,'zastávka','zastávky','zastávek')} · ${fmtKm(total)}</b> vzdušnou čarou (po silnici bude cesta delší).</p>` +
      (links.length ? `<p>${links.map((u,i) => `<a href="${esc(u)}" target="_blank" rel="noopener">Otevřít v Google Mapách${links.length > 1 ? ` (část ${i+1})` : ''}</a>`).join('<br>')}</p>` : '')
    : '';
  // čára a čísla v mapě
  const pts = (s ? [s] : []).concat(its).map(p => [p.lat, p.lng]);
  if (pts.length > 1) L.polyline(pts, {color:'#10232c', weight:3, opacity:.75, dashArray:'6 6'}).addTo(tripLayer);
  its.forEach((it, i) => L.marker([it.lat, it.lng], {icon:L.divIcon({className:'stopnum', html:String(i+1), iconSize:[24,24]}), interactive:false, zIndexOffset:500}).addTo(tripLayer));
  renderNear();
}

function nearOrigin() {
  if (st.nearPt) return {p:st.nearPt, label:`od místa ${st.nearPt.name}`};
  return st.me ? {p:st.me, label:'od tvé polohy'} : {p:map.getCenter(), label:'od středu mapy (pro vzdálenosti od sebe klepni na ◉ v mapě)'};
}
function renderNear() {
  if (st.tab !== 'trip') return;
  const {p, label} = nearOrigin(), lim = +$('nearKm').value, t = curTrip();
  const rows = live().filter(it => matches(it) && inMonths(it)).map(it => ({it, d:km(p, it)})).filter(r => r.d <= lim).sort((a,b) => a.d - b.d).slice(0,60);
  $('nearFrom').textContent = `Body pro zvolené měsíce a filtry, ${label}.`;
  $('nearList').innerHTML = rows.length ? rows.map(({it,d}) => {
    const inT = t && t.stops.includes(it.id);
    return `<li><span class="dot" style="background:${TYPES[it.type].hex};margin-top:0"></span><button class="nm" data-go="${esc(it.id)}">${esc(it.name)}</button><span class="km">${fmtKm(d)}</span><button class="sm add" data-tog="${esc(it.id)}" aria-label="${inT ? 'Odebrat z okruhu' : 'Přidat do okruhu'}">${inT ? '&#10003;' : '+'}</button></li>`;
  }).join('') : `<li class="empty">V tomto okruhu nic není. Zvětši vzdálenost, změň měsíc nebo filtry, případně posuň mapu.</li>`;
}

$('nearKm').addEventListener('change', renderNear);
$('nearList').addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) { goTo(g.dataset.go); return; }
  const a = e.target.closest('[data-tog]'); if (a) toggleStop(a.dataset.tog);
});
$('tripStops').addEventListener('click', e => {
  const t = curTrip(); if (!t) return;
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.go) { goTo(b.dataset.go); return; }
  const ids = stopItems(t).map(it => it.id);
  if (b.dataset.rm) { saveTrip({...t, stops:ids.filter(i => i !== b.dataset.rm)}); return; }
  const i = +(b.dataset.up ?? b.dataset.dn), j = b.dataset.up !== undefined ? i - 1 : i + 1;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]]; saveTrip({...t, stops:ids});
});
$('tripSel').addEventListener('change', e => { st.trip = e.target.value || null; saveUi(); renderTrip(); fitTrip(); });
$('tripNew').addEventListener('click', () => {
  const t = cleanTrip({id:uid('t'), name:`Okruh ${new Date().toLocaleDateString('cs-CZ')}`, stops:[]});
  saveTrip(t); setTimeout(() => $('tripName').select(), 50);
});
$('tripName').addEventListener('change', e => { const t = curTrip(); if (t) saveTrip({...t, name:e.target.value.trim() || 'Bez názvu'}); });
$('tripMe').addEventListener('click', () => locate(true, me => { const t = ensureTrip(); saveTrip({...t, start:{lat:+me.lat.toFixed(5), lng:+me.lng.toFixed(5)}}); }));
$('tripSort').addEventListener('click', () => {
  const t = curTrip(); if (!t) return;
  const ordered = optimize(stopItems(t), tripStart(t));
  saveTrip({...t, stops:ordered.map(it => it.id)});
});
let tripDelArm = false;
$('tripDel').addEventListener('click', () => {
  const t = curTrip(); if (!t) return;
  if (!tripDelArm) { tripDelArm = true; $('tripDel').textContent = 'Opravdu smazat okruh?'; setTimeout(() => { tripDelArm = false; $('tripDel').textContent = 'Smazat tento okruh'; }, 4000); return; }
  tripDelArm = false; $('tripDel').textContent = 'Smazat tento okruh';
  st.trip = null; saveUi(); saveItem({...t, deleted:true});
});
function fitTrip() {
  const t = curTrip(); if (!t) return;
  const pts = stopItems(t).map(it => [it.lat, it.lng]); const s = tripStart(t); if (s) pts.push([s.lat, s.lng]);
  if (pts.length) map.fitBounds(pts, {padding:[40,40], maxZoom:12});
}

// ---------- vyhledávání (moje body + místa z OpenStreetMap / Nominatim)
const searchLayer = L.layerGroup().addTo(map);
let placeReq = 0, lastPlaces = [], curPlace = null;
function ownMatches(q) {
  q = q.toLowerCase();
  const t = normTag(q);
  return live().filter(it => [it.name, it.latin, it.note].join(' ').toLowerCase().includes(q.replace(/^#/, '')) || (t && it.tags.some(x => x.startsWith(t)))).slice(0, 6);
}
function renderSearch(q, places, state) {
  const own = q.length >= 2 ? ownMatches(q) : [];
  let h = '';
  if (own.length) h += '<li class="h">Moje body</li>' + own.map(it => `<li><button type="button" data-own="${esc(it.id)}"><span class="dot" style="background:${TYPES[it.type].hex}"></span><span>${esc(it.name)}<small>${esc(TYPES[it.type].l)}${it.latin ? ' · ' + esc(it.latin) : ''}</small></span></button></li>`).join('');
  if (places && places.length) h += '<li class="h">Místa na mapě</li>' + places.map((p,i) => `<li><button type="button" data-pl="${i}"><span>${esc(p.name)}<small>${esc(p.desc)}</small></span></button></li>`).join('');
  else if (state === 'loading') h += '<li class="h">Hledám místa…</li>';
  else if (state === 'none') h += '<li class="h">Žádné místo nenalezeno. Zkus jiný název nebo přidej zemi.</li>';
  else if (state === 'err') h += '<li class="h">Hledání míst teď nejde (jsi online?).</li>';
  else if (q.length >= 2) h += `<li><button type="button" class="more" data-find="1">Hledat „${esc(q)}“ na mapě světa</button></li>`;
  $('sres').innerHTML = h;
}
$('sq').addEventListener('input', () => { lastPlaces = []; renderSearch($('sq').value.trim()); });
$('sq').addEventListener('focus', () => { const q = $('sq').value.trim(); if (q) renderSearch(q, lastPlaces, lastPlaces.length ? '' : undefined); });
$('searchBar').addEventListener('submit', e => { e.preventDefault(); findPlaces(); });
async function findPlaces() {
  const q = $('sq').value.trim(); if (q.length < 2) return;
  const my = ++placeReq; renderSearch(q, null, 'loading');
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&accept-language=cs&q=${encodeURIComponent(q)}`).then(r => r.json());
    if (my !== placeReq) return;
    lastPlaces = (r || []).map(p => {
      const parts = String(p.display_name || '').split(', ');
      return {name:p.name || parts[0], desc:parts.slice(p.name ? 1 : 1).join(', '), lat:+p.lat, lng:+p.lon, bb:p.boundingbox};
    });
    renderSearch(q, lastPlaces, lastPlaces.length ? '' : 'none');
  } catch (e) { if (my === placeReq) renderSearch(q, null, 'err'); }
}
$('sres').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.find) { findPlaces(); return; }
  $('sres').innerHTML = ''; $('sq').blur();
  if (b.dataset.own) { goTo(b.dataset.own); return; }
  const p = lastPlaces[+b.dataset.pl]; if (p) showPlace(p);
});
function showPlace(p) {
  searchLayer.clearLayers(); clickLayer.clearLayers(); curPlace = p;
  if (mobile()) sheet(false);
  const bb = (p.bb || []).map(Number);
  if (bb.length === 4 && Math.abs(bb[1] - bb[0]) > 0.002) map.flyToBounds([[bb[0], bb[2]], [bb[1], bb[3]]], {maxZoom:15, duration:.8});
  else map.flyTo([p.lat, p.lng], 15, {duration:.8});
  const html = `<div class="pop"><h3>${esc(p.name)}</h3><div class="tags">${esc(p.desc)}</div><div class="pa"><button data-padd="1">Přidat sem bod</button><button data-pnear="1">Co je v okolí</button><button data-pclose="1">Zavřít</button></div></div>`;
  const mk = L.circleMarker([p.lat, p.lng], {bubblingMouseEvents:false, radius:10, color:'#fff', weight:3, fillColor:'#c0233f', fillOpacity:1}).bindPopup(html, {maxWidth:300}).addTo(searchLayer);
  setTimeout(() => mk.openPopup(), 900);
}
map.on('popupopen', ev => {
  ev.popup.getElement().addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !curPlace) return;
    if (b.dataset.padd && pickForForm) { map.closePopup(); finishPick(L.latLng(curPlace.lat, curPlace.lng)); }
    else if (b.dataset.padd) { map.closePopup(); const place = [curPlace.name, ...String(curPlace.desc).split(', ').slice(0,2)].filter(Boolean).join(', '), pre = picking && pickPreset; if (picking) setPick(false); openForm(null, L.latLng(curPlace.lat, curPlace.lng), pre ? {...pre, place, name:curPlace.name ? `${pre.name} – ${curPlace.name}` : pre.name} : {name:curPlace.name, place}); }
    else if (b.dataset.pnear) { map.closePopup(); st.nearPt = {lat:curPlace.lat, lng:curPlace.lng, name:curPlace.name}; setTab('trip'); }
    else if (b.dataset.pclose) { map.closePopup(); searchLayer.clearLayers(); clickLayer.clearLayers(); curPlace = null; $('sq').value = ''; }
  });
});
document.addEventListener('click', e => { if (!e.target.closest('#searchBar')) $('sres').innerHTML = ''; });

// ---------- dialogy
function show(id) { $(id).classList.remove('hide'); }
function hide(id) { $(id).classList.add('hide'); }
document.querySelectorAll('.ov').forEach(o => o.addEventListener('click', e => { if (e.target === o) hide(o.id); }));
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (draw && document.querySelectorAll('.ov:not(.hide)').length === 0) { $('dwCancel').click(); return; }
  if (picking) setPick(false);
  if (pickForForm) { endPick(); return; }
  $('sres').innerHTML = '';
  document.querySelectorAll('.ov').forEach(o => hide(o.id));
});

// ---------- výskyty z GBIF
const GBIF = 'https://api.gbif.org/v1';
const occLayer = L.layerGroup().addTo(map);
let occ = null, densLayer = null, sugTimer = null, occReq = 0;
$('gbifBtn').addEventListener('click', () => {
  const open = $('gbifBar').classList.contains('hide');
  $('gbifBar').classList.toggle('hide', !open); $('gbifBtn').classList.toggle('on', open);
  if (open) { if (mobile()) sheet(false); setTimeout(() => $('gbifQ').focus(), 30); }
});
$('gbifQ').addEventListener('input', () => {
  clearTimeout(sugTimer);
  const q = $('gbifQ').value.trim();
  if (q.length < 3) { $('gbifSug').innerHTML = ''; return; }
  sugTimer = setTimeout(() => suggest(q), 300);
});
// žádní pavouci (přání uživatelky): nenabízet, nehledat jejich výskyty ani fotky; platí i pro příbuzné, kteří tak vypadají
const NO_ORDERS = new Set(['Araneae','Opiliones','Amblypygi','Solifugae']);
const isSpider = x => NO_ORDERS.has(x.order) || NO_ORDERS.has(x.canonicalName);
const SPIDER_CS = /(?<!\p{L})(pavou(k|ci|ka|ků|kem|kům)|sklípkan\p{L}*|sekáč(i|e|ů)?)(?!\p{L})/iu, SPIDER_EN = /\b(spiders?|tarantulas?|harvestm[ae]n)\b(?! (monkey|crab|plant|lil|orchid))/i;
const spiderText = p => (p.lang === 'cs' ? SPIDER_CS : SPIDER_EN).test(p.title + '. ' + p.full.slice(0, 250));
async function gbifSpecies(q) {
  const r = await fetch(`${GBIF}/species/search?q=${encodeURIComponent(q)}&datasetKey=d7dddbf4-2cf0-4f39-9b2a-bb099caae36c&status=ACCEPTED&limit=12`).then(r => r.json());
  return (r.results || []).filter(x => ['SPECIES','SUBSPECIES','GENUS'].includes(x.rank) && !isSpider(x));
}
const vern = (x, lang) => (x.vernacularNames || []).find(v => v.language === lang)?.vernacularName || '';
async function suggest(q) {
  try {
    const res = (await gbifSpecies(q)).slice(0,8);
    $('gbifSug').innerHTML = res.length ? res.map(x => {
      const cz = vern(x, 'ces') || vern(x, 'eng');
      const key = x.nubKey || x.key;
      return `<li><button data-k="${esc(key)}" data-s="${esc(x.canonicalName || x.scientificName)}" data-n="${esc(cz)}">${cz ? esc(cz) + ' · ' : ''}<i>${esc(x.canonicalName || x.scientificName)}</i></button></li>`;
    }).join('') : '<li class="empty">Nic nenalezeno. Zkus latinský název.</li>';
  } catch (e) { $('gbifSug').innerHTML = '<li class="empty">Databáze GBIF teď nejde načíst (jsi online?).</li>'; }
}
$('gbifSug').addEventListener('click', e => {
  const b = e.target.closest('button[data-k]'); if (!b) return;
  selectOcc({key:b.dataset.k, sci:b.dataset.s, name:b.dataset.n});
});
async function openOccByName(sci) {
  $('gbifBar').classList.remove('hide'); $('gbifBtn').classList.add('on');
  try {
    const r = await fetch(`${GBIF}/species/match?name=${encodeURIComponent(sci)}`).then(r => r.json());
    if (isSpider(r)) { $('gbifInfo').classList.remove('hide'); $('gbifInfo').textContent = 'Pavouky aplikace neukazuje.'; }
    else if (r.usageKey) selectOcc({key:String(r.usageKey), sci:r.canonicalName || sci, name:''});
    else { $('gbifQ').value = sci; suggest(sci); }
  } catch (e) { $('gbifInfo').classList.remove('hide'); $('gbifInfo').textContent = 'Databáze GBIF teď nejde načíst.'; }
}
function selectOcc(o) {
  occ = o; $('gbifSug').innerHTML = ''; $('gbifQ').value = o.name ? `${o.name} (${o.sci})` : o.sci;
  refreshOcc();
}
async function refreshOcc() {
  if (!occ) return;
  const my = ++occReq;
  occLayer.clearLayers();
  if (densLayer) { map.removeLayer(densLayer); densLayer = null; }
  const info = $('gbifInfo'); info.classList.remove('hide');
  densLayer = L.tileLayer(`https://api.gbif.org/v2/map/occurrence/density/{z}/{x}/{y}@1x.png?taxonKey=${encodeURIComponent(occ.key)}&bin=hex&hexPerTile=40&style=classic.poly`, {opacity:allYear() ? .8 : .35, maxZoom:18, attribution:'Výskyty &copy; <a href="https://www.gbif.org">GBIF</a>'}).addTo(map);
  if (allYear()) { setOccInfo('Celoroční hustota všech záznamů.'); return; }
  info.textContent = 'Načítám výskyty…';
  const b = map.getBounds();
  const S = Math.max(-90, b.getSouth()), N = Math.min(90, b.getNorth());
  let W = b.getWest(), E = b.getEast();
  if (E - W >= 360) { W = -180; E = 180; } else { W = ((W + 540) % 360) - 180; E = ((E + 540) % 360) - 180; }
  const lonPart = W <= E ? `&decimalLongitude=${W.toFixed(3)},${E.toFixed(3)}` : '';
  const monthPart = [...st.months].map(m => `&month=${m}`).join('');
  try {
    const url = `${GBIF}/occurrence/search?taxonKey=${encodeURIComponent(occ.key)}${monthPart}&hasCoordinate=true&hasGeospatialIssue=false&occurrenceStatus=PRESENT&decimalLatitude=${S.toFixed(3)},${N.toFixed(3)}${lonPart}&limit=300`;
    const r = await fetch(url).then(r => r.json());
    if (my !== occReq) return;
    for (const o of r.results || []) {
      const when = o.eventDate ? String(o.eventDate).slice(0,10) : (o.year || '');
      const html = `<div class="pop"><h3>${esc(occ.name || occ.sci)}</h3><div class="lt">${esc(o.scientificName || occ.sci)}</div><p>${esc(when)}${o.locality ? ' · ' + esc(o.locality) : ''}${o.country ? ' · ' + esc(o.country) : ''}</p><p><a href="https://www.gbif.org/occurrence/${esc(o.key)}" target="_blank" rel="noopener">Záznam v GBIF</a></p><div class="pa"><button data-save-occ="${+o.decimalLatitude},${+o.decimalLongitude}">Uložit jako můj bod</button></div></div>`;
      L.circleMarker([o.decimalLatitude, o.decimalLongitude], {bubblingMouseEvents:false, radius:4, color:'#0b4f63', weight:1, fillColor:'#2bb5d6', fillOpacity:.85}).bindPopup(html).addTo(occLayer);
    }
    const n = (r.results || []).length, tot = r.count || 0;
    const mtxt = [...st.months].sort((a,b)=>a-b).map(m => MS[m-1]).join(', ');
    setOccInfo(`${mtxt}: ${tot.toLocaleString('cs-CZ')} ${plural(tot,'záznam','záznamy','záznamů')} v tomto výřezu${tot > n ? `, zobrazeno ${n}` : ''}.`);
  } catch (e) { if (my === occReq) setOccInfo('Výskyty se nepodařilo načíst (jsi online?).'); }
}
function setOccInfo(text) {
  $('gbifInfo').innerHTML = `<span>${esc(text)}</span><button id="occHere">Načíst pro tento výřez</button><button id="occOff">Skrýt</button>`;
}
$('gbifInfo').addEventListener('click', e => {
  if (e.target.id === 'occHere') refreshOcc();
  if (e.target.id === 'occOff') {
    occ = null; occLayer.clearLayers(); if (densLayer) { map.removeLayer(densLayer); densLayer = null; }
    $('gbifInfo').classList.add('hide'); $('gbifQ').value = ''; $('gbifBar').classList.add('hide'); $('gbifBtn').classList.remove('on');
  }
});
map.on('popupopen', ev => {
  ev.popup.getElement().addEventListener('click', e => {
    const b = e.target.closest('[data-save-occ]'); if (!b || !occ) return;
    const [la, lo] = b.dataset.saveOcc.split(',').map(Number);
    map.closePopup();
    openForm(null, L.latLng(la, lo), {type:'priroda', name:occ.name || occ.sci, latin:occ.sci});
  });
});

// ---------- oblasti výskytu nakreslené rukou (patří ke kartě druhu)
// oblast = {id, name, rings:[[[lat,lng],…],…], countries:[]}; každý tah myší je jeden uzavřený obrys
const areaLayer = L.layerGroup().addTo(map);
const areaShapes = new Map();                  // „druh|oblast“ -> tvar v mapě
const wind = r => r.reduce((s,p,i) => { const q = r[(i + 1) % r.length]; return s + p[1] * q[0] - q[1] * p[0]; }, 0);
const areaStyle = hex => ({color:hex, weight:2.5, opacity:.9, fillColor:hex, fillOpacity:.22, fillRule:'nonzero', bubblingMouseEvents:false});
const inRing = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[0] > p.lat) !== (b[0] > p.lat) && p.lng < (b[1] - a[1]) * (p.lat - a[0]) / (b[0] - a[0]) + a[1]) c = !c; } return c; };
const nAreas = n => `${n} ${plural(n, 'oblast', 'oblasti', 'oblastí')}`;
function areaInPlace(a) {
  const w = st.where; if (!w) return true;
  if (w === 'near') return !st.near || a.rings.some(r => inRing(st.near, r) || r.some(p => km(st.near, {lat:p[0], lng:p[1]}) <= st.nearKm));
  return w[0] === 'c' && a.countries.includes(w.slice(2));
}
function areaVisible(sp, m) {
  if (!st.types.priroda || (st.group && sp.group !== st.group) || (st.hab && !sp.habitat.includes(st.hab)) || (st.pStatus && sp.status !== st.pStatus)) return false;
  if (st.months.size && m && !m.some(x => st.months.has(x))) return false;
  if (!st.q) return true;
  const q = st.q.toLowerCase(); if (q.startsWith('#')) { const t = normTag(q); return !t || sp.tags.some(x => x.startsWith(t)); }
  return fold([sp.name, sp.latin, sp.note, ...sp.tags, ...sp.areas.map(a => a.name)].join(' ')).includes(fold(q));
}
// vykreslí oblasti pod body a vrátí řádky do seznamu vedle mapy
function renderAreas() {
  areaLayer.clearLayers(); areaShapes.clear(); const rows = [];
  for (const sp of species()) {
    if (!sp.areas.length || !areaVisible(sp, spMonths(sp))) continue;
    const hex = GHEX[sp.group] || '#17955a';
    for (const a of sp.areas) {
      if (!areaInPlace(a) || (draw && draw.sp === sp.id && draw.id === a.id)) continue;
      const s = L.polygon(a.rings.map(r => [r]), areaStyle(hex)).bindTooltip(`${sp.name} – ${a.name}`, {sticky:true});
      s.on('click', e => { if (picking || pickForForm) { map.fire('click', e); return; } openAreaPop(sp.id, a.id, e.latlng); });
      s.addTo(areaLayer); s.bringToBack(); areaShapes.set(`${sp.id}|${a.id}`, s);
      rows.push(`<li><button data-ar="${esc(sp.id)}|${esc(a.id)}"><span class="dot" style="background:${hex};border-radius:3px"></span><span class="nm">${esc(sp.name)}</span><span class="mo">${esc(a.name)} · nakreslená oblast</span></button></li>`);
    }
  }
  return rows;
}
function openAreaPop(spId, id, ll) {
  const sp = store[spId], a = sp?.areas.find(x => x.id === id); if (!a) return;
  L.popup({maxWidth:300}).setLatLng(ll).setContent(`<div class="pop"><h3>${esc(sp.name)}</h3>${sp.latin ? `<div class="lt">${esc(sp.latin)}</div>` : ''}<div class="tags">${esc([a.name, ...a.countries].join(' · '))}</div><div class="pa"><button data-card="${esc(spId)}">Karta druhu</button><button data-ared="${esc(spId)}|${esc(id)}">Upravit oblast</button></div></div>`).openOn(map);
}
function goArea(spId, id) {
  const sp = store[spId], a = sp?.areas.find(x => x.id === id); if (!a) return;
  if (st.view !== 'map') setView('map');
  if (!areaShapes.has(`${spId}|${id}`)) {       // skrytá filtrem: zruš filtry, ať je vidět
    Object.assign(st, {group:'', hab:'', q:'', pStatus:'', where:'', months:new Set()}); st.types.priroda = true;
    for (const x of ['fGroup','fHab','q','fStat']) $(x).value = ''; render();
  }
  if (mobile()) sheet(false);
  const b = L.latLngBounds(a.rings.flat()); map.fitBounds(b, {padding:[50,50], maxZoom:14});
  setTimeout(() => { if (st.view === 'map' && !draw) openAreaPop(spId, id, b.getCenter()); }, 500);
}
$('list').addEventListener('click', e => { const b = e.target.closest('[data-ar]'); if (b) goArea(...b.dataset.ar.split('|')); });
map.on('popupopen', ev => ev.popup.getElement().addEventListener('click', e => { const b = e.target.closest('[data-ared]'); if (b) { map.closePopup(); startDraw(...b.dataset.ared.split('|')); } }));

// ---- kreslení
let draw = null, stroke = null;                 // draw = {sp, id, rings, isNew}, stroke = rozdělaný tah
const drawLayer = L.layerGroup().addTo(map);
function startDraw(spId, id) {
  const sp = store[spId]; if (!sp || sp.deleted) return; const a = id && sp.areas.find(x => x.id === id);
  if (st.view !== 'map') setView('map'); if (mobile()) sheet(false);
  map.closePopup(); setTimeout(() => map.closePopup(), 520);
  draw = {sp:spId, id:a?.id || uid('a'), rings:a ? a.rings.map(r => [...r]) : [], isNew:!a, before:a ? JSON.stringify(a.rings) : '[]'};
  $('dwName').value = a?.name || `Oblast ${sp.areas.length + 1}`; $('dwTitle').textContent = `${a ? 'Upravit oblast' : 'Kde žije'} – ${sp.name}`; if (!a && sp.group === 'rostliny') $('dwTitle').textContent = `Kde roste – ${sp.name}`;
  $('dwDel').classList.toggle('hide', !a); $('dwDel').textContent = 'Smazat oblast'; $('dwMsg').textContent = '';
  document.body.classList.add('drawing'); $('drawBar').classList.remove('hide');
  if (a) map.fitBounds(L.latLngBounds(a.rings.flat()), {padding:[60,60], maxZoom:14});
  drawMode(true); renderAreas(); redraw();
}
function endDraw() { draw = null; stroke = null; drawMode(false); document.body.classList.remove('drawing'); $('drawBar').classList.add('hide'); drawLayer.clearLayers(); render(); }
function drawMode(on) {
  document.body.classList.toggle('pen', on);
  $('dwPen').setAttribute('aria-pressed', on); $('dwPan').setAttribute('aria-pressed', !on);
  map.dragging[on ? 'disable' : 'enable'](); map.doubleClickZoom[on ? 'disable' : 'enable'](); if (map.boxZoom) map.boxZoom[on ? 'disable' : 'enable']();
}
function redraw() {
  drawLayer.clearLayers(); if (!draw) return; const hex = GHEX[store[draw.sp].group] || '#17955a';
  if (draw.rings.length) L.polygon(draw.rings.map(r => [r]), {...areaStyle(hex), interactive:false}).addTo(drawLayer);
  if (stroke && stroke.pts.length > 1) L.polyline(stroke.pts.map(p => p.ll), {color:hex, weight:3, interactive:false}).addTo(drawLayer);
  $('dwUndo').disabled = !draw.rings.length; $('dwSave').disabled = !draw.rings.length;
}
const mapEl = map.getContainer(), fingers = new Set();
mapEl.addEventListener('pointerdown', e => {
  if (!draw || !document.body.classList.contains('pen') || e.target.closest('.leaflet-control')) return;
  fingers.add(e.pointerId);
  if (fingers.size > 1) { stroke = null; redraw(); return; }           // dva prsty = přiblížení, ne kreslení
  if (e.button) return;
  stroke = {id:e.pointerId, pts:[]}; try { mapEl.setPointerCapture(e.pointerId); } catch (x) {} addPt(e);
});
function addPt(e) { const px = map.mouseEventToLayerPoint(e), l = stroke.pts[stroke.pts.length - 1]; if (l && l.px.distanceTo(px) < 3) return; stroke.pts.push({px, ll:map.layerPointToLatLng(px)}); }
mapEl.addEventListener('pointermove', e => { if (!stroke || e.pointerId !== stroke.id) return; addPt(e); redraw(); });
const liftPen = e => {
  fingers.delete(e.pointerId); if (!stroke || e.pointerId !== stroke.id) return; const s = stroke; stroke = null;
  if (e.type === 'pointerup' && draw) {
    let tol = 2, px = s.pts.map(p => p.px), sm = L.LineUtil.simplify(px, tol); while (sm.length > 250) sm = L.LineUtil.simplify(px, tol *= 1.5);
    const b = L.bounds(px.length ? px : [[0,0]]), sz = b.getSize();
    if (sm.length >= 3 && Math.max(sz.x, sz.y) > 12) {
      let ring = sm.map(p => { const l = map.layerPointToLatLng(p); return [Math.max(-85, Math.min(85, l.lat)), l.lng]; });
      const mid = ring.reduce((a,p) => a + p[1], 0) / ring.length, sh = Math.round(mid / 360) * 360;     // mapa světa se opakuje, ulož základní kopii
      ring = ring.map(p => [+p[0].toFixed(4), +(p[1] - sh).toFixed(4)]); if (wind(ring) < 0) ring.reverse();
      if (sh) map.panTo([map.getCenter().lat, map.getCenter().lng - sh], {animate:false});
      draw.rings.push(ring); $('dwMsg').textContent = 'Můžeš přikreslit další část, nebo uložit.';
    } else $('dwMsg').textContent = 'Drž tlačítko myši a objeď oblast dokola.';
  }
  redraw();
};
mapEl.addEventListener('pointerup', liftPen); mapEl.addEventListener('pointercancel', liftPen);
$('dwPen').addEventListener('click', () => drawMode(true)); $('dwPan').addEventListener('click', () => drawMode(false));
$('dwUndo').addEventListener('click', () => { draw.rings.pop(); redraw(); });
$('dwCancel').addEventListener('click', () => {
  if (JSON.stringify(draw.rings) !== draw.before && $('dwCancel').dataset.sure !== '1') { $('dwCancel').dataset.sure = '1'; $('dwCancel').textContent = 'Zahodit?'; setTimeout(() => { $('dwCancel').dataset.sure = ''; $('dwCancel').textContent = 'Zrušit'; }, 3000); return; }
  $('dwCancel').dataset.sure = ''; $('dwCancel').textContent = 'Zrušit'; const id = draw.sp; endDraw(); openSpecies(id);
});
$('dwDel').addEventListener('click', () => {
  if ($('dwDel').textContent !== 'Opravdu smazat?') { $('dwDel').textContent = 'Opravdu smazat?'; return; }
  const sp = store[draw.sp], id = draw.id; endDraw(); saveItem({...sp, areas:sp.areas.filter(a => a.id !== id)}); openSpecies(sp.id);
});
$('dwSave').addEventListener('click', () => {
  const sp = store[draw.sp], old = sp.areas.find(a => a.id === draw.id), same = JSON.stringify(draw.rings) === draw.before;
  const a = {id:draw.id, name:$('dwName').value.trim().slice(0, 120) || 'Oblast', rings:draw.rings, countries:same && old ? old.countries : []};
  endDraw(); saveItem({...sp, areas:old ? sp.areas.map(x => x.id === a.id ? a : x) : [...sp.areas, a]}); openSpecies(sp.id); areaCountries(sp.id, a.id);
});
// do kterých zemí oblast zasahuje: zeptá se na střed a pár míst uvnitř (nejvýš 1 dotaz za sekundu)
async function areaCountries(spId, id) {
  const a0 = store[spId]?.areas.find(a => a.id === id); if (!a0 || a0.countries.length || !navigator.onLine) return;
  const key = JSON.stringify(a0.rings), pts = [];
  for (const r of [...a0.rings].sort((x,y) => Math.abs(wind(y)) - Math.abs(wind(x))).slice(0, 3)) {
    const b = L.latLngBounds(r), c = {lat:r.reduce((s,p) => s + p[0], 0) / r.length, lng:r.reduce((s,p) => s + p[1], 0) / r.length};
    const cand = [c, ...[[.25,.25],[.25,.75],[.75,.25],[.75,.75]].map(([u,v]) => ({lat:b.getSouth() + u * (b.getNorth() - b.getSouth()), lng:b.getWest() + v * (b.getEast() - b.getWest())}))];
    pts.push(...cand.filter(p => inRing(p, r)).slice(0, a0.rings.length > 1 ? 3 : 5));
  }
  const set = new Set();
  for (const p of pts) {
    const wait = 1100 - (Date.now() - lastRev); if (wait > 0) await new Promise(r => setTimeout(r, wait)); lastRev = Date.now();
    try { const c = (await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=3&accept-language=cs&lat=${p.lat.toFixed(4)}&lon=${p.lng.toFixed(4)}`).then(r => r.json())).address?.country; if (c) set.add(c); } catch (e) { return; }
  }
  const sp = store[spId], a = sp?.areas.find(x => x.id === id);
  if (a && set.size && JSON.stringify(a.rings) === key) saveItem({...sp, areas:sp.areas.map(x => x.id === id ? {...x, countries:[...set]} : x)});
}

// ---------- atlas (encyklopedie druhů; místo na mapě je nepovinné)
const GICO = {savci:'🦌', ptaci:'🐦', more:'🐋', plazi:'🦎', ryby:'🐟', hmyz:'🦋', rostliny:'🌿'};
const GHEX = {savci:'#9a5b2b', ptaci:'#0b6e8a', more:'#2b4fa8', plazi:'#5d7a1f', ryby:'#0891b2', hmyz:'#c26a00', rostliny:'#17955a'};
// česká jména druhů, jejichž ukázkové body se jmenují podle události, ne podle druhu
const SAMPLE_NAMES = {'connochaetes taurinus':'Pakůň žíhaný', 'ursus arctos':'Medvěd hnědý', 'photinus carolinus':'Synchronní světluška',
  'prunus serrulata':'Sakura ozdobná', 'lavandula angustifolia':'Levandule lékařská', 'tulipa gesneriana':'Tulipán zahradní'};
const pointsOf = sp => live().filter(it => it.sp === sp.id);
// měsíce druhu: vlastní, jinak sjednocené z jeho míst; null = nevíme
function spMonths(sp, pts = pointsOf(sp)) {
  if (sp.months.length) return sp.months;
  if (!pts.length) return null;
  if (pts.some(p => !p.months.length)) return [1,2,3,4,5,6,7,8,9,10,11,12];
  return [...new Set(pts.flatMap(p => p.months))].sort((a,b) => a-b);
}
const spMonthsText = m => !m ? 'měsíce nezadané' : m.length === 12 ? 'celoročně' : [...m].sort((a,b) => a-b).map(x => MS[x-1]).join(', ');
const spId = (latin, name) => latin ? 'sp_' + spKey(latin) : 'sp_n_' + spKey(name);
const findSpecies = latin => { const k = spKey(latin); return k ? species().find(s => spKey(s.latin) === k) : null; };

// připojí přírodní body s latinským názvem ke kartám druhů; chybějící karty založí.
// Karta má id odvozené z latinského názvu a updated = 1, takže na všech zařízeních vznikne stejná a tvoje úpravy ji vždy přebijí.
function linkSpecies() {
  let made = 0;
  const byLatin = new Map(species().map(s => [spKey(s.latin), s.id]));
  for (const it of live()) {
    if (it.type !== 'priroda') { if (it.sp) it.sp = ''; continue; }
    if (it.sp && store[it.sp] && store[it.sp].kind === 'species') continue;   // i smazaná karta: znovu ji nezakládej
    const k = spKey(it.latin); it.sp = '';
    if (!k) continue;
    const id = byLatin.get(k) || spId(it.latin);
    if (!store[id]) {
      store[id] = cleanSpecies({id, name:SAMPLE_NAMES[k.replace(/_/g, ' ')] || it.name.replace(/\s+[–-]\s.*$|\s*\(.*\)\s*$/g, ''), latin:it.latin, group:it.group, habitat:it.habitat, updated:1});
      dirty.add(id); byLatin.set(k, id); made++;
    }
    it.sp = id;
  }
  return made;
}

function spMatches(sp, pts, skip) {
  if (skip !== 'group' && st.aGroup && sp.group !== st.aGroup) return false;
  if (st.aHab && !sp.habitat.includes(st.aHab)) return false;
  if (st.aStatus && sp.status !== st.aStatus) return false;
  if (st.where && !pts.some(inPlace) && !sp.areas.some(areaInPlace)) return false;
  if (st.aq) {
    const q = st.aq.toLowerCase();
    if (q.startsWith('#')) { const t = normTag(q); if (t && !sp.tags.some(x => x.startsWith(t))) return false; }
    else if (!fold([sp.name, sp.latin, sp.order, sp.family, sp.genus, sp.note, sp.winter, sp.food, sp.heal, sp.healNote, ...sp.healPart.map(k => PARTS[k]), ...(sp.group === 'rostliny' ? [] : sp.day.map(k => DAYT[k])), sp.actNote, sp.dangerNote, DANGER[sp.danger]?.[0], ...sp.dangerHow.map(k => dhow(sp.group)[k] || ''), ...sp.tags, ...sp.notes.flatMap(n => [n.text, n.src]), ...pts.flatMap(p => [p.name, p.note, ...Object.values(p.f)])].join(' ')).includes(fold(q))) return false;
  }
  return true;
}
const inSpMonths = (m, set) => !set.size || (!!m && m.some(x => set.has(x)));
// vlastní fotka má přednost před fotkou z internetu
const ownUrl = new Map();                    // id druhu -> adresa vlastní fotky v tomto zařízení
const spImg = sp => (sp.own && ownUrl.get(sp.id)) || (isHttps(sp.photo) ? sp.photo : '');
const photoBox = (sp, ico, hex, cls) => { const u = spImg(sp);
  return `<span class="ph ${cls || ''}" style="--g:${hex}"><span class="ico" aria-hidden="true">${ico}</span>${u ? `<img src="${esc(u)}" alt=""${u.startsWith('blob:') ? '' : ' loading="lazy" crossorigin="anonymous"'}>` : ''}</span>`; };
const spPhoto = (sp, cls) => photoBox(sp, GICO[sp.group] || '🔎', GHEX[sp.group] || '#5b6d74', cls);
const spBar = (m, set) => `<span class="mbar" aria-hidden="true">${MS.map((x,i) => `<i class="${m && m.includes(i+1) ? 'y' : ''}${set.has(i+1) ? ' now' : ''}"></i>`).join('')}</span>`;
const STAT = {seen:'Viděla jsem', want:'Chci vidět'};

function renderAtlas() {
  const byS = new Map();
  for (const it of live()) if (it.sp) byS.has(it.sp) ? byS.get(it.sp).push(it) : byS.set(it.sp, [it]);
  const all = species().map(sp => { const pts = byS.get(sp.id) || []; return {sp, pts, m:spMonths(sp, pts)}; });
  const set = st.aMonths;
  const fit = all.filter(r => spMatches(r.sp, r.pts));
  const vis = fit.filter(r => inSpMonths(r.m, set)).sort((a,b) => a.sp.name.localeCompare(b.sp.name, 'cs'));
  if (st.view === 'atlas') {
    document.querySelectorAll('#months button[data-m]').forEach(b => {
      const mm = +b.dataset.m;
      b.setAttribute('aria-pressed', mm === 0 ? !set.size : set.has(mm));
      b.querySelector('small').textContent = fit.filter(r => inSpMonths(r.m, new Set(mm ? [mm] : []))).length;
    });
    $('multiBtn').setAttribute('aria-pressed', st.multi);
    $('headline').textContent = 'Flóra a fauna';
  }
  const forG = all.filter(r => spMatches(r.sp, r.pts, 'group') && inSpMonths(r.m, set));
  $('aGroups').innerHTML = `<button data-g="" aria-pressed="${!st.aGroup}">Vše ${forG.length}</button>` + Object.entries(GROUPS)
    .map(([k,l]) => [k, l, forG.filter(r => r.sp.group === k).length]).filter(x => x[2] || x[0] === st.aGroup)
    .map(([k,l,n]) => `<button data-g="${k}" aria-pressed="${st.aGroup === k}">${GICO[k]} ${l} ${n}</button>`).join('');
  document.querySelectorAll('#aStatus button').forEach(b => b.setAttribute('aria-pressed', st.aStatus === b.dataset.s));
  $('aHab').value = st.aHab;
  const nf = (st.aHab ? 1 : 0) + (st.where ? 1 : 0);
  $('aFilt').textContent = nf ? `Filtry (${nf})` : 'Filtry';
  $('aFilt').setAttribute('aria-expanded', !$('aMore').classList.contains('hide'));
  const any = nf || st.aStatus || st.aGroup || st.aq || set.size;
  const unk = set.size ? fit.filter(r => !r.m).length : 0;
  const noPh = species().filter(needInfo).length;
  $('aInfo').innerHTML = `<span>${vis.length} ${plural(vis.length,'druh','druhy','druhů')}${any ? ` z ${all.length}` : ''}${unk ? ` · ${unk} bez zadaných měsíců` : ''}</span>`
    + (any ? '<button class="linkbtn" data-act="clear">Zrušit filtry</button>' : '')
    + (noPh && !filling ? `<button class="linkbtn" data-act="fill">Doplnit údaje a fotky (${noPh})</button>` : '');
  $('cards').innerHTML = vis.length ? vis.map(({sp, pts, m}) => `<li><button class="card" data-sp="${esc(sp.id)}">${spPhoto(sp)}
    ${sp.status ? `<span class="badge ${sp.status}">${sp.status === 'seen' ? '✓' : '★'}<span class="vh"> ${STAT[sp.status]}</span></span>` : ''}
    <span class="cb"><span class="nm">${esc(sp.name)}</span>${sp.latin ? `<span class="lt">${esc(sp.latin)}</span>` : ''}${spBar(m, set)}<span class="mt">${m ? '' : 'měsíce nezadané · '}${pts.length ? `${pts.length} ${plural(pts.length,'místo','místa','míst')}${sp.areas.length ? ' · ' + nAreas(sp.areas.length) : ''}` : sp.areas.length ? nAreas(sp.areas.length) : 'bez místa'}</span></span></button></li>`).join('')
    : `<li class="empty">${all.length ? 'Těmto filtrům nic neodpovídá.' : 'Zatím tu nic není. Přidej první druh tlačítkem +, stačí napsat název.'}</li>`;
  if (!$('spOv').classList.contains('hide') && curSp) { if (store[curSp] && !store[curSp].deleted) renderSpecies(); else hide('spOv'); }
}
// když se fotka nenačte, zůstane obrázek skupiny
document.addEventListener('error', e => { if (e.target.tagName === 'IMG' && e.target.closest('.ph')) {
  if (e.target.crossOrigin) { const src = e.target.src; e.target.removeAttribute('crossorigin'); e.target.src = src; }   // server nedovolí uložení, zkus jen zobrazit
  else e.target.remove();
} }, true);

// ---- karta druhu
let curSp = null, spDelArm = false;
function openSpecies(id) {
  const sp = store[id]; if (!sp || sp.deleted) return;
  curSp = id; spDelArm = false; renderSpecies(); show('spOv');
  $('spBox').scrollTop = 0; $('spBox').focus();
}
function renderSpecies() {
  const sp = store[curSp], pts = pointsOf(sp), m = spMonths(sp, pts);
  const notes = [...sp.notes.map(n => ({it:sp, n})), ...pts.flatMap(p => p.notes.map(n => ({it:p, n})))].sort((a,b) => b.n.at - a.n.at);
  const tax = [['Řád', sp.order], ['Čeleď', sp.family], ['Rod', sp.genus]].filter(x => x[1]);
  const red = (k, where) => k ? `<p class="red"><b style="background:${IUCN[k][1]}">${k}</b> ${IUCN[k][0]} <small>${where}</small></p>` : '';
  const bird = sp.group === 'ptaci';
  const atlas = bird && sp.latin ? `<p class="ln"><a href="https://atlas.birds.cz/cs?q=${encodeURIComponent(sp.latin)}" target="_blank" rel="noopener">Otevřít v Atlasu ptáků ČSO</a></p>` : '';
  const own = sp.own && ownUrl.get(sp.id);
  $('spBox').innerHTML = `<button class="close" data-act="close" aria-label="Zavřít">×</button>
  <div class="hdr">
    <div class="ha"><h2 id="spTitle">${esc(sp.name)}</h2>${sp.latin ? `<p class="lt">${esc(sp.latin)}</p>` : ''}
      ${tax.length ? `<dl class="tax">${tax.map(([k,x]) => `<dt>${k}</dt><dd>${esc(x)}</dd>`).join('')}</dl>` : ''}</div>
    <div class="hp2">${spImg(sp) ? `<button type="button" class="phb" data-lb="0" aria-label="Zvětšit fotku">${spPhoto(sp, 'side')}</button>` : spPhoto(sp, 'side')}${sp.photoLabel ? `<span class="pl1">${esc(sp.photoLabel)}</span>` : ''}${!own && isHttps(sp.photo) && isHttps(sp.photoSrc) ? `<a class="fs" href="${esc(sp.photoSrc)}" target="_blank" rel="noopener">zdroj fotky</a>` : ''}</div>
    <div class="hb"><h3>Kde se nachází</h3>
      <p class="env">${esc([GROUPS[sp.group], habsText(sp.habitat)].filter(Boolean).join(' · ')) || 'Prostředí nezadané'}</p>
      <h3 class="mv">Místo výskytu</h3>
      ${pts.length ? `<ul class="pl">${pts.map(p => `<li><button data-place="${esc(p.id)}"><b>${esc(p.name)}</b><small>${esc([monthsText(p), p.note].filter(Boolean).join(' · '))}</small></button></li>`).join('')}</ul>` : sp.areas.length ? '' : '<p class="hint">Zatím žádné místo.</p>'}
      ${sp.areas.length ? `<ul class="pl">${sp.areas.map(a => `<li><button data-area="${esc(a.id)}"><b>🖍️ ${esc(a.name)}</b><small>${esc(['nakreslená oblast', ...a.countries].join(' · '))}</small></button></li>`).join('')}</ul>` : ''}
      <div class="ra"><button class="sm" data-act="place">+ Přidat místo</button><button class="sm" data-act="drawarea">🖍️ Nakreslit oblast</button>${sp.latin ? '<button class="sm" data-act="occ">Výskyty na mapě</button>' : ''}</div>
      <div class="seg" role="group" aria-label="Můj stav">${Object.entries(STAT).map(([k,l]) => `<button data-stat="${k}" aria-pressed="${sp.status === k}">${k === 'seen' ? '✓' : '★'} ${l}</button>`).join('')}</div></div>
  </div>
  <div class="sb">
    ${galHtml(sp)}
    <h3>Kdy</h3>
    <div class="bar">${MS.map((x,i) => `<span class="${m && m.includes(i+1) ? 'y' : ''}">${x}</span>`).join('')}</div>
    <p class="hint">${esc(spMonthsText(m))}${m && !sp.months.length ? ' (podle míst)' : ''}</p>
    <h3>${actName(sp.group)}</h3>
    ${sp.act.length ? `<div class="bar act">${MS.map((x,i) => `<span class="${sp.act.includes(i+1) ? 'y' : ''}">${x}</span>`).join('')}</div>` : ''}
    ${sp.actNote ? `<p class="tx" style="margin-top:6px">${esc(sp.actNote)}</p>` : sp.act.length ? '' : '<p class="hint">Zatím nevyplněno.</p>'}
    ${sp.group === 'rostliny' ? '' : `<h3>Denní aktivita</h3>${sp.day.length ? `<div class="bar day">${Object.entries(DAYT).map(([k,x]) => `<span class="${sp.day.includes(k) ? 'y' : ''}">${x}</span>`).join('')}</div>` : '<p class="hint">Zatím nevyplněno.</p>'}`}
    <h3>Popis</h3>
    ${sp.note ? `<p class="tx">${esc(sp.note)}</p>` : '<p class="hint">Zatím nevyplněno.</p>'}
    ${isHttps(sp.link) ? `<p class="ln"><a href="${esc(sp.link)}" target="_blank" rel="noopener">${/wikipedia\.org/.test(sp.link) ? 'Celý článek na Wikipedii' : 'Více na webu'}</a></p>` : ''}
    ${sp.group !== 'rostliny' ? `<h3>Potrava</h3>${sp.food ? `<p class="tx">${esc(sp.food)}</p>` : '<p class="hint">Zatím nevyplněno.</p>'}` : ''}
    <h3>Nebezpečnost pro člověka</h3>
    ${sp.danger ? `<p class="red"><b style="background:${DANGER[sp.danger][2]}">${DANGER[sp.danger][1]} ${DANGER[sp.danger][0]}</b>${sp.dangerHow.some(k => dhow(sp.group)[k]) ? ` <span>${sp.dangerHow.map(k => dhow(sp.group)[k]).filter(Boolean).join(', ')}</span>` : ''}</p>` : `<p class="hint">Stupeň zatím nezadaný.</p>`}
    ${sp.dangerNote ? `<p class="tx">${esc(sp.dangerNote)}</p>` : ''}
    ${sp.group === 'rostliny' ? `<h3>Léčivé účinky</h3>
      ${sp.heal || sp.healPart.length || sp.healM.length || sp.healNote ? '' : '<p class="hint">Zatím nevyplněno.</p>'}
      ${sp.dangerHow.includes('eat') && (sp.heal || sp.healPart.length) ? '<p class="warn">⚠ Na kartě je označeno „jedovaté po požití“.</p>' : ''}
      ${sp.heal ? `<h4 class="who">Na co působí</h4><p class="tx">${esc(sp.heal)}</p>` : ''}
      ${sp.healPart.length ? `<h4 class="who">Co se sbírá</h4><p class="wn">${esc(sp.healPart.map(k => PARTS[k]).join(', '))}</p>` : ''}
      ${sp.healM.length ? `<h4 class="who">Kdy sbírat</h4><div class="bar heal">${MS.map((x,i) => `<span class="${sp.healM.includes(i+1) ? 'y' : ''}">${x}</span>`).join('')}</div>` : ''}
      ${sp.healNote ? `<h4 class="who">Jak sbírat</h4><p class="tx">${esc(sp.healNote)}</p>` : ''}
      ${sp.heal ? '<p class="hint">Jen pro zajímavost, ne jako lékařská rada.</p>' : ''}` : ''}
    <h3>Zajímavosti</h3>
    ${notes.map(({it, n}) => noteHtml(it, n)).join('')}
    <div class="ra"><button class="sm" data-act="note">+ Vlastní zajímavost</button><button class="sm" data-act="wiki">+ Vybrat z Wikipedie</button></div>
    <h3>Stupeň ohrožení</h3>
    ${red(sp.iucn, 've světě (IUCN)') + red(sp.iucnCz, 'v Česku') || '<p class="hint">Zatím nevyplněno.</p>'}
    ${bird || sp.winter ? `<h3>Zimoviště</h3>${sp.winter ? `<p class="tx">${esc(sp.winter)}</p>` : '<p class="hint">Zatím nevyplněno.</p>'}` : ''}
    ${atlas}
    ${sp.tags.length ? `<div class="tagrow">${tagChips(sp.tags)}</div>` : ''}
    <div class="ra end"><button class="sm del" data-act="del">${spDelArm ? 'Opravdu smazat kartu?' : 'Smazat'}</button><button class="sm pri" data-act="edit">Upravit vše</button></div>
  </div>`;
}
$('spBox').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const sp = store[curSp]; if (!sp) return;
  const d = b.dataset;
  if (d.edn) { const [i,k] = d.edn.split('|'); openNote(i, k); return; }
  if (d.lb) { openLb(sp.id, +d.lb); return; }
  if (d.act === 'addphoto') { openGalAdd(sp.id); return; }
  if (d.act === 'drawarea') { hide('spOv'); startDraw(sp.id); return; }
  if (d.area) { hide('spOv'); goArea(sp.id, d.area); return; }
  if (d.stat) { saveItem({...sp, status:sp.status === d.stat ? '' : d.stat}); return; }
  if (d.place) { hide('spOv'); setView('map'); goTo(d.place); return; }
  if (d.act === 'close') hide('spOv');
  else if (d.act === 'place') { hide('spOv'); setView('map'); setPick(true, {type:'priroda', name:sp.name, latin:sp.latin, group:sp.group, habitat:sp.habitat, sp:sp.id}); }
  else if (d.act === 'occ') { hide('spOv'); setView('map'); openOccByName(sp.latin); }
  else if (d.act === 'note') openNote(sp.id);
  else if (d.act === 'wiki') openWikiPick(sp.id);
  else if (d.act === 'edit') openSpForm(sp);
  else if (d.act === 'del') { if (!spDelArm) { spDelArm = true; b.textContent = 'Opravdu smazat kartu?'; return; } hide('spOv'); dropAll(sp); removeItem(sp.id); }
});

// ---- formulář druhu
const opt0 = '<option value="">Neurčeno</option>';
$('eG').innerHTML = opt0 + $('fG').innerHTML;
$('eMonths').innerHTML = $('fMonths').innerHTML;
$('eMonths').addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); });
let eInfo = 0;
let spEdit = null, eReq = 0, eTimer = null, eFrom = null;
function openSpForm(sp, preset) {
  spEdit = sp || null; eFrom = preset?.from || null; eReq++; clearTimeout(eTimer);
  const s = sp || preset || {};
  $('spFormTitle').textContent = sp ? 'Upravit druh' : 'Nový druh';
  $('eName').value = s.name || ''; $('eLatin').value = s.latin || ''; $('eG').value = s.group || ''; setHabs('eH', s.habitat);
  $('eNote').value = sp?.note || ''; $('eTags').value = sp?.tags.length ? sp.tags.map(t => '#' + t).join(' ') : '';
  $('eOrder').value = sp?.order || ''; $('eFamily').value = sp?.family || ''; $('eGenus').value = sp?.genus || '';
  $('eIucn').value = sp?.iucn || ''; $('eIucnCz').value = sp?.iucnCz || ''; $('eWinter').value = sp?.winter || '';
  $('eActNote').value = sp?.actNote || ''; setAct(sp?.act || []);
  $('eFood').value = sp?.food || ''; $('eDanger').value = sp?.danger || ''; $('eDangerNote').value = sp?.dangerNote || '';
  drawDhow(sp?.dangerHow || []);
  $('eHeal').value = sp?.heal || ''; $('eHealNote').value = sp?.healNote || ''; press('ePart', sp?.healPart || []); press('eDay', sp?.day || []); press('eHealM', (sp?.healM || []).map(String));
  $('eNotes').innerHTML = ''; (sp?.notes || []).forEach(n => addNoteRow(n));
  eInfo = sp?.info || 0; showWinter();
  $('eLink').value = sp?.link || '';
  document.querySelectorAll('#eMonths button').forEach(b => b.setAttribute('aria-pressed', !!sp && sp.months.includes(+b.dataset.m)));
  $('eSug').innerHTML = ''; $('eMsg').textContent = ''; $('eMoreBox').open = !!sp; ePhoto.open(sp);
  show('spFormOv'); if (!sp) $('eName').focus();
}
for (const id of ['eIucn','eIucnCz']) $(id).innerHTML = '<option value="">Nezadáno</option>' + Object.entries(IUCN).map(([k,x]) => `<option value="${k}">${k} – ${x[0]}</option>`).join('');
$('eDanger').innerHTML = '<option value="">Nezadáno</option>' + Object.entries(DANGER).map(([k,x]) => `<option value="${k}">${x[0]}</option>`).join('');
$('eDhow').addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); });
$('eAct').innerHTML = $('fMonths').innerHTML;
$('eAct').addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); });
$('ePart').innerHTML = Object.entries(PARTS).map(([k,x]) => `<button type="button" data-v="${k}" aria-pressed="false">${x}</button>`).join('');
$('eHealM').innerHTML = MS.map((m,i) => `<button type="button" data-v="${i+1}" aria-pressed="false">${m}</button>`).join('');
$('eDay').innerHTML = Object.entries(DAYT).map(([k,x]) => `<button type="button" data-v="${k}" aria-pressed="false">${x}</button>`).join('');
for (const id of ['ePart','eHealM','eDay']) $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); });
const press = (id, a) => $(id).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', a.includes(b.dataset.v)));
const pressed = id => [...$(id).querySelectorAll('button[aria-pressed=true]')].map(b => b.dataset.v);
const setAct = a => $('eAct').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', a.includes(+b.dataset.m)));
const getAct = () => [...$('eAct').querySelectorAll('button[aria-pressed=true]')].map(b => +b.dataset.m);
const showWinter = () => { $('eWinterBox').classList.toggle('hide', $('eG').value !== 'ptaci' && !$('eWinter').value); $('eActL').textContent = actName($('eG').value);
  $('eFoodBox').classList.toggle('hide', $('eG').value === 'rostliny'); $('eHealBox').classList.toggle('hide', $('eG').value !== 'rostliny'); $('eDayBox').classList.toggle('hide', $('eG').value === 'rostliny'); drawDhow(getDhow()); };
const getDhow = () => [...$('eDhow').querySelectorAll('button[aria-pressed=true]')].map(b => b.dataset.d);
function drawDhow(on) { $('eDhow').innerHTML = Object.entries(dhow($('eG').value)).map(([k,x]) => `<button type="button" data-d="${k}" aria-pressed="${on.includes(k)}">${x}</button>`).join(''); }
$('eG').addEventListener('change', () => { showWinter(); ePhoto.relabel(); });
// zajímavosti přímo ve formuláři
function addNoteRow(n, box = 'eNotes') {
  const d = document.createElement('div'); d.className = 'nrow'; d.dataset.nid = n?.id || '';
  d.innerHTML = '<textarea aria-label="Zajímavost" placeholder="Co jsem se dozvěděla…"></textarea><input aria-label="Kde jsem to četla" placeholder="Kde jsem to četla (nepovinné)"><button type="button" class="linkbtn">Odebrat zajímavost</button>';
  d.querySelector('textarea').value = n?.text || ''; d.querySelector('input').value = n?.src || '';
  $(box).append(d); return d;
}
$('eNoteAdd').addEventListener('click', () => addNoteRow().querySelector('textarea').focus());
$('eNotes').addEventListener('click', e => { if (e.target.closest('button')) e.target.closest('.nrow').remove(); });
const readNotes = (old, box = 'eNotes', tag = 'priroda') => [...$(box).querySelectorAll('.nrow')].map(d => {
  const o = old.find(n => n.id === d.dataset.nid), text = d.querySelector('textarea').value.trim(), src = d.querySelector('input').value.trim();
  return text ? {...(o || {id:uid('n'), tag, link:'', at:Date.now()}), text, src} : null;
}).filter(Boolean);
async function shrink(file) {
  const u = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = u; await im.decode();
    const k = Math.min(1, 1200 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('blob')), 'image/jpeg', .82));
  } finally { URL.revokeObjectURL(u); }
}
// ovládání fotky ve formuláři; p = začátek id prvků (e = druh, o = památka)
let drawAfter = false;                       // po uložení karty rovnou kreslit oblast
$('eDraw').addEventListener('click', () => { drawAfter = true; $('spForm').requestSubmit(); });
let galAfter = false;                        // po uložení nové karty rovnou otevřít přidání dalších fotek
function photoEditor(p) {
  let pend, src = '', rec = null, prev = '';       // pend: undefined = beze změny, Blob = nová vlastní fotka, null = odebrat vlastní
  const el = k => $(p + k);
  function preview() {
    if (prev) { URL.revokeObjectURL(prev); prev = ''; }
    const own = pend instanceof Blob ? (prev = URL.createObjectURL(pend)) : pend === undefined && rec?.own ? ownUrl.get(rec.id) || '' : '';
    const web = el('Photo').value.trim(), u = own || (isHttps(web) ? web : '');
    el('Prev').innerHTML = u ? `<img src="${esc(u)}" alt="Náhled fotky">` : '<span class="plus" aria-hidden="true">+</span>'; el('Prev').classList.toggle('add', !u); el('Prev').setAttribute('aria-label', u ? 'Vyměnit hlavní fotku' : 'Přidat fotku'); el('PrevT').parentNode.classList.toggle('hide', !u); drawMain(); drawGal();
    el('PrevT').textContent = own ? 'Hlavní fotka: vlastní' : 'Hlavní fotka: z internetu';
    el('OwnDel').classList.toggle('hide', !own); el('OwnDel').textContent = isHttps(web) ? 'Vrátit fotku z internetu' : 'Odebrat vlastní fotku';
    el('WebDel').classList.toggle('hide', !!own || !u);
  }
  // popisky se vybírají přímo pod fotkou
  let mainLab = '';
  const labs = () => Object.keys(labOf(p === 'o' ? {type:'pamatky'} : {group:$('eG').value}));
  const hasMain = () => !el('Prev').classList.contains('add');
  function drawMain() { el('LabBox').innerHTML = hasMain() ? labSel(labs(), mainLab, p, '') : ''; }
  function drawGal() {
    const r = rec && store[rec.id], gal = r?.gallery || [];
    el('Gal').querySelectorAll('.pt.g').forEach(x => x.remove());
    el('GalAdd').insertAdjacentHTML('beforebegin', gal.map((g,i) => { const u = gUrl(r, g); return `<div class="pt g"><button type="button" class="prev" data-i="${i}" aria-label="Otevřít fotku${g.label ? ' – ' + esc(g.label) : ''}">${u ? imgTag(u) : '<span aria-hidden="true">🖼️</span>'}</button>${labSel(labs(), g.label, r.id, g.id)}</div>`; }).join(''));
    el('GalAdd').classList.toggle('hide', !hasMain() && !gal.length);       // bez fotek stačí jeden čtverec s plusem
  }
  el('Gal').addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (b) openLb(rec.id, +b.dataset.i, true); });
  el('GalAdd').addEventListener('click', () => { if (rec) openGalAdd(rec.id); else { galAfter = true; $(p === 'o' ? 'moForm' : 'spForm').requestSubmit(); } });
  el('Prev').addEventListener('click', () => el('File').click());
  el('OwnBtn').addEventListener('click', () => el('File').click());
  el('File').addEventListener('change', async () => {
    const f = el('File').files[0]; if (!f) return;
    try { pend = await shrink(f); el('Msg').textContent = ''; } catch (e) { el('Msg').textContent = 'Tuhle fotku se nepodařilo otevřít. Zkus ji uložit jako JPG.'; }
    el('File').value = ''; preview();
  });
  el('OwnDel').addEventListener('click', () => { pend = null; preview(); });
  el('WebDel').addEventListener('click', () => { el('Photo').value = ''; src = ''; preview(); });
  el('Photo').addEventListener('input', () => { src = ''; preview(); });
  return {
    open(r) { rec = r || null; pend = undefined; src = r?.photoSrc || ''; el('Photo').value = r?.photo || ''; el('File').value = ''; galAfter = false; mainLab = r?.photoLabel || ''; preview(); }, drawGal, relabel() { drawMain(); drawGal(); }, setLab(v) { mainLab = v; drawMain(); },
    web(url, from) { if (url && !el('Photo').value) { el('Photo').value = url; src = from; } preview(); },
    value() { const photo = el('Photo').value.trim(); return {photo, photoSrc:photo ? src : '', photoCredit:photo && photo === rec?.photo ? rec.photoCredit || '' : '', photoLabel:photo || pend instanceof Blob || (pend === undefined && rec?.own) ? mainLab : '', gallery:(rec && store[rec.id]?.gallery) || []}; },
    // vrátí značku vlastní fotky, nebo null, když se ji nepodařilo uložit
    async save(id) {
      if (pend === null) { dropOwn(id); return ''; }
      if (!(pend instanceof Blob)) return rec?.own || '';
      try { await putOwn(id, pend); return Date.now().toString(36); }
      catch (err) { el('Msg').textContent = 'Fotku se nepodařilo uložit, v zařízení asi není dost místa. Kartu můžeš uložit bez ní.'; el('Msg').scrollIntoView({block:'center'}); pend = undefined; preview(); return null; }
    }
  };
}
const ePhoto = photoEditor('e');
let dbP = null;
const idb = () => dbP || (dbP = new Promise((ok, no) => { const q = indexedDB.open('mapa-fotky', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('own'); q.onsuccess = () => ok(q.result); q.onerror = () => { dbP = null; no(q.error); }; }));
const idbDo = async (mode, fn) => { const db = await idb(); return new Promise((ok, no) => { const t = db.transaction('own', mode), q = fn(t.objectStore('own'));
  t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); }); };
// ukládá se jako ArrayBuffer (Safari má s Bloby v IndexedDB občas potíže)
async function putOwn(id, blob, fromServer) {
  const buf = await blob.arrayBuffer();
  await idbDo('readwrite', o => o.put(buf, id));
  if (!fromServer) lsSet(K_PHN, {...lsGet(K_PHN, {}), [id]:Date.now()});
  if (ownUrl.has(id)) URL.revokeObjectURL(ownUrl.get(id));
  ownUrl.set(id, URL.createObjectURL(blob));
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
}
async function dropOwn(id) {
  const h = lsGet(K_PH, {}), f = lsGet(K_PHN, {}); if (h[id]) { lsSet(K_PHX, [...lsGet(K_PHX, []), h[id]]); delete h[id]; lsSet(K_PH, h); } if (f[id]) { delete f[id]; lsSet(K_PHN, f); }
  if (ownUrl.has(id)) { URL.revokeObjectURL(ownUrl.get(id)); ownUrl.delete(id); }
  try { await idbDo('readwrite', o => o.delete(id)); } catch (e) {}
}
// klíče všech vlastních fotek na kartě (hlavní i galerie)
const ownKeys = r => [...(r.own ? [r.id] : []), ...r.gallery.filter(g => g.own).map(g => `${r.id}#${g.id}`)];
const dropAll = r => ownKeys(r).forEach(dropOwn);
async function loadOwn() {
  for (const k of [...species(), ...monuments()].flatMap(ownKeys)) if (!ownUrl.has(k)) {
    const b = await idbDo('readonly', o => o.get(k)); if (b) ownUrl.set(k, URL.createObjectURL(new Blob([b], {type:'image/jpeg'})));
  }
}
$('eCancel').addEventListener('click', () => { eReq++; hide('spFormOv'); });
// skupina podle zařazení v GBIF; co nejde určit jistě, zůstane na uživatelce
function groupOf(x) {
  if (['Plantae','Fungi'].includes(x.kingdom)) return 'rostliny';
  const c = x.class || '', o = x.order || '';
  if (['Cetacea','Sirenia'].includes(o)) return 'more';
  if (c === 'Mammalia') return 'savci';
  if (c === 'Aves') return 'ptaci';
  if (['Reptilia','Amphibia','Squamata','Testudines','Crocodylia','Sphenodontia'].includes(c)) return 'plazi';
  if (['Actinopterygii','Elasmobranchii','Holocephali'].includes(c)) return 'ryby';
  if (['Cnidaria','Echinodermata'].includes(x.phylum)) return 'more';
  if (x.phylum === 'Arthropoda' && c !== 'Malacostraca') return 'hmyz';
  return '';
}
$('eName').addEventListener('input', () => {
  clearTimeout(eTimer); const q = $('eName').value.trim(), my = ++eReq;
  if (q.length < 3) { $('eSug').innerHTML = ''; return; }
  eTimer = setTimeout(async () => {
    try {
      const res = await gbifSpecies(q); if (my !== eReq) return;
      $('eSug').innerHTML = res.slice(0,5).map(x => { const s = x.canonicalName || x.scientificName, cz = vern(x, 'ces');
        return `<li><button type="button" data-s="${esc(s)}" data-n="${esc(cz)}" data-g="${groupOf(x)}">${esc(cz || vern(x, 'eng'))}${cz || vern(x, 'eng') ? ' · ' : ''}<i>${esc(s)}</i></button></li>`; }).join('');
    } catch (e) { /* bez signálu se dá druh uložit i ručně */ }
  }, 350);
});
$('eSug').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.n) $('eName').value = b.dataset.n[0].toUpperCase() + b.dataset.n.slice(1);
  $('eLatin').value = b.dataset.s; if (b.dataset.g) { $('eG').value = b.dataset.g; showWinter(); }
  $('eSug').innerHTML = ''; eReq++; fillFromWiki();
});
$('eFill').addEventListener('click', fillFromWiki);

// Wikipedie: úvod článku a fotka. Podle latinského názvu bere jen článek, který ten název opravdu obsahuje.
const LATIN_RE = /\(([A-Z][a-z]+ [a-z-]{3,}(?: [a-z-]{3,})?)[,;)]/;
const WIKI_Q = 'action=query&prop=extracts|pageimages|pageprops|coordinates|info&explaintext=1&exsectionformat=wiki&ppprop=wikibase_item|disambiguation&piprop=thumbnail&pithumbsize=500&inprop=url&redirects=1&format=json&formatversion=2&origin=*';
async function wikiPage(lang, how, q) {
  const what = how === 'title' ? `titles=${encodeURIComponent(q)}` : `generator=search&gsrlimit=1&gsrsearch=${encodeURIComponent(q)}`;
  const r = await fetch(`https://${lang}.wikipedia.org/w/api.php?${WIKI_Q}&${what}`);
  if (!r.ok) throw new Error('wiki ' + r.status);
  const p = (await r.json())?.query?.pages?.[0];
  if (!p || p.missing || !p.extract || p.pageprops?.disambiguation !== undefined) return null;
  const body = p.extract, intro = body.split(/\n+==/)[0].trim();
  let text = intro;
  if (text.length > 700) { const cut = text.slice(0, 700), i = cut.lastIndexOf('. '); text = i > 200 ? cut.slice(0, i + 1) : cut + '…'; }
  const out = {lang, title:p.title, full:intro, body, item:p.pageprops?.wikibase_item || '', text, url:p.fullurl || '', photo:p.thumbnail?.source || '', coord:p.coordinates?.[0] ? {lat:p.coordinates[0].lat, lng:p.coordinates[0].lon} : null};
  return spiderText(out) ? null : out;
}
// věty z článku vybrané podle klíčových slov (váha, slova), v původním pořadí
const sentences = t => t.replace(/\s*\n+\s*/g, ' ').split(/(?<=[^\s.]{3}[.!?]|\s(?:cm|mm|kg|m|g|let)\.)\s+(?=[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ])/).map(x => x.trim()).filter(x => x.length > 20 && x.length < 420);
function pick(list, rules, max, chars, min) {
  const sc = list.map((x,i) => ({x, i, s:rules.reduce((a,[w,re]) => a + (re.test(x) ? w : 0), 0)})).filter(o => o.s >= min).sort((a,b) => b.s - a.s || a.i - b.i);
  const out = []; let n = 0;
  for (const o of sc) { if (out.length >= max) break; if (n + o.x.length > chars) continue; out.push(o); n += o.x.length; }
  return out.sort((a,b) => a.i - b.i).map(o => o.x).join(' ');
}
const LOOK = [[2,/zbarven|peř|srst|kožich|skvrn|pruh|kresb/i], [2,/charakteristick|nápadn|typick|poznáv|rozezn|odliš/i], [2,/dél[kc]|velikost|hmotnost|rozpětí|dorůst|výšk|\b(cm|kg|mm)\b/i],
  [1,/hlav|zobák|křídl|ocas|ploutv|nohy|končetin|uši|ouš|oči|očí|hřbet|břich|hřív|roh/i], [1,/sam(ec|ci|ice)|mláď/i], [1,/květ|list|plod|stonk|kmen|korun|kůr/i],
  [-2,/hnízd|potrav|loví|sluch|zrak|vejc|populac/i]];
const WINT = [[3,/zimoviš|zimuj|přezimuj|přezimov/i], [2,/(?<!\p{L})(tažn|přelétav)|stál(ý|í|ým|ými)\s+(pt|druh)|částečně tažn/iu], [2,/přes zimu|zimní období|na zimu/i], [1,/migruj|odlét|táhn|přilét|zalét/i], [1,/Afri|Evrop|Asi|Středomoř|Čes|Indi|Ameri/]];
const FOOD = [[2,/potrav|živí se|žer|požír|loví|kořist|spás|konzumuj|všežrav|býložrav|masožrav|jídelníč|sbírá|filtruj/i], [1,/hmyz|semen|plod|ryb|savc|hlodav|rostlin|tráv|bezobratl|krevet|kril|plankton|nektar|listí|lososy?|bobul/i], [-2,/vývrž|predátor|nepřít|je kořistí|mláďat/i]];
const DANG = [[2,/člověk|lid(i|í|em|mi|ský)(?!\p{L})/iu], [2,/nebezpečn|jedovat|útoč|útok|napad(á|n|l)|smrteln|neškodn|žahav|toxick|otrav/i]];
const body2 = p => p.body.replace(/\n==+\s*(Odkazy|Reference|Externí odkazy|Literatura)[\s\S]*$/i, '');
function foodText(p) {
  const m = body2(p).match(/\n(==+)\s*(?:Potrava|Strava|Výživa|Potravní|Jídelníček|Lov)[^=\n]*==+\s*\n([\s\S]*?)(?=\n==|$)/i);
  const t = m && pick(sentences(m[2]), FOOD, 3, 480, 0);
  return t && t.length > 30 ? t : pick(sentences(body2(p).replace(/\n==+[^=]*==+/g, '\n')), FOOD, 2, 420, 3);
}
// hnízdění / kvetení / doba vyšší aktivity: věta z článku a měsíce, jen když je v ní jasné „od … do …“
const MON = ['led(?:en|na|nu)','únor(?:a|u)?','březen|březn[au]','duben|dubn[au]','květen|květn[au]','červen(?!e?c)|červn[au]','červene?c(?:e|i)?','srpen|srpn[au]','září','říjen|říjn[au]','listopad(?:u)?','prosinec|prosinc[ei]'];
const MONTH = '(' + MON.join('|') + ')', SEASON = /(?<!\p{L})(na jaře|v létě|na podzim|v zimě|soumra|za svítání|v noci|noční|ve dne|denní)/iu;
const monthNo = w => MON.findIndex(m => new RegExp('^(?:' + m + ')$', 'i').test(w)) + 1;
const ACT = {ptaci:/hnízd|snůšk|vejc/i, rostliny:/kvet|plod|dozráv/i, x:/říje(?!n)|páří|páření|rozmnož|aktivn|migrac|migruj|klad/i};
function actInfo(p, group) {
  const re = ACT[group] || ACT.x, list = sentences(body2(p).replace(/\n==+[^=]*==+/g, '\n'));
  const note = pick(list, [[3,re], [2,new RegExp('(?<!\\p{L})' + MONTH + '(?!\\p{L})','iu')], [1,SEASON], [1,group === 'ptaci' ? /^Hnízdí|hnízdní (období|sez)|klade/i : /období|sez[oó]n/i]], 2, 420, group === 'ptaci' ? 5 : 4);
  const m = note.match(new RegExp('(?:od|mezi)\\s+(?:(?:začátku|počátku|poloviny|konce|pozdního|časného)\\s+)?' + MONTH + '\\s+(?:až\\s+)?(?:do|a)\\s+(?:(?:začátku|počátku|poloviny|konce|pozdního|časného)\\s+)?' + MONTH, 'i'));
  const a = m ? monthNo(m[1]) : 0, b = m ? monthNo(m[2]) : 0, act = [];
  // měsíce ber jen z věty, která mluví přímo o tom období, ne třeba o tahu
  if (a && b && re.test(sentences(note).find(x => x.includes(m[0])) || '')) for (let i = a;; i = i % 12 + 1) { act.push(i); if (i === b) break; }
  return {note, act};
}
// léčivé účinky a sběr: jen věty z článku, části a měsíce si uživatelka vybere sama
const HEAL = [[3, /léčiv|léčb|léčit|léčí|bylin|fytoterap/i], [3, /protizánět|močopud|desinfek|dezinfek|antisepti|zklidň|uklidň|projímav|hojení|hojiv|odkašl|trávení|žaludk|křeč|kašel|kašl|nespavost|horeč|imunit/i], [2, /účink|působí|užív|použív/i], [1, /čaj|odvar|nálev|tinktur|mast|silic|drog/i]];
const PICK = [[3, /(?<!\p{L})(sbír|sběr|sklíz|sklizeň|sklizn)/iu], [2, new RegExp('(?<!\\p{L})' + MONTH + '(?!\\p{L})', 'iu')], [1, /kořen|oddenk|nať|natě|list|květ|plod|semen|kůr|pupen|plodnic/i], [1, /suší|sušen|před rozkvět|za sucha|na jaře|na podzim|v létě/i]];
const bodyText = p => sentences(body2(p).replace(/\n==+[^=]*==+/g, '\n'));
const healText = p => pick(bodyText(p), HEAL, 3, 550, 4);
const pickText = p => pick(bodyText(p), PICK, 2, 420, 4);
const dangerText = p => pick(sentences(body2(p).replace(/\n==+[^=]*==+/g, '\n')), DANG, 2, 420, 4);
function lookText(p) {
  const m = p.body.match(/\n==+\s*(?:Popis|Vzhled|Charakteristika|Znaky|Morfologie|Stavba těla|Anatomie)[^=\n]*==+\s*\n([\s\S]*?)(?=\n==[^=]|$)/i);
  const sec = m ? m[1].split(/\n===+\s*(?:Hlas|Taxonom|Podobn|Záměn)/i)[0].replace(/\n===+[^=]*===+/g, '\n') : '';
  const t = sec && pick(sentences(sec), LOOK, 4, 650, 2);
  return t && t.length > 80 ? t : p.text;
}
const winterText = p => pick(sentences(p.body.replace(/\n==+\s*(Odkazy|Reference|Externí odkazy|Literatura)[\s\S]*$/i, '').replace(/\n==+[^=]*==+/g, '\n')), WINT, 2, 500, 3);
const lc = t => t ? t[0].toLowerCase() + t.slice(1) : t;
// řád, čeleď a rod z GBIF, česká jména z přesměrování na české Wikipedii
async function taxonomy(latin) {
  const g = await fetch(`${GBIF}/species/match?name=${encodeURIComponent(latin)}`).then(r => r.json());
  const ranks = {order:g.order, family:g.family, genus:g.genus}, want = Object.values(ranks).filter(Boolean);
  if (!want.length || g.matchType === 'NONE') return {};
  const cz = {};
  try {
    const q = (await fetch(`https://cs.wikipedia.org/w/api.php?action=query&prop=extracts|pageprops&exintro=1&explaintext=1&exsentences=2&exlimit=max&ppprop=disambiguation&redirects=1&format=json&formatversion=2&origin=*&titles=${encodeURIComponent(want.join('|'))}`).then(r => r.json())).query;
    const to = Object.fromEntries((q.redirects || []).map(x => [x.from, x.to]));
    for (const w of want) { const p = q.pages.find(x => x.title === (to[w] || w));
      if (p && !p.missing && p.pageprops?.disambiguation === undefined && p.title !== w && (p.extract || '').includes(w)) cz[w] = lc(p.title.replace(/\s*\(.*\)$/, '')); }
  } catch (e) {}
  return Object.fromEntries(Object.entries(ranks).filter(x => x[1]).map(([k,w]) => [k, cz[w] ? `${cz[w]} (${w})` : w]));
}
// stupeň ohrožení (IUCN) z Wikidat
const IUCN_Q = {Q211005:'LC', Q719675:'NT', Q278113:'VU', Q11394:'EN', Q219127:'CR', Q239509:'EW', Q237350:'EX', Q3245245:'DD'};
async function redList(item) {
  if (!item) return '';
  const c = (await fetch(`https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${item}&property=P141&format=json&formatversion=2&origin=*`).then(r => r.json())).claims?.P141 || [];
  const best = c.find(x => x.rank === 'preferred') || c.filter(x => x.rank !== 'deprecated').pop();
  return IUCN_Q[best?.mainsnak?.datavalue?.value?.id] || '';
}
// všechno najednou; když jeden zdroj neodpoví, ostatní se použijí a ok je false
async function speciesInfo(name, latin) {
  const p = await wikiSpecies(name, latin);
  const la = latin || p?.full.match(LATIN_RE)?.[1] || '';
  const [t, i] = await Promise.allSettled([la ? taxonomy(la) : {}, redList(p?.item)]);
  return {p, latin:la, ok:t.status === 'fulfilled' && i.status === 'fulfilled', tax:t.value || {}, iucn:i.value || '',
    note:p && p.lang === 'cs' ? lookText(p) : '', winter:p && p.lang === 'cs' ? winterText(p) : '',
    act:g => p && p.lang === 'cs' ? actInfo(p, g) : {note:'', act:[]}, food:p && p.lang === 'cs' ? foodText(p) : '', heal:p && p.lang === 'cs' ? healText(p) : '', healNote:p && p.lang === 'cs' ? pickText(p) : '', dang:p && p.lang === 'cs' ? dangerText(p) : ''};
}
const plain = t => String(t || '').replace(/\s+/g, ' ').trim();
async function wikiSpecies(name, latin) {
  if (latin) {
    const ok = p => p && (p.title + ' ' + p.full).toLowerCase().includes(latin.toLowerCase()) ? p : null;
    const cs = ok(await wikiPage('cs', 'title', latin)) || ok(await wikiPage('cs', 'search', latin));
    if (cs && cs.photo) return cs;
    const en = ok(await wikiPage('en', 'title', latin));
    if (cs) return en && en.photo ? {...cs, photo:en.photo, photoUrl:en.url} : cs;
    return en;
  }
  return await wikiPage('cs', 'title', name) || await wikiPage('cs', 'search', name);
}
async function fillFromWiki() {
  const name = $('eName').value.trim(), latin = $('eLatin').value.trim(), my = ++eReq;
  if (!name && !latin) { $('eMsg').textContent = 'Nejdřív napiš název.'; return; }
  $('eMsg').textContent = 'Hledám údaje…';
  try {
    const r = await speciesInfo(name, latin), p = r.p; if (my !== eReq) return;
    const set = (id, v) => { if (v && !$(id).value.trim()) $(id).value = v; };
    set('eLatin', r.latin); set('eOrder', r.tax.order); set('eFamily', r.tax.family); set('eGenus', r.tax.genus); set('eIucn', r.iucn);
    if (p) {
      set('eName', p.title); set('eLink', p.url);
      if (!$('eNote').value.trim() || plain($('eNote').value) === plain(p.text)) $('eNote').value = r.note || $('eNote').value;
      if ($('eG').value === 'ptaci') set('eWinter', r.winter);
      if ($('eG').value !== 'rostliny') set('eFood', r.food);
      set('eDangerNote', r.dang);
      if ($('eG').value === 'rostliny') { set('eHeal', r.heal); set('eHealNote', r.healNote); }
      if (!$('eActNote').value.trim() && !getAct().length) { const x = r.act($('eG').value); $('eActNote').value = x.note; setAct(x.act); }
      ePhoto.web(p.photo, p.photoUrl || p.url);
    }
    if (r.ok) eInfo = INFO;
    showWinter(); $('eMoreBox').open = true;
    $('eMsg').textContent = p ? `Doplněno z článku „${p.title}“${p.lang === 'en' ? ' (anglická Wikipedie, bez českého popisu)' : ''}. Zkontroluj a uprav podle sebe.`
      : 'Na Wikipedii jsem druh nenašla. Můžeš ho uložit i tak.';
  } catch (e) { if (my === eReq) $('eMsg').textContent = 'Údaje teď nejdou načíst (jsi online?). Druh můžeš uložit i tak.'; }
}
$('spForm').addEventListener('submit', async e => {
  e.preventDefault(); eReq++;
  const name = $('eName').value.trim(), latin = $('eLatin').value.trim(); if (!name) return;
  const same = findSpecies(latin) || (!latin && species().find(s => fold(s.name) === fold(name)));
  if (same && same.id !== spEdit?.id) {
    if (eFrom && store[eFrom]) { hide('spFormOv'); saveItem({...store[eFrom], sp:same.id}); openSpecies(same.id); return; }
    $('eMsg').textContent = `Tento druh už máš uložený: ${same.name}.`; $('eMsg').scrollIntoView({block:'center'}); return;
  }
  let id = spEdit?.id || spId(latin, name);
  if (!spEdit && store[id] && !store[id].deleted) id = uid('sp_');
  const own = await ePhoto.save(id); if (own === null) return;
  const sp = cleanSpecies({...(spEdit || {}), id, name, latin, group:$('eG').value, habitat:getHabs('eH'),
    months:[...document.querySelectorAll('#eMonths button[aria-pressed=true]')].map(b => +b.dataset.m),
    note:$('eNote').value.trim(), tags:parseTags($('eTags').value), link:$('eLink').value.trim(), ...ePhoto.value(), own,
    order:$('eOrder').value.trim(), family:$('eFamily').value.trim(), genus:$('eGenus').value.trim(), iucn:$('eIucn').value, iucnCz:$('eIucnCz').value,
    winter:$('eWinter').value.trim(), food:$('eFood').value.trim(), act:getAct(), actNote:$('eActNote').value.trim(), danger:$('eDanger').value, dangerNote:$('eDangerNote').value.trim(),
    dangerHow:getDhow(), heal:$('eHeal').value.trim(), healNote:$('eHealNote').value.trim(), healPart:pressed('ePart'), day:pressed('eDay'), healM:pressed('eHealM').map(Number), info:eInfo, notes:readNotes(spEdit?.notes || []), deleted:false});
  hide('spFormOv');
  if (eFrom && store[eFrom]) { const p = store[eFrom]; p.sp = id; p.updated = Date.now(); dirty.add(p.id); }
  const more = galAfter, dr = drawAfter; galAfter = drawAfter = false; saveItem(sp);
  if (dr) { hide('spOv'); startDraw(id); return; }
  openSpecies(id); if (more) openGalAdd(id);
});

// ---- hromadné doplnění fotek
let filling = false;
async function fillPhotos() {
  if (filling) return; filling = true;
  const todo = species().filter(needInfo).map(s => s.id); let ok = 0, fail = 0;
  for (let i = 0; i < todo.length; i++) {
    $('aInfo').textContent = `Hledám údaje a fotky… ${i + 1} z ${todo.length}`;
    const s0 = store[todo[i]]; if (!s0 || s0.deleted) continue;
    try {
      const r = await speciesInfo(s0.name, s0.latin), p = r.p, s = store[todo[i]];
      if (s && !s.deleted) {
        // doplňuje jen prázdná pole; popis přepíše jen tehdy, když je to nezměněný úvod z Wikipedie
        const first = !s.info;                 // co už jednou doplnila, znovu nevrací (mohla jsi to smazat schválně)
        if (first) for (const k of ['order','family','genus']) if (!s[k] && r.tax[k]) s[k] = r.tax[k];
        if (!s.latin && r.latin && !findSpecies(r.latin)) s.latin = r.latin;
        if (first && !s.iucn) s.iucn = r.iucn;
        if (p) {
          const had = s.info || 0;
          if (s.group === 'rostliny') { if (!s.heal) s.heal = r.heal; if (!s.healNote) s.healNote = r.healNote; }
          if (had < 2 && !s.food && s.group !== 'rostliny') s.food = r.food;
          if (had < 2 && !s.dangerNote) s.dangerNote = r.dang;
          if (had < 2 && !s.actNote && !s.act.length) { const x = r.act(s.group); s.actNote = x.note; s.act = x.act; }
          if (first && !s.photo && p.photo) { s.photo = p.photo; s.photoSrc = p.photoUrl || p.url; }
          if (first && r.note && (!s.note || plain(s.note) === plain(p.text))) s.note = r.note;
          if (first && !s.winter && s.group === 'ptaci') s.winter = r.winter;
          if (first && !s.link) s.link = p.url;
          ok++;
        }
        if (r.ok) s.info = INFO;
        s.updated = Date.now(); dirty.add(s.id);
      }
      fail = 0;
    } catch (e) { if (++fail >= 3) break; }
    await new Promise(r => setTimeout(r, 200));
  }
  filling = false; persist(); render(); scheduleSync();
  $('aInfo').insertAdjacentHTML('afterbegin', `<span><b>${fail >= 3 ? 'Zdroje teď neodpovídají, zkus to později.' : `Doplněno ${ok} z ${todo.length}.`}</b></span>`);
}

// ---- ovládání atlasu
$('aHab').innerHTML = '<option value="">Všechna prostředí</option>' + Object.entries(HABS).map(([k,v]) => `<option value="${k}">${v}</option>`).join('');
$('aq').addEventListener('input', e => { st.aq = e.target.value.trim(); renderAtlas(); });
$('aSearch').addEventListener('submit', e => { e.preventDefault(); $('aq').blur(); });
$('aFilt').addEventListener('click', () => { $('aMore').classList.toggle('hide'); renderAtlas(); });
$('aHab').addEventListener('change', e => { st.aHab = e.target.value; renderAtlas(); });
$('aStatus').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { st.aStatus = b.dataset.s; renderAtlas(); } });
$('aGroups').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { st.aGroup = b.dataset.g; renderAtlas(); } });
$('aInfo').addEventListener('click', e => {
  const a = e.target.closest('button')?.dataset.act;
  if (a === 'clear') { st.aGroup = st.aHab = st.aStatus = st.aq = st.where = ''; $('aq').value = ''; st.aMonths = new Set(); render(); }
  if (a === 'fill') fillPhotos();
});
$('cards').addEventListener('click', e => { const b = e.target.closest('[data-sp]'); if (b) openSpecies(b.dataset.sp); });

// ---------- atlas památek (karta = bod kategorie Památky, proto má vždy místo na mapě)
const monuments = () => live().filter(i => i.type === 'pamatky');
const MSTAT = {seen:'Navštívila jsem', want:'Chci navštívit'};
// rok ze zápisu jako „kolem 2560 př. n. l.“, „12. století“, „1632–1653“; záporný = před naším letopočtem
function parseYear(t) {
  t = String(t || ''); const bc = /př(\.|ed)\s*n/i.test(t), sg = bc ? -1 : 1;
  let m = t.match(/(\d+)\.(?:\s*[–-]\s*\d+\.)?\s*tisíc/i); if (m) return {y:sg * (m[1] - .5) * 1000, rough:500};
  m = t.match(/(\d+)\.(?:\s*(?:[–-]|až|a|nebo)\s*\d+\.)?\s*stol/i); if (m) return {y:sg * (m[1] - .5) * 100, rough:50};
  m = t.replace(/(\d)[\s\u00a0](?=\d{3}(?!\d))/g, '$1').match(/\d{1,5}/); return m ? {y:sg * +m[0], rough:bc || /kolem|asi|přibl|cca/i.test(t) ? 10 : 0} : null;
}
function ageText(t) {
  const p = parseYear(t); if (!p) return '';
  const n = new Date().getFullYear() - p.y - (p.y < 0 ? 1 : 0); if (n < 0) return '';
  const r = p.rough ? Math.round(n / p.rough) * p.rough : n;
  return `${p.rough ? 'asi ' : ''}${r.toLocaleString('cs-CZ')} ${plural(r, 'rok', 'roky', 'let')}`;
}
const ERAS = {old:['Pravěk a starověk (do r. 500)', y => y < 500], mid:['Středověk (500–1500)', y => y >= 500 && y < 1500], neu:['Novověk (1500–1900)', y => y >= 1500 && y < 1900], mod:['Od roku 1900', y => y >= 1900]};
const moPhoto = (it, cls) => photoBox(it, (MCAT[it.mo.cat] || ['', '🏛️'])[1], (MCAT[it.mo.cat] || ['', '', '#4f46e5'])[2], cls);

function moMatches(it, skip) {
  if (skip !== 'cat' && st.mCat && it.mo.cat !== st.mCat) return false;
  if (st.mEra) { const p = parseYear(it.mo.year); if (!p || !ERAS[st.mEra][1](p.y)) return false; }
  if (!inPlace(it)) return false;
  if (st.mStatus && it.status !== st.mStatus) return false;
  if (st.mUnesco && !it.mo.unesco) return false;
  if (st.mq) {
    const q = st.mq.toLowerCase();
    if (q.startsWith('#')) { const t = normTag(q); if (t && !it.tags.some(x => x.startsWith(t))) return false; }
    else if (!fold([it.name, it.note, ...['country','year','patron','architect','patronInfo','architectInfo','why','culture','style','hist'].map(k => it.mo[k]), MCAT[it.mo.cat]?.[0], ...it.tags, ...it.notes.flatMap(n => [n.text, n.src])].join(' ')).includes(fold(q))) return false;
  }
  return true;
}
function renderMon() {
  if (st.view === 'pamatky') $('headline').textContent = 'Památky';
  const all = monuments(), fit = all.filter(it => moMatches(it)), yr = it => parseYear(it.mo.year)?.y ?? Infinity;
  const byName = (a,b) => a.name.localeCompare(b.name, 'cs');
  fit.sort(st.mSort === 'age' ? (a,b) => (yr(a) - yr(b) || 0) || byName(a,b) : st.mSort === 'country' ? (a,b) => (a.mo.country || 'žžž').localeCompare(b.mo.country || 'žžž', 'cs') || byName(a,b) : byName);
  const forC = all.filter(it => moMatches(it, 'cat'));
  $('mCats').innerHTML = `<button data-c="" aria-pressed="${!st.mCat}">Vše ${forC.length}</button>` + Object.entries(MCAT).map(([k,v]) => [k, v, forC.filter(it => it.mo.cat === k).length]).filter(x => x[2] || x[0] === st.mCat)
    .map(([k,v,n]) => `<button data-c="${k}" aria-pressed="${st.mCat === k}">${v[1]} ${v[0]} ${n}</button>`).join('');
  $('mEra').value = st.mEra; $('mSort').value = st.mSort; $('mUnesco').checked = st.mUnesco;
  document.querySelectorAll('#mStatus button').forEach(b => b.setAttribute('aria-pressed', st.mStatus === b.dataset.s));
  const nf = [st.mEra, st.where, st.mUnesco].filter(Boolean).length, any = nf || st.mStatus || st.mCat || st.mq, todo = all.filter(it => it.info < 2).length;
  $('mFilt').textContent = nf ? `Filtry (${nf})` : 'Filtry'; $('mFilt').setAttribute('aria-expanded', !$('mMore').classList.contains('hide'));
  if (!moFilling) $('mInfo').innerHTML = `<span>${fit.length} ${plural(fit.length,'památka','památky','památek')}${any ? ` z ${all.length}` : ''}</span>` + (any ? '<button class="linkbtn" data-act="clear">Zrušit filtry</button>' : '')
    + (todo ? `<button class="linkbtn" data-act="fill">Doplnit údaje a fotky (${todo})</button>` : '');
  $('mCards').innerHTML = fit.length ? fit.map(it => `<li><button class="card" data-mo="${esc(it.id)}">${moPhoto(it)}
    ${it.status ? `<span class="badge ${it.status}">${it.status === 'seen' ? '✓' : '★'}<span class="vh"> ${MSTAT[it.status]}</span></span>` : ''}
    <span class="cb"><span class="nm">${esc(it.name)}</span><span class="mt">${esc([it.mo.country, it.mo.year].filter(Boolean).join(' · ')) || 'zatím bez údajů'}</span>${it.mo.unesco ? '<span class="un">UNESCO</span>' : ''}</span></button></li>`).join('')
    : `<li class="empty">${all.length ? 'Těmto filtrům nic neodpovídá.' : 'Zatím tu žádná památka není. Přidej první, stačí název a údaje se stáhnou.'}</li>`;
  if (!$('moOv').classList.contains('hide') && curMo) { if (store[curMo] && !store[curMo].deleted) renderMonCard(); else hide('moOv'); }
}

// ---- karta památky
let curMo = null, moDelArm = false;
function openMon(id) {
  const it = store[id]; if (!it || it.deleted) return;
  curMo = id; moDelArm = false; renderMonCard(); show('moOv'); $('moBox').scrollTop = 0; $('moBox').focus();
}
function renderMonCard() {
  const it = store[curMo], m = it.mo, own = it.own && ownUrl.get(it.id), tr = curTrip(), inT = tr && tr.stops.includes(it.id);
  const facts = [['Druh', MCAT[m.cat]?.[0]], ['Země', m.country], ['Vznik', m.year], ['Stáří', ageText(m.year)], ['Zadavatel', m.patron], ['Kultura', m.culture], ['Sloh', m.style]].filter(x => x[1]);
  const pr = [['Otevřeno', it.f.hours], ['Cena', it.f.price]].filter(x => x[1]);
  const dl = a => `<dl class="tax">${a.map(([k,v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`, no = '<p class="hint">Zatím nevyplněno.</p>';
  $('moBox').innerHTML = `<button class="close" data-act="close" aria-label="Zavřít">×</button>
  <div class="hdr">
    <div class="ha"><h2 id="moTitle">${esc(it.name)}</h2>${m.unesco ? '<span class="un">Světové dědictví UNESCO</span>' : ''}${facts.length ? dl(facts) : ''}</div>
    <div class="hp2">${spImg(it) ? `<button type="button" class="phb" data-lb="0" aria-label="Zvětšit fotku">${moPhoto(it, 'side')}</button>` : moPhoto(it, 'side')}${it.photoLabel ? `<span class="pl1">${esc(it.photoLabel)}</span>` : ''}${!own && isHttps(it.photo) && isHttps(it.photoSrc) ? `<a class="fs" href="${esc(it.photoSrc)}" target="_blank" rel="noopener">zdroj fotky</a>` : ''}</div>
    <div class="hb"><div class="ra"><button class="sm" data-act="map">Ukázat na mapě</button><button class="sm" data-act="trip">${inT ? 'Odebrat z okruhu' : 'Do okruhu'}</button></div>
      <div class="seg" role="group" aria-label="Můj stav">${Object.entries(MSTAT).map(([k,l]) => `<button data-stat="${k}" aria-pressed="${it.status === k}">${k === 'seen' ? '✓' : '★'} ${l}</button>`).join('')}</div></div>
  </div>
  <div class="sb">
    ${galHtml(it)}
    <h3>Kdy jet</h3>
    <div class="bar">${MS.map((x,i) => `<span class="${it.months.includes(i+1) ? 'y' : ''}">${x}</span>`).join('')}</div>
    <p class="hint">${it.months.length ? esc(monthsText(it)) : 'Měsíce nezadané, na mapě se ukazuje celoročně. Vybereš je přes Upravit vše.'}</p>
    <h3>O památce</h3>${it.note ? `<p class="tx">${esc(it.note)}</p>` : no}
    <h3>Historie</h3>${m.hist ? `<p class="tx">${esc(m.hist)}</p>` : no}
    <h3>Kdo a proč ji postavil</h3>
    ${m.patron || m.patronInfo ? `<h4 class="who">Kdo ji nechal postavit</h4>${m.patron ? `<p class="wn">${esc(m.patron)}</p>` : ''}${m.patronInfo ? `<p class="tx">${esc(m.patronInfo)}</p>` : ''}` : ''}
    ${m.architect || m.architectInfo ? `<h4 class="who">Kdo ji skutečně postavil</h4>${m.architect ? `<p class="wn">${esc(m.architect)}</p>` : ''}${m.architectInfo ? `<p class="tx">${esc(m.architectInfo)}</p>` : ''}` : ''}
    ${m.why ? `<h4 class="who">Proč a jak vznikla</h4><p class="tx">${esc(m.why)}</p>` : ''}
    ${m.patron || m.patronInfo || m.architect || m.architectInfo || m.why ? '' : no}
    ${isHttps(it.link) ? `<p class="ln"><a href="${esc(it.link)}" target="_blank" rel="noopener">${/wikipedia\.org/.test(it.link) ? 'Celý článek na Wikipedii' : 'Více na webu'}</a></p>` : ''}
    <h3>Zajímavosti</h3>${[...it.notes].sort((a,b) => b.at - a.at).map(n => noteHtml(it, n)).join('')}
    <div class="ra"><button class="sm" data-act="note">+ Vlastní zajímavost</button><button class="sm" data-act="wiki">+ Vybrat z Wikipedie</button></div>
    ${pr.length ? `<h3>Praktické informace</h3>${dl(pr)}` : ''}
    ${it.tags.length ? `<div class="tagrow">${tagChips(it.tags)}</div>` : ''}
    <div class="ra end"><button class="sm del" data-act="del">${moDelArm ? 'Opravdu smazat památku?' : 'Smazat'}</button><button class="sm pri" data-act="edit">Upravit vše</button></div>
  </div>`;
}
$('moBox').addEventListener('click', e => {
  const b = e.target.closest('button'), it = store[curMo]; if (!b || !it) return; const d = b.dataset;
  if (d.edn) { const [i,k] = d.edn.split('|'); openNote(i, k); return; }
  if (d.lb) { openLb(it.id, +d.lb); return; }
  if (d.act === 'addphoto') { openGalAdd(it.id); return; }
  if (d.stat) { saveItem({...it, status:it.status === d.stat ? '' : d.stat}); return; }
  if (d.act === 'close') hide('moOv');
  else if (d.act === 'map') { hide('moOv'); goTo(it.id); }
  else if (d.act === 'trip') toggleStop(it.id);
  else if (d.act === 'note') openNote(it.id);
  else if (d.act === 'wiki') openWikiPick(it.id);
  else if (d.act === 'edit') openMonForm(it);
  else if (d.act === 'del') { if (!moDelArm) { moDelArm = true; b.textContent = 'Opravdu smazat památku?'; return; } hide('moOv'); dropAll(it); removeItem(it.id); }
});

// ---------- galerie: víc fotek na kartě (samec, samice, mládě, květ, plod…), vlastní i z Wikimedia Commons
const LAB = {
  zvire:{'Samec':'male', 'Samice':'female', 'Mládě':'juvenile', 'Dospělec':'adult', 'Hnízdo a vejce':'nest eggs', 'Stopy':'tracks', 'Detail':'close-up'},
  rostliny:{'Celá rostlina':'plant', 'List':'leaf', 'Květ':'flower', 'Plod':'fruit', 'Semena':'seeds', 'Kůra':'bark', 'Detail':'close-up'},
  pamatky:{'Celek':'', 'Interiér':'interior', 'Detail':'detail', 'Z výšky':'aerial view', 'Historický snímek':'historical photograph', 'Plán':'plan'}
};
const labOf = r => r.type === 'pamatky' ? LAB.pamatky : r.group === 'rostliny' ? LAB.rostliny : LAB.zvire;
const gKey = (id, g) => `${id}#${g.id}`;
const gUrl = (r, g) => g.own ? ownUrl.get(gKey(r.id, g)) || '' : g.url;
// hlavní fotka + galerie jako jeden seznam pro prohlížení
const allPhotos = r => [...(spImg(r) ? [{main:true, url:spImg(r), label:r.photoLabel, own:!!(r.own && ownUrl.get(r.id)), src:r.photoSrc, credit:r.photoCredit}] : []), ...r.gallery.map(g => ({...g, g, url:gUrl(r, g)}))];
const imgTag = (u, alt) => `<img src="${esc(u)}" alt="${esc(alt || '')}"${u.startsWith('blob:') ? '' : ' loading="lazy" crossorigin="anonymous"'}>`;
function galHtml(r) {
  const n = spImg(r) ? 1 : 0, keys = Object.keys(labOf(r));
  return `<h3>Fotky</h3><div class="ptiles">${r.gallery.map((g,i) => { const u = gUrl(r, g);
    return `<div class="pt g"><button type="button" class="prev" data-lb="${i + n}" aria-label="Zvětšit fotku">${u ? imgTag(u) : '<span aria-hidden="true">🖼️</span>'}</button>${g.label ? `<small>${esc(g.label)}</small>` : labSel(keys, '', r.id, g.id)}</div>`; }).join('')}<button type="button" class="prev add" data-act="addphoto" aria-label="Přidat další fotku"><span class="plus" aria-hidden="true">+</span></button></div>`;
}
// výběr popisku pod fotkou: rec = id karty a g = id fotky, u hlavní fotky ve formuláři rec = 'e' / 'o'
function labSel(keys, v, rec, g) {
  const own = v && !keys.includes(v);
  return `<select class="lpk" data-rec="${esc(rec)}" data-g="${esc(g)}" aria-label="Co je na fotce"><option value="">Vyber…</option>${keys.map(k => `<option${k === v ? ' selected' : ''}>${esc(k)}</option>`).join('')}${own ? `<option selected>${esc(v)}</option>` : ''}<option value="__">Vlastní popisek…</option></select>`;
}
function setLab(rec, g, v) {
  if (!g) { (rec === 'o' ? oPhoto : ePhoto).setLab(v); return; }
  const r = store[rec]; if (!r) return;
  saveItem({...r, gallery:r.gallery.map(x => x.id === g ? {...x, label:v} : x)}); redrawGal();
}
document.addEventListener('change', e => {
  const s = e.target.closest?.('select.lpk'); if (!s) return; const {rec, g} = s.dataset;
  if (s.value !== '__') { setLab(rec, g, s.value); return; }
  const old = [...s.options].find(o => o.defaultSelected)?.value || '', i = document.createElement('input'); let done = false;
  i.className = 'lpk'; i.maxLength = 80; i.placeholder = 'např. v letu'; i.setAttribute('aria-label', 'Vlastní popisek'); s.replaceWith(i); i.focus();
  i.addEventListener('keydown', k => { if (k.key === 'Enter') { k.preventDefault(); i.blur(); } });
  i.addEventListener('blur', () => { if (done) return; done = true; const v = i.value.trim(); if (v) setLab(rec, g, v); else { s.value = old; i.replaceWith(s); } });
});

// ---- prohlížení
let lbRec = null, lbI = 0, lbArm = false, lbForm = false;   // lbForm: otevřeno z úprav, hlavní fotku řeší formulář
const lbList = r => allPhotos(r).filter(p => !lbForm || !p.main);
function openLb(id, i, form) { lbForm = !!form; lbRec = id; lbI = i; lbArm = false; renderLb(); show('lbOv'); }
function renderLb() {
  const r = store[lbRec], a = r && !r.deleted ? lbList(r) : []; if (!a.length) { hide('lbOv'); return; }
  lbI = (lbI + a.length) % a.length; const p = a[lbI];
  $('lbImg').innerHTML = p.url ? imgTag(p.url, p.label || r.name) : '<p>Tahle fotka je uložená v jiném zařízení.</p>';
  $('lbTitle').textContent = `${r.name}${p.label ? ' – ' + p.label : ''}`; $('lbN').textContent = `${lbI + 1} z ${a.length}${p.main ? ' · hlavní fotka' : ''}`;
  $('lbLab').value = p.label || ''; $('lbDl').innerHTML = Object.keys(labOf(r)).map(l => `<option value="${esc(l)}">`).join('');
  $('lbCred').innerHTML = p.own ? 'Vlastní fotka' : `${esc(p.credit || '')}${isHttps(p.src) ? ` <a href="${esc(p.src)}" target="_blank" rel="noopener">zdroj fotky</a>` : ''}`;
  $('lbMain').classList.toggle('hide', !!p.main || !p.url || lbForm); $('lbDel').classList.toggle('hide', !!p.main); $('lbDel').textContent = lbArm ? 'Opravdu smazat?' : 'Smazat';
  $('lbPrev').classList.toggle('hide', a.length < 2); $('lbNext').classList.toggle('hide', a.length < 2);
}
const lbMove = d => { lbArm = false; lbI += d; renderLb(); };
$('lbPrev').addEventListener('click', () => lbMove(-1)); $('lbNext').addEventListener('click', () => lbMove(1)); $('lbClose').addEventListener('click', () => hide('lbOv'));
document.addEventListener('keydown', e => { if ($('lbOv').classList.contains('hide') || e.target.tagName === 'INPUT') return; if (e.key === 'ArrowLeft') lbMove(-1); if (e.key === 'ArrowRight') lbMove(1); });
let lbX = null;
$('lbImg').addEventListener('touchstart', e => { lbX = e.touches.length === 1 ? e.touches[0].clientX : null; }, {passive:true});
$('lbImg').addEventListener('touchend', e => { if (lbX === null) return; const d = e.changedTouches[0].clientX - lbX; lbX = null; if (Math.abs(d) > 45) lbMove(d > 0 ? -1 : 1); });
$('lbLab').addEventListener('change', () => {
  const r = store[lbRec], p = lbList(r)[lbI], label = $('lbLab').value.trim().slice(0, 80);
  saveItem(p.main ? {...r, photoLabel:label} : {...r, gallery:r.gallery.map(g => g.id === p.id ? {...g, label} : g)}); renderLb(); redrawGal();
});
$('lbDel').addEventListener('click', () => {
  if (!lbArm) { lbArm = true; renderLb(); return; } lbArm = false;
  const r = store[lbRec], p = lbList(r)[lbI]; if (p.own) dropOwn(gKey(r.id, p));
  saveItem({...r, gallery:r.gallery.filter(g => g.id !== p.id)}); renderLb(); redrawGal();
});
const readOwn = async key => { const b = await idbDo('readonly', o => o.get(key)); return b ? new Blob([b], {type:'image/jpeg'}) : null; };
$('lbMain').addEventListener('click', async () => {
  const r = store[lbRec], p = lbList(r)[lbI]; let gallery = r.gallery.filter(g => g.id !== p.id); const up = {};
  try {
    const next = p.own ? await readOwn(gKey(r.id, p)) : null; if (p.own && !next) return;
    // dosavadní hlavní fotka se přesune do galerie, nic se neztratí
    if (isHttps(r.photo)) gallery = [{id:uid('g'), label:r.own ? '' : r.photoLabel, url:r.photo, src:r.photoSrc, credit:r.photoCredit, own:false}, ...gallery];
    if (r.own) { const old = await readOwn(r.id); if (old) { const g = {id:uid('g'), label:r.photoLabel, url:'', src:'', credit:'', own:true}; await putOwn(gKey(r.id, g), old); gallery = [g, ...gallery]; } }
    if (p.own) { await putOwn(r.id, next); await dropOwn(gKey(r.id, p)); Object.assign(up, {own:Date.now().toString(36), photo:'', photoSrc:'', photoCredit:''}); }
    else { if (r.own) await dropOwn(r.id); Object.assign(up, {own:'', photo:p.url, photoSrc:p.src, photoCredit:p.credit}); }
    saveItem({...store[lbRec], ...up, photoLabel:p.label, gallery}); lbI = 0; renderLb();
  } catch (e) { $('lbCred').textContent = 'Fotku se nepodařilo přesunout, v zařízení asi není dost místa.'; }
});

// ---- přidání
let gaRec = null, gaRes = [], gaReq = 0;
function openGalAdd(id) {
  const r = store[id]; if (!r) return; gaRec = id; gaRes = []; gaReq++;
  $('gaTitle').textContent = `Přidat fotku – ${r.name}`; $('gaQ').value = r.latin || (r.type === 'pamatky' ? shortName(r.name) : r.name);
  $('gaRes').innerHTML = ''; $('gaMsg').textContent = ''; show('gaOv');
}
const addToGal = g => { const r = store[gaRec]; saveItem({...r, gallery:[...r.gallery, g]}); redrawGal(); };
const redrawGal = () => { if (!$('spFormOv').classList.contains('hide')) ePhoto.drawGal(); if (!$('moFormOv').classList.contains('hide')) oPhoto.drawGal(); };
$('gaUp').addEventListener('click', () => $('gaFile').click());
$('gaFile').addEventListener('change', async () => {
  const fs = [...$('gaFile').files]; $('gaFile').value = ''; let ok = 0, bad = 0;
  for (const f of fs) {
    $('gaMsg').textContent = `Ukládám fotku ${ok + bad + 1} z ${fs.length}…`;
    try { const g = {id:uid('g'), label:'', url:'', src:'', credit:'', own:true}; await putOwn(gKey(gaRec, g), await shrink(f)); addToGal(g); ok++; } catch (e) { bad++; }
  }
  if (ok && !bad) { gaReq++; hide('gaOv'); return; }      // hotovo: popisek se vybere pod fotkou
  if (fs.length) $('gaMsg').textContent = `Přidáno: ${ok}${bad ? `. Nepodařilo se uložit: ${bad} (zkus formát JPG, nebo v zařízení není dost místa)` : ''}.`;
});
const NOIMG = /\b(map|range|distribution|mapa|logo|icon|coat of arms|stamp|skeleton|skull|specimen|egg collection|MHNT|audio|spectrogram)\b/i;
async function searchCommons() {
  const base = $('gaQ').value.trim(), my = ++gaReq; if (!base) return;
  $('gaMsg').textContent = 'Hledám fotky…'; $('gaRes').innerHTML = '';
  const get = async q => {
    const j = await fetch(`https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=24&gsrsearch=${encodeURIComponent(q + ' filetype:bitmap')}&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=500&iiextmetadatafilter=Artist|LicenseShortName|ImageDescription&format=json&formatversion=2&origin=*`).then(x => { if (!x.ok) throw new Error('commons'); return x.json(); });
    return (j.query?.pages || []).sort((a,b) => a.index - b.index);
  };
  const txt = h => { const d = new DOMParser().parseFromString(String(h || ''), 'text/html'); return (d.body.textContent || '').replace(/\s+/g, ' ').trim(); };
  try {
    const a = await get(base);
    if (my !== gaReq) return;
    const seen = new Set();
    gaRes = a.filter(p => !seen.has(p.pageid) && seen.add(p.pageid)).map(p => { const ii = p.imageinfo?.[0] || {}, m = ii.extmetadata || {};
      return {title:p.title.replace(/^File:|\.\w+$/g, ''), url:ii.thumburl || '', src:ii.descriptionurl || '', desc:txt(m.ImageDescription?.value).slice(0, 300), credit:[txt(m.Artist?.value).slice(0, 100), txt(m.LicenseShortName?.value)].filter(Boolean).join(', ')}; })
      .filter(p => isHttps(p.url) && !SPIDER_EN.test(p.title + ' ' + p.desc) && !SPIDER_CS.test(p.title + ' ' + p.desc) && (store[gaRec]?.type === 'pamatky' || !NOIMG.test(p.title)));
    $('gaMsg').textContent = gaRes.length ? 'Klepni na fotku a přidá se. Co na ní je, vybereš potom pod fotkou.' : 'Nic jsem nenašla. Zkus jiný název, nejlépe latinský.';
    $('gaRes').innerHTML = gaRes.map((p,i) => `<button type="button" data-i="${i}" title="${esc(p.title)}"><span class="ph">${imgTag(p.url)}</span><small>${esc(p.title.slice(0, 60))}</small></button>`).join('');
  } catch (e) { if (my === gaReq) $('gaMsg').textContent = 'Fotky teď nejdou hledat (jsi online?).'; }
}
$('gaForm').addEventListener('submit', e => { e.preventDefault(); searchCommons(); });
$('gaRes').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return; const p = gaRes[+b.dataset.i];
  b.disabled = true; b.querySelector('small').textContent = '✓ přidáno';
  addToGal({id:uid('g'), label:'', url:p.url, src:p.src, credit:p.credit, own:false});
});
$('gaClose').addEventListener('click', () => { gaReq++; hide('gaOv'); });

// ---- výběr zajímavostí z kapitol článku na Wikipedii (památky i druhy)
let wpRec = null, wpList = [], wpPage = null, wpReq = 0;
async function openWikiPick(id) {
  const it = store[id]; if (!it) return; wpRec = id; wpList = []; const my = ++wpReq;
  $('wpList').innerHTML = ''; $('wpMsg').textContent = 'Načítám článek…'; show('wpOv');
  try {
    const lm = (it.link || '').match(/^https:\/\/(cs|en)\.wikipedia\.org\/wiki\/([^?#]+)/);
    const p = (lm && await wikiPage(lm[1], 'title', decodeURIComponent(lm[2]).replace(/_/g, ' '))) || (it.type === 'pamatky' ? await wikiMon(it.name, it) : await wikiSpecies(it.name, it.latin));
    if (my !== wpReq) return;
    if (!p) { $('wpMsg').textContent = 'Článek jsem nenašla. Zkus na kartě upravit název nebo odkaz.'; return; }
    wpPage = p; const skip = /odkazy|reference|literatura|galerie|poznámky|související|external|references|see also|notes|bibliography|gallery/i;
    wpList = [{h:'Úvod', t:p.full}, ...[...p.body.matchAll(/\n(==+)\s*([^=\n]+?)\s*==+\s*\n([\s\S]*?)(?=\n==|$)/g)].map(m => ({h:m[2], t:m[3].trim()}))].filter(x => x.t.length > 60 && !skip.test(x.h));
    $('wpMsg').textContent = `Článek „${p.title}“${p.lang === 'en' ? ' (anglicky)' : ''}. Klepni na kapitolu a uloží se mezi zajímavosti, kde si ji můžeš zkrátit.`;
    $('wpList').innerHTML = wpList.map((x,i) => `<li><button type="button" data-i="${i}"><b>${esc(x.h)}</b><small>${esc(x.t.slice(0, 170))}…</small></button></li>`).join('');
  } catch (e) { if (my === wpReq) $('wpMsg').textContent = 'Wikipedie teď nejde načíst (jsi online?).'; }
}
$('wpList').addEventListener('click', e => {
  const b = e.target.closest('button'), it = store[wpRec]; if (!b || !it || b.disabled) return;
  const x = wpList[+b.dataset.i]; let t = x.t.replace(/\n{2,}/g, '\n');
  if (t.length > 1500) { const c = t.slice(0, 1500), i = c.lastIndexOf('. '); t = i > 300 ? c.slice(0, i + 1) : c + '…'; }
  b.disabled = true; b.querySelector('b').textContent = `✓ ${x.h} – přidáno`;
  saveItem({...it, notes:[...it.notes, {id:uid('n'), tag:it.type, text:t, src:`Wikipedie – ${wpPage.title}, ${x.h}`.slice(0, 500), link:wpPage.url, at:Date.now()}]});
});
$('wpClose').addEventListener('click', () => hide('wpOv'));

// ---- údaje o památce: Wikipedie (text, poloha, fotka) + Wikidata (kdo, kdy, země, sloh, UNESCO)
const shortName = n => n.replace(/\s+[–-]\s.*$|\s*\(.*\)\s*$/g, '').trim();
async function wikiMon(name, at) {
  // známe-li polohu, článek musí ležet do 60 km od ní – jinak je to jiná památka téhož jména
  const near = p => p && (!at || !isFinite(at.lat) || !p.coord || km(at, p.coord) < 60) ? p : null;
  const n = shortName(name);
  for (const [l,h,q] of [['cs','title',name], ['cs','title',n], ['cs','search',name], ['cs','search',n], ['en','title',n], ['en','search',n]]) {
    if (h === 'title' && q === n && n === name && l === 'cs') { const p = near(await wikiPage(l, h, q)); if (p) return p; continue; }
    const p = near(await wikiPage(l, h, q)); if (p && (h === 'title' || p.coord)) return p;
  }
  return null;
}
const MRULES = [['pyr', /pyramid|hrobk|mauzole|mausole|tomb|pohřebi|necropol|nekropol|mohyl/i], ['chram', /chrám|kostel|katedrál|bazilik|klášter|mešit|synagog|temple|church|cathedral|basilica|monaster|abbey|mosque|pagod|stúp/i],
  ['hrad', /hrad(?!b)|zám(ek|k)|palác|castle|palace|château|chateau|rezidenc/i], ['tech', /pevnost|hradb|opevn|most(?!\p{L})|akvadukt|věž|fort|city wall|defensive|bridge|aqueduct|tower|maják/iu], ['socha', /soch|pomník|památník|statue|sculpture|memorial|monument(?!al)/i],
  ['arch', /archeolog|archaeolog|ruin|zanikl|starověk|menhir|megalit|kruh|amfiteátr|amphitheat|ancient city|ancient|akropol|citadel/i], ['mesto', /historické (centrum|město|jádro)|old town|historic (centre|district)|městsk/i]];
const moCat = (labels, text) => { for (const t of [labels, text]) for (const [k, re] of MRULES) if (re.test(t)) return k; return ''; };
function wdYear(c) {
  const v = c?.mainsnak?.datavalue?.value; if (!v?.time) return '';
  const y = parseInt(v.time, 10), a = Math.abs(y), bc = y < 0 ? ' př. n. l.' : ''; if (!a) return '';
  if (v.precision === 7) return `${Math.ceil(a / 100)}. století${bc}`;
  if (v.precision === 6) return `${Math.ceil(a / 1000)}. tisíciletí${bc}`;
  return v.precision < 6 ? '' : `${c.qualifiers?.P1480 || v.precision === 8 ? 'kolem ' : ''}${a}${bc}`;
}
async function wdMon(item) {
  if (!item) return {};
  const api = q => fetch(`https://www.wikidata.org/w/api.php?${q}&format=json&formatversion=2&origin=*`).then(r => { if (!r.ok) throw new Error('wd'); return r.json(); });
  const c = (await api(`action=wbgetentities&ids=${item}&props=claims`)).entities[item].claims || {};
  const best = p => { const a = (c[p] || []).filter(x => x.rank !== 'deprecated'), pr = a.filter(x => x.rank === 'preferred'); return pr.length ? pr : a; };
  const ids = (p, n) => best(p).map(x => x.mainsnak?.datavalue?.value?.id).filter(Boolean).slice(0, n);
  const g = {country:ids('P17',1), culture:ids('P2596',2), style:ids('P149',2), kind:ids('P31',6), who:ids('P88',2), arch:ids('P84',2), founder:ids('P112',2)};
  const all = [...new Set(Object.values(g).flat())].slice(0, 50);
  const L = all.length ? (await api(`action=wbgetentities&ids=${all.join('|')}&props=labels|sitelinks&sitefilter=cswiki&languages=cs|en`)).entities : {};
  const nm = q => L[q]?.labels?.cs?.value || L[q]?.labels?.en?.value || '', list = a => a.map(nm).filter(Boolean).join(', ');
  const who = [...new Set([...g.who, ...g.founder])].slice(0, 2);
  // krátce o lidech: první dvě věty z české Wikipedie
  const bio = {};
  try {
    const ts = [...new Set([...who, ...g.arch])].map(q => [q, L[q]?.sitelinks?.cswiki?.title]).filter(x => x[1]);
    if (ts.length) {
      const q = (await fetch(`https://cs.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&exsentences=2&exlimit=max&redirects=1&format=json&formatversion=2&origin=*&titles=${encodeURIComponent(ts.map(x => x[1]).join('|'))}`).then(r => r.json())).query;
      const to = Object.fromEntries((q.redirects || []).map(x => [x.from, x.to]));
      for (const [id, t] of ts) bio[id] = q.pages.find(p => p.title === (to[t] || t))?.extract?.trim() || '';
    }
  } catch (e) {}
  const bios = a => a.map(q => bio[q]).filter(Boolean).join('\n\n');
  return {country:list(g.country), culture:list(g.culture), style:list(g.style), year:wdYear(best('P571')[0]),
    patron:list(who), architect:list(g.arch), patronInfo:bios(who), architectInfo:bios(g.arch),
    kinds:g.kind.map(q => [L[q]?.labels?.cs?.value, L[q]?.labels?.en?.value].join(' ')).join(' '), unesco:(c.P1435 || []).some(x => x.rank !== 'deprecated' && x.mainsnak?.datavalue?.value?.id === 'Q9259')};
}
const HIST = [[2, /postav|zbudov|vybudov|založ|vznik|stavb|dokonč|zahájen|nechal/i], [2, /stol(etí|\.)|n\. l\.|(?<!\d)\d{3,4}(?!\d)|let(ech)?/i], [1, /král|císař|faraon|vlád|dynasti|architekt|panovn/i], [1, /zničen|objeven|opuštěn|obnoven|rekonstru|požár|zemětřes/i]];
// věty o tom, kdo a proč stavbu zadal a kdo na ní pracoval
const WHY = [[3, /nechal[aiy]?\s+(?:\S+\s+){0,5}(postavit|vybudovat|zbudovat|vystavět|zřídit)|na (příkaz|popud|počest|objednávku)|z (příkazu|popudu|iniciativy)|dal\s+(?:\S+\s+){0,3}(postavit|vybudovat)/i],
  [3, /architekt|stavitel|dělní[ck]|řemeslní|otro[ck]|stavební mist|kamení[ck]/i], [2, /jako (?:\S+\s+){0,2}(hrobk|chrám|sídlo|pomník|památk|pevnost|mauzole)|účel|sloužil|zasvěcen|kvůli|důvod/i], [1, /král|císař|faraon|panovní|vlád|kníž|biskup|papež/i], [1, /postav|stavb|vybudov/i]];
const whyText = p => pick(sentences(body2(p).replace(/\n==+[^=]*==+/g, '\n')), WHY, 3, 650, 4);
function histText(p) {
  const m = body2(p).match(/\n(==+)\s*(?:Historie|Dějiny|Vznik|Výstavba|Stavba|Stavební|Popis a historie|Objev)[^=\n]*==+\s*\n([\s\S]*?)(?=\n==[^=]|$)/i);
  const t = m && pick(sentences(m[2].replace(/\n===+[^=]*===+/g, '\n')), HIST, 4, 750, 2);
  return t && t.length > 80 ? t : pick(sentences(body2(p).slice(p.full.length).replace(/\n==+[^=]*==+/g, '\n')), HIST, 3, 600, 4);
}
async function monInfo(name, at) {
  const p = await wikiMon(name, at); if (!p) return {p:null, ok:true, w:{}};
  let w = {}, ok = true; try { w = await wdMon(p.item); } catch (e) { ok = false; }
  const cs = p.lang === 'cs';
  const why = cs ? whyText(p) : '', histAll = cs ? histText(p) : '', ws = sentences(why);
  const hist = sentences(histAll).filter(x => !ws.includes(x)).join(' ');      // co je v „Proč a jak vznikla“, neopakuj v historii
  return {p, ok, w, cat:moCat(w.kinds || '', p.full.slice(0, 300)), note:cs ? p.text : '', why, histAll, hist:hist.length > 60 ? hist : ''};
}

// ---- formulář památky
$('oCat').innerHTML = '<option value="">Neurčeno</option>' + Object.entries(MCAT).map(([k,v]) => `<option value="${k}">${v[1]} ${v[0]}</option>`).join('');
$('oMonths').innerHTML = $('fMonths').innerHTML;
$('oMonths').addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); });
const MINFO = 2;                              // 1 = základ, 2 = i stavitelé
let moEdit = null, moInfo = 0, oReq = 0;
const oPhoto = photoEditor('o');
const OF = {oCountry:'country', oYear:'year', oPatron:'patron', oPatronInfo:'patronInfo', oArchitect:'architect', oArchitectInfo:'architectInfo', oWhy:'why', oCulture:'culture', oStyle:'style', oHist:'hist'};
const showLoc = () => { const a = parseFloat($('oLat').value), b = parseFloat($('oLng').value); $('oLocT').textContent = isFinite(a) && isFinite(b) ? `Poloha: ${a.toFixed(4)}, ${b.toFixed(4)}` : 'Poloha zatím není vybraná.'; };
const showAge = () => { const a = ageText($('oYear').value); $('oAge').textContent = a ? `Stáří: ${a}` : 'Např. kolem 2560 př. n. l., 12. století nebo 1632–1653. Stáří se spočítá samo.'; };
$('oYear').addEventListener('input', showAge);
function openMonForm(it, preset) {
  moEdit = it || null; oReq++; const p = preset || {};
  $('moFormTitle').textContent = it ? 'Upravit památku' : 'Nová památka';
  $('oName').value = it?.name || p.name || ''; $('oCat').value = it?.mo.cat || ''; $('oUnesco').checked = !!it?.mo.unesco;
  for (const [id,k] of Object.entries(OF)) $(id).value = it?.mo[k] || '';
  $('oNote').value = it?.note || ''; $('oLink').value = it?.link || ''; $('oTags').value = it?.tags.length ? it.tags.map(t => '#' + t).join(' ') : '';
  $('oHours').value = it?.f.hours || ''; $('oPrice').value = it?.f.price || '';
  $('oLat').value = it?.lat ?? p.lat ?? ''; $('oLng').value = it?.lng ?? p.lng ?? '';
  $('oMonths').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', !!it && it.months.includes(+b.dataset.m)));
  $('oNotes').innerHTML = ''; (it?.notes || []).forEach(n => addNoteRow(n, 'oNotes'));
  moInfo = it?.info || 0; $('oMsg').textContent = ''; $('oMoreBox').open = !!it;
  oPhoto.open(it); showLoc(); showAge(); show('moFormOv'); if (!it) $('oName').focus();
}
$('oCancel').addEventListener('click', () => { oReq++; hide('moFormOv'); });
$('oNoteAdd').addEventListener('click', () => addNoteRow(null, 'oNotes').querySelector('textarea').focus());
$('oNotes').addEventListener('click', e => { if (e.target.closest('button')) e.target.closest('.nrow').remove(); });
$('oPick').addEventListener('click', () => startPick({lat:'oLat', lng:'oLng', ov:'moFormOv', done:showLoc}));
async function fillMonForm() {
  const name = $('oName').value.trim(), my = ++oReq; if (!name) { $('oMsg').textContent = 'Nejdřív napiš název.'; return; }
  $('oMsg').textContent = 'Hledám údaje…';
  const at = {lat:parseFloat($('oLat').value), lng:parseFloat($('oLng').value)};
  try {
    const r = await monInfo(name, isFinite(at.lat) && isFinite(at.lng) ? at : null), p = r.p; if (my !== oReq) return;
    if (!p) { $('oMsg').textContent = 'Na Wikipedii jsem památku nenašla. Zkus přesnější název, nebo údaje vyplň sama.'; return; }
    const set = (id, v) => { if (v && !$(id).value.trim()) $(id).value = v; };
    for (const [id,k] of Object.entries(OF)) set(id, r[k] || r.w[k]);
    set('oCat', r.cat); set('oNote', r.note); set('oLink', p.url); if (r.w.unesco) $('oUnesco').checked = true;
    if (p.coord && !$('oLat').value) { $('oLat').value = p.coord.lat.toFixed(5); $('oLng').value = p.coord.lng.toFixed(5); }
    oPhoto.web(p.photo, p.url); if (r.ok) moInfo = MINFO;
    showLoc(); showAge(); $('oMoreBox').open = true;
    $('oMsg').textContent = `Doplněno z článku „${p.title}“${p.lang === 'en' ? ' (anglická Wikipedie, bez českého popisu)' : ''}. Zkontroluj, jestli jde o správnou památku.`;
  } catch (e) { if (my === oReq) $('oMsg').textContent = 'Údaje teď nejdou načíst (jsi online?).'; }
}
$('oFill').addEventListener('click', fillMonForm);
$('moForm').addEventListener('submit', async e => {
  e.preventDefault(); const name = $('oName').value.trim(); if (!name) return;
  if (!$('oLat').value && !moEdit) await fillMonForm(); else oReq++;       // stačí napsat název: polohu a údaje zkusí najít sama
  const lat = parseFloat($('oLat').value), lng = parseFloat($('oLng').value);
  if (!isFinite(lat) || !isFinite(lng)) { $('oMsg').textContent = 'Polohu se nepodařilo najít. Klepni na „Vybrat polohu v mapě“.'; $('oMsg').scrollIntoView({block:'center'}); return; }
  const id = moEdit?.id || uid('i'), own = await oPhoto.save(id); if (own === null) return;
  const mo = {cat:$('oCat').value, unesco:$('oUnesco').checked}; for (const [i,k] of Object.entries(OF)) mo[k] = $(i).value.trim();
  const f = {...(moEdit?.f || {}), hours:$('oHours').value.trim(), price:$('oPrice').value.trim()};
  const it = clean({...(moEdit || {}), id, type:'pamatky', name, lat, lng, mo, f, own, ...oPhoto.value(), info:moInfo, note:$('oNote').value.trim(), link:$('oLink').value.trim(), tags:parseTags($('oTags').value),
    months:[...$('oMonths').querySelectorAll('button[aria-pressed=true]')].map(b => +b.dataset.m), notes:readNotes(moEdit?.notes || [], 'oNotes', 'pamatky'), deleted:false});
  hide('moFormOv'); st.types.pamatky = true; const more = galAfter; galAfter = false; saveItem(it); openMon(id); if (more) openGalAdd(id);
});

// ---- hromadné doplnění
let moFilling = false;
async function fillMons() {
  if (moFilling) return; moFilling = true;
  const todo = monuments().filter(i => i.info < MINFO).map(i => i.id); let ok = 0, fail = 0;
  for (let i = 0; i < todo.length; i++) {
    $('mInfo').textContent = `Hledám údaje a fotky… ${i + 1} z ${todo.length}`;
    const a = store[todo[i]]; if (!a || a.deleted) continue;
    try {
      const r = await monInfo(a.name, a), s = store[todo[i]];
      if (s && !s.deleted) {
        if (r.p) {
          const first = !s.info;               // podruhé doplní jen nová pole, smazané údaje nevrací
          if (!first && !r.w.patron && r.w.architect && s.mo.patron === r.w.architect) s.mo.patron = '';   // dřív se architekt ukládal do společného pole
          for (const k of first ? Object.values(OF) : ['patron','patronInfo','architect','architectInfo','why']) if (!s.mo[k]) s.mo[k] = r[k] || r.w[k] || '';
          if (!first && s.mo.hist && s.mo.hist === r.histAll) s.mo.hist = r.hist;
          if (first) {
          if (!s.mo.cat) s.mo.cat = r.cat; if (r.w.unesco) s.mo.unesco = true;
          // popis: tvůj text zůstane, úvod z Wikipedie se přidá pod něj
          if (r.note && !s.note.includes(r.note)) s.note = [s.note, r.note].filter(Boolean).join('\n\n');
          if (!s.link) s.link = r.p.url; if (!s.photo && r.p.photo) { s.photo = r.p.photo; s.photoSrc = r.p.url; }
          }
          ok++;
        }
        if (r.ok) s.info = MINFO; s.updated = Date.now(); dirty.add(s.id);
      }
      fail = 0;
    } catch (e) { if (++fail >= 3) break; }
    await new Promise(r => setTimeout(r, 250));
  }
  moFilling = false; persist(); render(); scheduleSync();
  $('mInfo').insertAdjacentHTML('afterbegin', `<span><b>${fail >= 3 ? 'Zdroje teď neodpovídají, zkus to později.' : `Doplněno ${ok} z ${todo.length}.`}</b></span>`);
}

// ---- ovládání
$('mEra').innerHTML = '<option value="">Všechna období</option>' + Object.entries(ERAS).map(([k,v]) => `<option value="${k}">${v[0]}</option>`).join('');
$('mq').addEventListener('input', e => { st.mq = e.target.value.trim(); renderMon(); });
$('mSearch').addEventListener('submit', e => { e.preventDefault(); $('mq').blur(); });
$('mFilt').addEventListener('click', () => { $('mMore').classList.toggle('hide'); renderMon(); });
for (const [id,k] of [['mEra','mEra'],['mSort','mSort']]) $(id).addEventListener('change', e => { st[k] = e.target.value; renderMon(); });
$('mUnesco').addEventListener('change', e => { st.mUnesco = e.target.checked; renderMon(); });
$('mStatus').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { st.mStatus = b.dataset.s; renderMon(); } });
$('mCats').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { st.mCat = b.dataset.c; renderMon(); } });
$('mInfo').addEventListener('click', e => { const a = e.target.closest('button')?.dataset.act;
  if (a === 'clear') { st.mCat = st.mEra = st.where = st.mStatus = st.mq = ''; st.mUnesco = false; $('mq').value = ''; render(); }
  if (a === 'fill') fillMons(); });
$('mCards').addEventListener('click', e => { const b = e.target.closest('[data-mo]'); if (b) openMon(b.dataset.mo); });

// ---------- filtr „Kde“: země, okolí místa nebo uložený okruh (společný pro flóru a faunu, památky i mapu)
const countryOf = it => it.type === 'pamatky' ? it.mo.country : it.country;
function inPlace(it) {
  const w = st.where; if (!w) return true;
  if (w === 'near') return !st.near || km(st.near, it) <= st.nearKm;
  if (w[0] === 't') { const t = store[w.slice(2)]; return !!t && !t.deleted && t.stops.includes(it.id); }
  return countryOf(it) === w.slice(2);
}
// stav bodu: u přírody podle karty druhu, jinak přímo u bodu
const statusOf = it => (it.sp && store[it.sp] && !store[it.sp].deleted ? store[it.sp].status : it.status) || '';
let whereSig = '', geoBusy = 0;
function renderWhere() {
  const cs = [...new Set([...live().map(countryOf), ...species().flatMap(s => s.areas.flatMap(a => a.countries))].filter(c => c && c !== '-'))].sort((a,b) => a.localeCompare(b, 'cs')), ts = trips();
  if (st.where[0] === 'c' && !cs.includes(st.where.slice(2))) cs.push(st.where.slice(2));
  if (st.where[0] === 't' && !ts.some(t => t.id === st.where.slice(2))) st.where = '';
  const sig = JSON.stringify([cs, ts.map(t => [t.id, t.name]), st.where, st.near, st.nearKm, geoBusy, st.nearMsg]);
  if (sig === whereSig) return; whereSig = sig;
  const o = (v,l) => `<option value="${esc(v)}"${v === st.where ? ' selected' : ''}>${esc(l)}</option>`;
  document.querySelectorAll('.where').forEach(d => {
    const typed = d.querySelector('.wq')?.value;
    d.innerHTML = `<select class="wsel" aria-label="Kde">${o('', 'Kdekoli na světě')}${o('near', 'V okolí místa…')}${ts.length ? `<optgroup label="Moje okruhy">${ts.map(t => o('t:' + t.id, t.name || 'Bez názvu')).join('')}</optgroup>` : ''}${cs.length ? `<optgroup label="Země">${cs.map(c => o('c:' + c, c)).join('')}</optgroup>` : ''}</select>`
      + (st.where === 'near' ? `<div class="wn1"><input class="wq" placeholder="Např. Brno nebo Island" aria-label="Místo" enterkeyhint="search"><select class="wkm" aria-label="Vzdálenost">${[10,30,50,100,300,1000].map(k => `<option value="${k}"${k === st.nearKm ? ' selected' : ''}>do ${k.toLocaleString('cs-CZ')} km</option>`).join('')}</select><button type="button" class="sm" data-w="find">Najít</button><button type="button" class="sm" data-w="me">Moje poloha</button></div><p class="hint">${esc(st.nearMsg || (st.near ? `Do ${st.nearKm} km od: ${st.near.name}` : 'Napiš místo a klepni na Najít.'))}</p>` : '')
      + (geoBusy ? `<p class="hint">Zjišťuji země u uložených míst, zbývá ${geoBusy}…</p>` : '');
    if (typed && d.querySelector('.wq')) d.querySelector('.wq').value = typed;
  });
}
async function findNear(q) {
  if (q.length < 2) return; st.nearMsg = 'Hledám místo…'; renderWhere();
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=cs&q=${encodeURIComponent(q)}`).then(r => r.json());
    if (r[0]) { st.near = {lat:+r[0].lat, lng:+r[0].lon, name:r[0].name || q}; st.nearMsg = ''; } else st.nearMsg = 'Tohle místo jsem nenašla. Zkus ho napsat jinak.';
  } catch (e) { st.nearMsg = 'Hledání míst teď nejde (jsi online?).'; }
  render();
}
document.addEventListener('change', e => {
  if (e.target.matches('.wsel')) { st.where = e.target.value; if (st.where) fillCountries(); render(); }
  if (e.target.matches('.wkm')) { st.nearKm = +e.target.value; render(); }
});
document.addEventListener('click', e => {
  const b = e.target.closest('[data-w]'); if (!b) return;
  if (b.dataset.w === 'find') findNear(b.closest('.where').querySelector('.wq').value.trim());
  else locate(false, me => { st.near = {...me, name:'moje poloha'}; st.nearMsg = ''; render(); });
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches && e.target.matches('.wq')) { e.preventDefault(); findNear(e.target.value.trim()); } });
document.addEventListener('focusin', e => { if (e.target.matches('.wsel')) fillCountries(); });
// zemi u bodů zjistí jednou podle polohy (OpenStreetMap, nejvýš 1 dotaz za sekundu) a uloží ji k bodu
let geoRun = false;
async function fillCountries() {
  if (geoRun || !navigator.onLine) return; geoRun = true;
  const need = () => live().filter(it => !countryOf(it));
  let fail = 0;
  for (const id of need().map(it => it.id)) {
    const a = store[id]; if (!a || a.deleted || countryOf(a)) continue;
    geoBusy = need().length; renderWhere();
    const wait = 1100 - (Date.now() - lastRev); if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastRev = Date.now();
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=3&accept-language=cs&lat=${a.lat}&lon=${a.lng}`).then(r => r.json()), s = store[id];
      if (s && s.lat === a.lat && s.lng === a.lng) { const c = r.address?.country || '-'; if (s.type === 'pamatky') s.mo.country = c === '-' ? '' : c; else s.country = c; }
      fail = 0;
    } catch (e) { if (++fail >= 3) break; }
  }
  geoBusy = 0; geoRun = false; persist(); render();
}

// ---- přepínání obrazovek (spodní lišta v mobilu, přepínač nahoře v počítači)
function setView(v) {
  if (picking) setPick(false);
  if (pickForForm && v !== 'map') endPick();
  if (draw && v !== 'map') endDraw();
  $('acts').classList.remove('open');
  if (v === 'atlas' || v === 'pamatky') { st.view = v; markView(); render(); return; }
  setTab(v); if (v === 'map' && mobile()) sheet(false);
}
function markView() {
  document.body.dataset.view = st.view;
  document.querySelectorAll('[data-view-btn]').forEach(b => {
    const k = b.dataset.viewBtn, on = k === st.view || (k === 'map' && !!b.closest('#vsw') && ['notes','trip'].includes(st.view));
    b.setAttribute('aria-pressed', on);
  });
}
document.querySelectorAll('[data-view-btn]').forEach(b => b.addEventListener('click', () => setView(b.dataset.viewBtn)));
function addHere() {
  if (picking) { setPick(false); return; }
  if (st.view === 'atlas') openSpForm();
  else if (st.view === 'pamatky') openMonForm();
  else if (st.view === 'map') setPick(true);
  else show('addOv');
}
$('navAdd').addEventListener('click', addHere);
$('addBtn').addEventListener('click', addHere);
$('addSp').addEventListener('click', () => { hide('addOv'); setView('atlas'); openSpForm(); });
$('addMo').addEventListener('click', () => { hide('addOv'); setView('pamatky'); openMonForm(); });
$('addPt').addEventListener('click', () => { hide('addOv'); setView('map'); setPick(true); });
$('addClose').addEventListener('click', () => hide('addOv'));
$('menuBtn').addEventListener('click', () => $('menuBtn').setAttribute('aria-expanded', $('acts').classList.toggle('open')));
document.addEventListener('click', e => { if (!e.target.closest('#acts,#menuBtn') || e.target.closest('#acts button')) { $('acts').classList.remove('open'); $('menuBtn').setAttribute('aria-expanded', false); } });
$('status').addEventListener('click', () => { if (mobile()) sheet(!$('sheet').classList.contains('open')); });

// ---------- synchronizace (Supabase)
const CFG = window.MAPA_CONFIG || {};
const sb = (CFG.supabaseUrl && CFG.supabaseAnonKey && window.supabase) ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {auth:{persistSession:true, autoRefreshToken:true}}) : null;
let session = null, syncing = false, syncTimer = null, photoErr = '', ready = false;

(() => { const d = document.createElement('div'); d.id = 'sync'; d.innerHTML = '<b></b><span></span>'; $('sub').after(d); })();
function syncBadge(state, text) { const s = $('sync'); s.className = state; s.querySelector('span').textContent = text; }
function idleBadge() {
  if (storeFull) { syncBadge('err', 'Poslední změny se neuložily, úložiště je plné! Klikni na Data → Stáhnout zálohu.'); return; }
  if (!sb) syncBadge('', 'Ukládá se jen v tomto zařízení');
  else if (!session) syncBadge('wait', 'Nepřihlášeno – přihlas se v Účtu');
  else if (!navigator.onLine) syncBadge('wait', `Offline – ${dirty.size} změn čeká`);
  else { const t = lsGet(K_SYNC, 0); syncBadge(photoErr ? 'err' : dirty.size ? 'wait' : 'ok', photoErr ? photoErr : dirty.size ? `${dirty.size} změn čeká na odeslání` : `Synchronizováno ${t ? new Date(t).toLocaleTimeString('cs-CZ',{hour:'2-digit',minute:'2-digit'}) : ''}`); }
}
function scheduleSync() { idleBadge(); clearTimeout(syncTimer); syncTimer = setTimeout(sync, 1500); }

// všechny řádky po tisících (Supabase víc najednou nevrátí)
async function pullAll() {
  const out = [];
  for (let from = 0;; from += 1000) {
    const {data, error} = await sb.from('items').select('id,data').order('id').range(from, from + 999);
    if (error) throw error;
    out.push(...(data || [])); if (!data || data.length < 1000) return out;
  }
}
async function sync() {
  if (!ready) return;                          // nejdřív se musí načíst data z tohoto zařízení
  if (!sb || !session || syncing || !navigator.onLine) { idleBadge(); return; }
  syncing = true; syncBadge('wait', 'Synchronizuji…'); let retry = false;
  try {
    const remote = new Map();
    for (const row of await pullAll()) { const it = clean(row.data); if (it) remote.set(it.id, it); }
    for (const [id, r] of remote) {
      const l = store[id];
      if (!l && /^s\d+$/.test(id) && r.updated <= 1) continue;            // ukázka, která už v aplikaci není
      if (!l || r.updated > l.updated) { store[id] = r; dirty.delete(id); }
      else if (r.updated === l.updated) dirty.delete(id);
    }
    const push = [...dirty].map(id => store[id]).filter(it => it && (!remote.has(it.id) || it.updated > remote.get(it.id).updated)).map(it => JSON.parse(JSON.stringify(it)));
    const me = session.user.id;
    for (const id of [...dirty]) if (!push.some(p => p.id === id)) dirty.delete(id);
    for (let i = 0; i < push.length; i += 200) {
      const chunk = push.slice(i, i + 200).map(it => ({user_id:me, id:it.id, data:it, updated_at:new Date(it.updated || Date.now()).toISOString()}));
      const {error} = await sb.from('items').upsert(chunk, {onConflict:'user_id,id'});
      if (error) throw error;
      // co se mezitím změnilo, čeká dál
      for (const c of chunk) if (!store[c.id] || store[c.id].updated === c.data.updated) dirty.delete(c.id);
    }
    linkSpecies(); persist(); lsSet(K_SYNC, Date.now()); render();
    photoErr = ''; try { await syncPhotos(me); } catch (e) { console.warn('Photo sync', e); photoErr = 'Zápisky uložené, fotky zatím ne'; retry = true; }
    idleBadge();
  } catch (e) {
    console.warn('Sync error', e);
    syncBadge('err', 'Synchronizace selhala – zkusím znovu'); retry = true;
  } finally { syncing = false; clearTimeout(syncTimer); if (retry) syncTimer = setTimeout(sync, 30000); else if (dirty.size) syncTimer = setTimeout(sync, 1500); }
}
// ---- vlastní fotky v Supabase Storage (soukromý bucket „fotky“, každý uživatel má svou složku)
// K_PH: které verze jsou už vyřízené (klíč -> cesta), K_PHN: nové v tomto zařízení, K_PHX: ke smazání na serveru
const photoPath = (me, r, key) => `${me}/${key.replace('#', '__')}${key === r.id ? '__main_' + r.own : ''}.jpg`.replace(/[^\w./-]/g, '_');
async function syncPhotos(me) {
  const box = sb.storage.from('fotky'), want = [...species(), ...monuments()].flatMap(r => ownKeys(r).map(key => ({key, path:photoPath(me, r, key)})));
  let n = 0;
  for (const {key, path} of want) {
    const have = lsGet(K_PH, {}), fresh = lsGet(K_PHN, {});
    const local = ownUrl.has(key) ? await readOwn(key) : null, mine = local && (fresh[key] || !have[key]);
    if (have[key] === path && local && !fresh[key]) continue;
    syncBadge('wait', `Ukládám fotky… ${++n}`);
    if (mine) {
      const {error} = await box.upload(path, local, {contentType:'image/jpeg', upsert:true}); if (error) throw error;
      if (have[key] && have[key] !== path) lsSet(K_PHX, [...lsGet(K_PHX, []), have[key]]);
      const f = lsGet(K_PHN, {}); if (f[key] === fresh[key]) { delete f[key]; lsSet(K_PHN, f); }
    } else {
      const {data, error} = await box.download(path);
      if (error || !data) { if (error && /not.?found|400|404/i.test(`${error.message} ${error.statusCode || error.status || ''}`)) continue; throw error || new Error('download'); }   // druhé zařízení ji ještě neodeslalo
      await putOwn(key, data, true);
    }
    const h = lsGet(K_PH, {}); h[key] = path; lsSet(K_PH, h);
  }
  const del = lsGet(K_PHX, []).filter(p => !want.some(w => w.path === p));
  if (del.length) { const {error} = await box.remove(del); if (error) throw error; lsSet(K_PHX, []); }
  if (n) render();
}
addEventListener('online', scheduleSync);
addEventListener('offline', idleBadge);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleSync(); });
setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 120000);

function renderAcct() {
  $('acctInfo').textContent = sb
    ? 'Po přihlášení se karty, zápisky, okruhy i vlastní fotky samy ukládají na internet a jsou stejné ve všech tvých zařízeních (počítač, iPhone).'
    : 'Synchronizace zatím není nastavená: v souboru config.js chybí adresa a klíč Supabase. Postup je v návodu. Do té doby se vše ukládá jen v tomto zařízení.';
  $('acctLogin').classList.toggle('hide', !sb || !!session);
  $('acctIn').classList.toggle('hide', !session);
  if (session) $('acctWho').textContent = `Přihlášena jako ${session.user.email}`;
}
$('acctBtn').addEventListener('click', () => { renderAcct(); show('acctOv'); });
$('acctClose').addEventListener('click', () => hide('acctOv'));
$('acctForm').addEventListener('submit', async e => {
  e.preventDefault(); if (!sb) return;
  $('acctMsg').textContent = 'Přihlašuji…';
  const {error} = await sb.auth.signInWithPassword({email:$('aEmail').value.trim(), password:$('aPass').value});
  $('acctMsg').textContent = error ? `Nepovedlo se: ${error.message}` : '';
});
$('aSignup').addEventListener('click', async () => {
  if (!sb) return;
  if (!$('aEmail').value || $('aPass').value.length < 6) { $('acctMsg').textContent = 'Vyplň e-mail a heslo (aspoň 6 znaků).'; return; }
  $('acctMsg').textContent = 'Zakládám účet…';
  const {data, error} = await sb.auth.signUp({email:$('aEmail').value.trim(), password:$('aPass').value, options:{emailRedirectTo:location.origin + location.pathname}});
  $('acctMsg').textContent = error ? `Nepovedlo se: ${error.message}` : (data.session ? '' : 'Účet je založený. Potvrď e-mail (odkaz ti přišel do schránky) a pak se tady přihlas.');
});
$('aOut').addEventListener('click', async () => { await sb.auth.signOut(); });
$('aSync').addEventListener('click', async () => { $('acctMsg2').textContent = 'Synchronizuji…'; await sync(); $('acctMsg2').textContent = dirty.size ? 'Něco se nepovedlo, zkus to za chvíli.' : 'Hotovo.'; });
if (sb) {
  sb.auth.onAuthStateChange((_ev, s) => {
    const was = !!session; session = s; renderAcct(); idleBadge();
    if (s && !was) { hide('acctOv'); sync(); }
  });
}

// ---------- data: export / import
function exportJson(photos) {
  const strip = ({updated, deleted, ...r}) => r;
  return JSON.stringify([...[...live(), ...species(), ...trips()].map(strip), ...(photos || [])], null, 1);
}
$('dataBtn').addEventListener('click', () => { $('dataTxt').value = exportJson(); $('dataMsg').textContent = ''; show('dataOv'); });
$('dataClose').addEventListener('click', () => hide('dataOv'));
$('copyBtn').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('dataTxt').value); $('dataMsg').textContent = 'Zkopírováno.'; }
  catch (e) { $('dataTxt').select(); $('dataMsg').textContent = 'Označeno – zkopíruj ručně.'; }
});
const toData = blob => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => no(f.error); f.readAsDataURL(blob); });
$('dlBtn').addEventListener('click', async () => {
  const photos = [];
  for (const k of [...species(), ...monuments()].flatMap(ownKeys)) if (ownUrl.has(k)) {
    try { photos.push({kind:'photo', id:k, data:await toData(await fetch(ownUrl.get(k)).then(r => r.blob()))}); } catch (e) { $('dataMsg').textContent = 'Některou vlastní fotku se do zálohy nepodařilo přidat.'; }
  }
  const blob = new Blob([exportJson(photos)], {type:'application/json'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `mapa-prirody-zaloha-${new Date().toLocaleDateString('sv-SE')}.json`; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
});
$('impBtn').addEventListener('click', () => importText($('dataTxt').value));
$('impFileBtn').addEventListener('click', () => $('impFile').click());
$('impFile').addEventListener('change', async () => { const f = $('impFile').files[0]; $('impFile').value = ''; if (f) importText(await f.text()); });
async function importText(txt) {
  let arr; try { arr = JSON.parse(txt); } catch (e) { $('dataMsg').textContent = 'Tohle není platný JSON.'; return; }
  if (!Array.isArray(arr)) { $('dataMsg').textContent = 'Čekám seznam bodů v hranatých závorkách [ ].'; return; }
  let n = 0; const now = Date.now();
  for (const x of arr) {
    const it = clean(x); if (!it) continue;
    const cur = store[it.id];
    if (cur && !cur.deleted && JSON.stringify({...cur, updated:0}) === JSON.stringify({...it, updated:0})) continue;
    it.updated = now + n; it.deleted = false; store[it.id] = it; dirty.add(it.id); n++;
  }
  let ph = 0;
  for (const x of arr) if (x && x.kind === 'photo' && store[String(x.id).split('#')[0]] && /^data:image\//.test(x.data || '')) {
    try { const [head, b64] = x.data.split(','), bin = atob(b64);
      await putOwn(x.id, new Blob([Uint8Array.from(bin, c => c.charCodeAt(0))], {type:head.slice(5).split(';')[0]})); ph++; } catch (e) {}
  }
  linkSpecies(); persist(); render(); scheduleSync();
  $('dataMsg').textContent = `Importováno ${n} ${plural(n,'záznam','záznamy','záznamů')}${ph ? ` a ${ph} ${plural(ph,'fotka','fotky','fotek')}` : ''}.`;
}

// ---------- start
markView();
async function start() {
  if (!store) store = {};
  // ukázkové body: nové doplní, neupravené (updated = 1) obnoví na aktuální verzi; tvoje úpravy a smazání zůstávají
  try {
    const a = await fetch('samples.json', {cache:'no-cache'}).then(r => r.json()), keep = new Set();
    for (const x of a) {
      const it = clean(x); if (!it) continue;
      const cur = store[it.id];
      keep.add(it.id);
      if (!cur || (cur.updated <= 1 && !cur.deleted)) { it.updated = 1; store[it.id] = it; if (!cur) dirty.add(it.id); }
    }
    // ukázky, které už v souboru nejsou, zmizí, ale jen když jsi je neupravila
    if (keep.size) for (const id in store) if (/^s\d+$/.test(id) && !keep.has(id) && store[id].updated <= 1) { delete store[id]; dirty.delete(id); }
  } catch (e) {}
  persist();
  for (const id in store) { const it = clean(store[id]); if (it) store[id] = it; else delete store[id]; }
  linkSpecies(); persist();
  render(); idleBadge();
  try { await loadOwn(); if (ownUrl.size) { renderAtlas(); renderMon(); } } catch (e) {}
  ready = true;
  if (sb) { const {data} = await sb.auth.getSession(); session = data.session; renderAcct(); idleBadge(); if (session) sync(); }
}
start();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
})();
