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
  akce:{l:'Akce',hex:'#e0306d'}, festivaly:{l:'Festivaly',hex:'#ea7a00'}, zazitky:{l:'Zážitky',hex:'#0891b2'}
};
// která pole formuláře patří ke které kategorii (prvky s data-for v index.html)
const NO_MONTHS = new Set(['historie']);
const OLD_CAT = {misto:'zazitky', zajimavost:'historie', geologie:'priroda', tip:'zazitky', kultura:'akce'};   // převod ze starších verzí
// pole specifická pro kategorii, ukládají se do it.f
const FIELDS = {
  place:'Místo', person:'Osobnost', event:'Událost', territory:'Území', hours:'Otevírací doba', price:'Cena',
  days:'Počet dní konání', duration:'Doba trvání', subject:'Co se slaví'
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
const K_ITEMS = 'mapa.items.v2', K_DIRTY = 'mapa.dirty.v2', K_UI = 'mapa.ui.v2', K_SYNC = 'mapa.lastSync';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const plural = (n,a,b,c) => n===1 ? a : (n>=2 && n<=4 ? b : c);
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2,6);
const lsGet = (k,d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch(e) { return d; } };
const lsSet = (k,v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch(e) {} };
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
  view:'atlas', aMonths:new Set(), aGroup:'', aHab:'', aStatus:'', aq:''};   // atlas má vlastní filtry; prázdné měsíce = celý rok
if (ui.types) for (const k in st.types) if (typeof ui.types[k] === 'boolean') st.types[k] = ui.types[k];
if (!Object.values(st.types).some(Boolean)) for (const k in st.types) st.types[k] = true;
const saveUi = () => lsSet(K_UI, {types:st.types, ghost:st.ghost, base:ui.base, view:ui.view, trip:st.trip});

const live = () => Object.values(store || {}).filter(i => !i.deleted && !i.kind);
const species = () => Object.values(store || {}).filter(i => !i.deleted && i.kind === 'species');
const trips = () => Object.values(store || {}).filter(i => !i.deleted && i.kind === 'trip').sort((a,b) => b.updated - a.updated);
const persist = () => { lsSet(K_ITEMS, store); lsSet(K_DIRTY, [...dirty]); };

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
const INFO = 2;                               // verze doplňování údajů: 1 = základ, 2 = i potrava a nebezpečnost
// karta druhu: na rozdíl od bodu nemá souřadnice; body na ni odkazují přes it.sp
function cleanSpecies(x) {
  const s = {kind:'species', id:String(x.id || uid('sp_')), type:'priroda', name:String(x.name || '').slice(0,200), latin:String(x.latin || '').slice(0,200),
    group:GROUPS[x.group] ? x.group : '', habitat:cleanHabs(x.habitat), status:['seen','want'].includes(x.status) ? x.status : '',
    months:Array.isArray(x.months) ? [...new Set(x.months.map(Number).filter(m => m>=1 && m<=12))] : [],
    tags:Array.isArray(x.tags) ? [...new Set(x.tags.map(normTag).filter(Boolean))].slice(0,40) : [], f:{},
    note:String(x.note || '').slice(0,5000), link:String(x.link || '').slice(0,500), photo:String(x.photo || '').slice(0,800), photoSrc:String(x.photoSrc || '').slice(0,500), own:String(x.own || '').slice(0,40),
    order:String(x.order || '').slice(0,120), family:String(x.family || '').slice(0,120), genus:String(x.genus || '').slice(0,120),
    iucn:IUCN[x.iucn] ? x.iucn : '', iucnCz:IUCN[x.iucnCz] ? x.iucnCz : '', winter:String(x.winter || '').slice(0,3000), food:String(x.food || '').slice(0,3000), actNote:String(x.actNote || '').slice(0,3000),
    act:Array.isArray(x.act) ? [...new Set(x.act.map(Number).filter(m => m>=1 && m<=12))].sort((a,b) => a-b) : [],
    danger:DANGER[x.danger] ? x.danger : '', dangerHow:Array.isArray(x.dangerHow) ? Object.keys(DHOW).filter(k => x.dangerHow.includes(k)) : [], dangerNote:String(x.dangerNote || '').slice(0,3000), info:+x.info || 0,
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
  return it.name && isFinite(it.lat) && isFinite(it.lng) ? it : null;
}
function cleanF(f) {
  const o = {}; if (!f || typeof f !== 'object') return o;
  for (const k of [...Object.keys(FIELDS), 'recur', 'every', 'year', 'years']) {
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
  if (it.type === 'akce' && it.f.days) parts.push(`${it.f.days} ${plural(+it.f.days, 'den', 'dny', 'dní')}`);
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
  return `<div class="pop" style="--c:${t.hex}"><h3>${esc(it.name)}</h3>${it.latin ? `<div class="lt">${esc(it.latin)}</div>` : ''}<div class="tags">${tagTxt}</div>${bar0 ?? `<div class="bar" aria-label="Měsíce: ${esc(monthsText(it))}">${bar}</div>`}${fr}${it.note ? `<p>${esc(it.note)}</p>` : ''}${tg}${link.replace('>Odkaz<', '>Web<')}${notes}<div class="pa"><button data-addn="${esc(it.id)}">+ Zajímavost</button><button data-trip="${esc(it.id)}">${inTrip ? 'Z okruhu pryč' : 'Do okruhu'}</button>${it.latin ? `<button data-occ="${esc(it.latin)}">Výskyty</button>` : ''}${it.type !== 'priroda' ? '' : it.sp && store[it.sp] && !store[it.sp].deleted ? `<button data-card="${esc(it.sp)}">Karta druhu</button>` : `<button data-mkcard="${esc(it.id)}">Do atlasu</button>`}<button data-ed="${esc(it.id)}">Upravit</button><button class="del" data-del="${esc(it.id)}">Smazat</button></div></div>`;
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
  $('list').innerHTML = vis.length
    ? vis.map(it => `<li><button data-go="${esc(it.id)}"><span class="dot" style="background:${TYPES[it.type].hex}"></span><span class="nm">${esc(it.name)}</span>${it.latin ? `<span class="lt">${esc(it.latin)}</span>` : ''}<span class="mo">${esc(subLine(it))}${nc(it)}</span>${it.tags.length ? `<span class="mo tg2">${it.tags.slice(0,6).map(t => '#' + esc(t)).join(' ')}</span>` : ''}</button></li>`).join('')
    : `<li class="empty">${all.length ? 'Pro tyto měsíce a filtry tu nic není. Zkus jiný měsíc, téma nebo přidej vlastní bod.' : 'Mapa je zatím prázdná. Přidej první bod tlačítkem „+ Přidat“.'}</li>`;
  const tl = allTags().slice(0, 14);
  $('tagCloud').innerHTML = tl.length ? tagChips(tl) + (st.q.startsWith('#') ? '<button type="button" class="tagc off" data-tagclear="1">Zrušit štítek</button>' : '') : '';
  renderNotes();
  renderTrip();
  renderAtlas();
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
  if (st.view !== 'map' && (mobile() || st.view === 'atlas')) setView('map');
  if (!matches(it) || (!inMonths(it) && !st.ghost)) {   // bod je skrytý filtry: ukaž ho
    st.types[it.type] = true; st.q = ''; $('q').value = '';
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
let pickForForm = false, popupWasOpen = false, lastRev = 0;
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
  if (picking) { const p = pickPreset; setPick(false); openForm(null, e.latlng, p); fillPlace(e.latlng); return; }
  if (pickForForm) {                                   // výběr polohy pro otevřený formulář
    pickForForm = false; $('pickHint').classList.add('hide'); document.body.classList.remove('picking');
    $('fLat').value = e.latlng.lat.toFixed(5); $('fLng').value = e.latlng.wrap().lng.toFixed(5);
    show('formOv'); fillPlace(e.latlng); return;
  }
  if (popupWasOpen) { popupWasOpen = false; return; }   // první klepnutí jen zavře otevřenou kartu
  if ($('sres').innerHTML) { $('sres').innerHTML = ''; return; }
  showClicked(e.latlng);
});
$('fPickLoc').addEventListener('click', () => {
  hide('formOv'); pickForForm = true;
  if (st.view !== 'map') setView('map');
  $('pickHint').textContent = 'Klepni do mapy na místo bodu (Esc = zpět)';
  $('pickHint').classList.remove('hide'); document.body.classList.add('picking');
  const la = parseFloat($('fLat').value), lo = parseFloat($('fLng').value);
  if (isFinite(la) && isFinite(lo)) map.panTo([la, lo]);
  if (mobile()) sheet(false);
});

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
    if (b.dataset.padd) { map.closePopup(); const place = [curPlace.name, ...String(curPlace.desc).split(', ').slice(0,2)].filter(Boolean).join(', '), pre = picking && pickPreset; if (picking) setPick(false); openForm(null, L.latLng(curPlace.lat, curPlace.lng), pre ? {...pre, place, name:curPlace.name ? `${pre.name} – ${curPlace.name}` : pre.name} : {name:curPlace.name, place}); }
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
  if (picking) setPick(false);
  if (pickForForm) { pickForForm = false; $('pickHint').classList.add('hide'); document.body.classList.remove('picking'); show('formOv'); return; }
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
  if (st.aq) {
    const q = st.aq.toLowerCase();
    if (q.startsWith('#')) { const t = normTag(q); if (t && !sp.tags.some(x => x.startsWith(t))) return false; }
    else if (!fold([sp.name, sp.latin, sp.order, sp.family, sp.genus, sp.note, sp.winter, sp.food, sp.actNote, sp.dangerNote, DANGER[sp.danger]?.[0], ...sp.dangerHow.map(k => DHOW[k]), ...sp.tags, ...sp.notes.flatMap(n => [n.text, n.src]), ...pts.flatMap(p => [p.name, p.note, ...Object.values(p.f)])].join(' ')).includes(fold(q))) return false;
  }
  return true;
}
const inSpMonths = (m, set) => !set.size || (!!m && m.some(x => set.has(x)));
// vlastní fotka má přednost před fotkou z internetu
const ownUrl = new Map();                    // id druhu -> adresa vlastní fotky v tomto zařízení
const spImg = sp => (sp.own && ownUrl.get(sp.id)) || (isHttps(sp.photo) ? sp.photo : '');
const spPhoto = (sp, cls) => { const u = spImg(sp);
  return `<span class="ph ${cls || ''}" style="--g:${GHEX[sp.group] || '#5b6d74'}"><span class="ico" aria-hidden="true">${GICO[sp.group] || '🔎'}</span>${u ? `<img src="${esc(u)}" alt=""${u.startsWith('blob:') ? '' : ' loading="lazy" crossorigin="anonymous"'}>` : ''}</span>`; };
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
    $('headline').textContent = 'Atlas';
  }
  const forG = all.filter(r => spMatches(r.sp, r.pts, 'group') && inSpMonths(r.m, set));
  $('aGroups').innerHTML = `<button data-g="" aria-pressed="${!st.aGroup}">Vše ${forG.length}</button>` + Object.entries(GROUPS)
    .map(([k,l]) => [k, l, forG.filter(r => r.sp.group === k).length]).filter(x => x[2] || x[0] === st.aGroup)
    .map(([k,l,n]) => `<button data-g="${k}" aria-pressed="${st.aGroup === k}">${GICO[k]} ${l} ${n}</button>`).join('');
  document.querySelectorAll('#aStatus button').forEach(b => b.setAttribute('aria-pressed', st.aStatus === b.dataset.s));
  $('aHab').value = st.aHab;
  const nf = (st.aHab ? 1 : 0) + (st.aStatus ? 1 : 0);
  $('aFilt').textContent = nf ? `Filtry (${nf})` : 'Filtry';
  $('aFilt').setAttribute('aria-expanded', !$('aMore').classList.contains('hide'));
  const any = nf || st.aGroup || st.aq || set.size;
  const unk = set.size ? fit.filter(r => !r.m).length : 0;
  const noPh = species().filter(s => s.info < INFO).length;
  $('aInfo').innerHTML = `<span>${vis.length} ${plural(vis.length,'druh','druhy','druhů')}${any ? ` z ${all.length}` : ''}${unk ? ` · ${unk} bez zadaných měsíců` : ''}</span>`
    + (any ? '<button class="linkbtn" data-act="clear">Zrušit filtry</button>' : '')
    + (noPh && !filling ? `<button class="linkbtn" data-act="fill">Doplnit údaje a fotky (${noPh})</button>` : '');
  $('cards').innerHTML = vis.length ? vis.map(({sp, pts, m}) => `<li><button class="card" data-sp="${esc(sp.id)}">${spPhoto(sp)}
    ${sp.status ? `<span class="badge ${sp.status}">${sp.status === 'seen' ? '✓' : '★'}<span class="vh"> ${STAT[sp.status]}</span></span>` : ''}
    <span class="cb"><span class="nm">${esc(sp.name)}</span>${sp.latin ? `<span class="lt">${esc(sp.latin)}</span>` : ''}${spBar(m, set)}<span class="mt">${m ? '' : 'měsíce nezadané · '}${pts.length ? `${pts.length} ${plural(pts.length,'místo','místa','míst')}` : 'bez místa'}</span></span></button></li>`).join('')
    : `<li class="empty">${all.length ? 'Těmto filtrům nic neodpovídá.' : 'Atlas je zatím prázdný. Přidej první druh tlačítkem +, stačí napsat název.'}</li>`;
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
    <div class="hp2">${spPhoto(sp, 'side')}${!own && isHttps(sp.photo) && isHttps(sp.photoSrc) ? `<a class="fs" href="${esc(sp.photoSrc)}" target="_blank" rel="noopener">zdroj fotky</a>` : ''}</div>
    <div class="hb"><h3>Kde se nachází</h3>
      <p class="env">${esc([GROUPS[sp.group], habsText(sp.habitat)].filter(Boolean).join(' · ')) || 'Prostředí nezadané'}</p>
      ${pts.length ? `<ul class="pl">${pts.map(p => `<li><button data-place="${esc(p.id)}"><b>${esc(p.name)}</b><small>${esc([monthsText(p), p.note].filter(Boolean).join(' · '))}</small></button></li>`).join('')}</ul>` : ''}
      <div class="ra"><button class="sm" data-act="place">+ Přidat místo</button>${sp.latin ? '<button class="sm" data-act="occ">Výskyty na mapě</button>' : ''}</div>
      <div class="seg" role="group" aria-label="Můj stav">${Object.entries(STAT).map(([k,l]) => `<button data-stat="${k}" aria-pressed="${sp.status === k}">${k === 'seen' ? '✓' : '★'} ${l}</button>`).join('')}</div></div>
  </div>
  <div class="sb">
    <h3>Kdy</h3>
    <div class="bar">${MS.map((x,i) => `<span class="${m && m.includes(i+1) ? 'y' : ''}">${x}</span>`).join('')}</div>
    <p class="hint">${esc(spMonthsText(m))}${m && !sp.months.length ? ' (podle míst)' : ''}</p>
    <h3>${actName(sp.group)}</h3>
    ${sp.act.length ? `<div class="bar act">${MS.map((x,i) => `<span class="${sp.act.includes(i+1) ? 'y' : ''}">${x}</span>`).join('')}</div>` : ''}
    ${sp.actNote ? `<p class="tx" style="margin-top:6px">${esc(sp.actNote)}</p>` : sp.act.length ? '' : '<p class="hint">Zatím nevyplněno.</p>'}
    <h3>Popis</h3>
    ${sp.note ? `<p class="tx">${esc(sp.note)}</p>` : '<p class="hint">Zatím nevyplněno.</p>'}
    ${isHttps(sp.link) ? `<p class="ln"><a href="${esc(sp.link)}" target="_blank" rel="noopener">${/wikipedia\.org/.test(sp.link) ? 'Celý článek na Wikipedii' : 'Více na webu'}</a></p>` : ''}
    ${sp.group !== 'rostliny' || sp.food ? `<h3>Potrava</h3>${sp.food ? `<p class="tx">${esc(sp.food)}</p>` : '<p class="hint">Zatím nevyplněno.</p>'}` : ''}
    <h3>Nebezpečnost pro člověka</h3>
    ${sp.danger ? `<p class="red"><b style="background:${DANGER[sp.danger][2]}">${DANGER[sp.danger][1]} ${DANGER[sp.danger][0]}</b>${sp.dangerHow.length ? ` <span>${sp.dangerHow.map(k => DHOW[k]).join(', ')}</span>` : ''}</p>` : `<p class="hint">Stupeň zatím nezadaný.</p>`}
    ${sp.dangerNote ? `<p class="tx">${esc(sp.dangerNote)}</p>` : ''}
    <h3>Zajímavosti</h3>
    ${notes.map(({it, n}) => noteHtml(it, n)).join('')}
    <div class="ra"><button class="sm" data-act="note">+ Zajímavost</button></div>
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
  if (d.stat) { saveItem({...sp, status:sp.status === d.stat ? '' : d.stat}); return; }
  if (d.place) { hide('spOv'); setView('map'); goTo(d.place); return; }
  if (d.act === 'close') hide('spOv');
  else if (d.act === 'place') { hide('spOv'); setView('map'); setPick(true, {type:'priroda', name:sp.name, latin:sp.latin, group:sp.group, habitat:sp.habitat, sp:sp.id}); }
  else if (d.act === 'occ') { hide('spOv'); setView('map'); openOccByName(sp.latin); }
  else if (d.act === 'note') openNote(sp.id);
  else if (d.act === 'edit') openSpForm(sp);
  else if (d.act === 'del') { if (!spDelArm) { spDelArm = true; b.textContent = 'Opravdu smazat kartu?'; return; } hide('spOv'); if (sp.own) dropOwn(sp.id); removeItem(sp.id); }
});

// ---- formulář druhu
const opt0 = '<option value="">Neurčeno</option>';
$('eG').innerHTML = opt0 + $('fG').innerHTML;
$('eMonths').innerHTML = $('fMonths').innerHTML;
$('eMonths').addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); });
let ePend = undefined, eInfo = 0;           // ePend: undefined = beze změny, Blob = nová vlastní fotka, null = odebrat vlastní
let spEdit = null, ePhotoSrc = '', eReq = 0, eTimer = null, eFrom = null;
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
  $('eDhow').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', !!sp && sp.dangerHow.includes(b.dataset.d)));
  $('eNotes').innerHTML = ''; (sp?.notes || []).forEach(addNoteRow);
  ePend = undefined; eInfo = sp?.info || 0; $('eFile').value = ''; showWinter();
  $('eLink').value = sp?.link || ''; $('ePhoto').value = sp?.photo || ''; ePhotoSrc = sp?.photoSrc || '';
  document.querySelectorAll('#eMonths button').forEach(b => b.setAttribute('aria-pressed', !!sp && sp.months.includes(+b.dataset.m)));
  $('eSug').innerHTML = ''; $('eMsg').textContent = ''; $('eMoreBox').open = !!sp; previewPhoto();
  show('spFormOv'); if (!sp) $('eName').focus();
}
for (const id of ['eIucn','eIucnCz']) $(id).innerHTML = '<option value="">Nezadáno</option>' + Object.entries(IUCN).map(([k,x]) => `<option value="${k}">${k} – ${x[0]}</option>`).join('');
$('eDanger').innerHTML = '<option value="">Nezadáno</option>' + Object.entries(DANGER).map(([k,x]) => `<option value="${k}">${x[0]}</option>`).join('');
$('eDhow').innerHTML = Object.entries(DHOW).map(([k,x]) => `<button type="button" data-d="${k}" aria-pressed="false">${x}</button>`).join('');
$('eDhow').addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); });
$('eAct').innerHTML = $('fMonths').innerHTML;
$('eAct').addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); });
const setAct = a => $('eAct').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', a.includes(+b.dataset.m)));
const getAct = () => [...$('eAct').querySelectorAll('button[aria-pressed=true]')].map(b => +b.dataset.m);
const showWinter = () => { $('eWinterBox').classList.toggle('hide', $('eG').value !== 'ptaci' && !$('eWinter').value); $('eActL').textContent = actName($('eG').value); };
$('eG').addEventListener('change', showWinter);
// zajímavosti přímo ve formuláři
function addNoteRow(n) {
  const d = document.createElement('div'); d.className = 'nrow'; d.dataset.nid = n?.id || '';
  d.innerHTML = '<textarea aria-label="Zajímavost" placeholder="Co jsem se dozvěděla…"></textarea><input aria-label="Kde jsem to četla" placeholder="Kde jsem to četla (nepovinné)"><button type="button" class="linkbtn">Odebrat zajímavost</button>';
  d.querySelector('textarea').value = n?.text || ''; d.querySelector('input').value = n?.src || '';
  $('eNotes').append(d); return d;
}
$('eNoteAdd').addEventListener('click', () => addNoteRow().querySelector('textarea').focus());
$('eNotes').addEventListener('click', e => { if (e.target.closest('button')) e.target.closest('.nrow').remove(); });
const readNotes = old => [...document.querySelectorAll('#eNotes .nrow')].map(d => {
  const o = old.find(n => n.id === d.dataset.nid), text = d.querySelector('textarea').value.trim(), src = d.querySelector('input').value.trim();
  return text ? {...(o || {id:uid('n'), tag:'priroda', link:'', at:Date.now()}), text, src} : null;
}).filter(Boolean);
// vlastní fotka: zmenší se a uloží do úložiště prohlížeče (IndexedDB)
let ePrevUrl = '';
function previewPhoto() {
  if (ePrevUrl) { URL.revokeObjectURL(ePrevUrl); ePrevUrl = ''; }
  const own = ePend instanceof Blob ? (ePrevUrl = URL.createObjectURL(ePend)) : ePend === undefined && spEdit?.own ? ownUrl.get(spEdit.id) || '' : '';
  const web = $('ePhoto').value.trim(), u = own || (isHttps(web) ? web : '');
  $('ePrev').innerHTML = u ? `<img src="${esc(u)}" alt="Náhled fotky">` : '<span>bez fotky</span>';
  $('ePrevT').textContent = own ? 'Vlastní fotka' : u ? 'Fotka z internetu' : 'Zatím bez fotky';
  $('eOwnDel').classList.toggle('hide', !own); $('eOwnDel').textContent = isHttps(web) ? 'Vrátit fotku z internetu' : 'Odebrat vlastní fotku';
  $('eWebDel').classList.toggle('hide', !!own || !u);
}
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
$('eOwnBtn').addEventListener('click', () => $('eFile').click());
$('eFile').addEventListener('change', async () => {
  const f = $('eFile').files[0]; if (!f) return;
  try { ePend = await shrink(f); $('eMsg').textContent = ''; } catch (e) { $('eMsg').textContent = 'Tuhle fotku se nepodařilo otevřít. Zkus ji uložit jako JPG.'; }
  $('eFile').value = ''; previewPhoto();
});
$('eOwnDel').addEventListener('click', () => { ePend = null; previewPhoto(); });
$('eWebDel').addEventListener('click', () => { $('ePhoto').value = ''; ePhotoSrc = ''; previewPhoto(); });
let dbP = null;
const idb = () => dbP || (dbP = new Promise((ok, no) => { const q = indexedDB.open('mapa-fotky', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('own'); q.onsuccess = () => ok(q.result); q.onerror = () => { dbP = null; no(q.error); }; }));
const idbDo = async (mode, fn) => { const db = await idb(); return new Promise((ok, no) => { const t = db.transaction('own', mode), q = fn(t.objectStore('own'));
  t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); }); };
// ukládá se jako ArrayBuffer (Safari má s Bloby v IndexedDB občas potíže)
async function putOwn(id, blob) {
  const buf = await blob.arrayBuffer();
  await idbDo('readwrite', o => o.put(buf, id));
  if (ownUrl.has(id)) URL.revokeObjectURL(ownUrl.get(id));
  ownUrl.set(id, URL.createObjectURL(blob));
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
}
async function dropOwn(id) {
  if (ownUrl.has(id)) { URL.revokeObjectURL(ownUrl.get(id)); ownUrl.delete(id); }
  try { await idbDo('readwrite', o => o.delete(id)); } catch (e) {}
}
async function loadOwn() {
  for (const sp of species()) if (sp.own && !ownUrl.has(sp.id)) {
    const b = await idbDo('readonly', o => o.get(sp.id)); if (b) ownUrl.set(sp.id, URL.createObjectURL(new Blob([b], {type:'image/jpeg'})));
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
const WIKI_Q = 'action=query&prop=extracts|pageimages|pageprops|info&explaintext=1&exsectionformat=wiki&ppprop=wikibase_item|disambiguation&piprop=thumbnail&pithumbsize=500&inprop=url&redirects=1&format=json&formatversion=2&origin=*';
async function wikiPage(lang, how, q) {
  const what = how === 'title' ? `titles=${encodeURIComponent(q)}` : `generator=search&gsrlimit=1&gsrsearch=${encodeURIComponent(q)}`;
  const r = await fetch(`https://${lang}.wikipedia.org/w/api.php?${WIKI_Q}&${what}`);
  if (!r.ok) throw new Error('wiki ' + r.status);
  const p = (await r.json())?.query?.pages?.[0];
  if (!p || p.missing || !p.extract || p.pageprops?.disambiguation !== undefined) return null;
  const body = p.extract, intro = body.split(/\n+==/)[0].trim();
  let text = intro;
  if (text.length > 700) { const cut = text.slice(0, 700), i = cut.lastIndexOf('. '); text = i > 200 ? cut.slice(0, i + 1) : cut + '…'; }
  const out = {lang, title:p.title, full:intro, body, item:p.pageprops?.wikibase_item || '', text, url:p.fullurl || '', photo:p.thumbnail?.source || ''};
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
    act:g => p && p.lang === 'cs' ? actInfo(p, g) : {note:'', act:[]}, food:p && p.lang === 'cs' ? foodText(p) : '', dang:p && p.lang === 'cs' ? dangerText(p) : ''};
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
      if (!$('eActNote').value.trim() && !getAct().length) { const x = r.act($('eG').value); $('eActNote').value = x.note; setAct(x.act); }
      if (!$('ePhoto').value && p.photo) { $('ePhoto').value = p.photo; ePhotoSrc = p.photoUrl || p.url; }
    }
    if (r.ok) eInfo = INFO;
    showWinter(); previewPhoto(); $('eMoreBox').open = true;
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
    $('eMsg').textContent = `Tento druh už v atlasu máš: ${same.name}.`; $('eMsg').scrollIntoView({block:'center'}); return;
  }
  let id = spEdit?.id || spId(latin, name);
  if (!spEdit && store[id] && !store[id].deleted) id = uid('sp_');
  const photo = $('ePhoto').value.trim();
  let own = spEdit?.own || '';
  if (ePend instanceof Blob) {
    try { await putOwn(id, ePend); own = Date.now().toString(36); }
    catch (err) { $('eMsg').textContent = 'Fotku se nepodařilo uložit, v zařízení asi není dost místa. Kartu můžeš uložit bez ní.'; $('eMsg').scrollIntoView({block:'center'}); ePend = undefined; previewPhoto(); return; }
  } else if (ePend === null) { dropOwn(id); own = ''; }
  const sp = cleanSpecies({...(spEdit || {}), id, name, latin, group:$('eG').value, habitat:getHabs('eH'),
    months:[...document.querySelectorAll('#eMonths button[aria-pressed=true]')].map(b => +b.dataset.m),
    note:$('eNote').value.trim(), tags:parseTags($('eTags').value), link:$('eLink').value.trim(), photo, photoSrc:photo ? ePhotoSrc : '', own,
    order:$('eOrder').value.trim(), family:$('eFamily').value.trim(), genus:$('eGenus').value.trim(), iucn:$('eIucn').value, iucnCz:$('eIucnCz').value,
    winter:$('eWinter').value.trim(), food:$('eFood').value.trim(), act:getAct(), actNote:$('eActNote').value.trim(), danger:$('eDanger').value, dangerNote:$('eDangerNote').value.trim(),
    dangerHow:[...$('eDhow').querySelectorAll('button[aria-pressed=true]')].map(b => b.dataset.d), info:eInfo, notes:readNotes(spEdit?.notes || []), deleted:false});
  hide('spFormOv');
  if (eFrom && store[eFrom]) { const p = store[eFrom]; p.sp = id; p.updated = Date.now(); dirty.add(p.id); }
  saveItem(sp); openSpecies(id);
});
$('ePhoto').addEventListener('input', () => { ePhotoSrc = ''; previewPhoto(); });

// ---- hromadné doplnění fotek
let filling = false;
async function fillPhotos() {
  if (filling) return; filling = true;
  const todo = species().filter(s => s.info < INFO).map(s => s.id); let ok = 0, fail = 0;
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
          if (!s.food && s.group !== 'rostliny') s.food = r.food;
          if (!s.dangerNote) s.dangerNote = r.dang;
          if (!s.actNote && !s.act.length) { const x = r.act(s.group); s.actNote = x.note; s.act = x.act; }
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
  if (a === 'clear') { st.aGroup = st.aHab = st.aStatus = st.aq = ''; $('aq').value = ''; st.aMonths = new Set(); renderAtlas(); }
  if (a === 'fill') fillPhotos();
});
$('cards').addEventListener('click', e => { const b = e.target.closest('[data-sp]'); if (b) openSpecies(b.dataset.sp); });

// ---- přepínání obrazovek (spodní lišta v mobilu, přepínač nahoře v počítači)
function setView(v) {
  if (picking) setPick(false);
  $('acts').classList.remove('open');
  if (v === 'atlas') { st.view = 'atlas'; markView(); render(); return; }
  setTab(v); if (v === 'map' && mobile()) sheet(false);
}
function markView() {
  document.body.dataset.view = st.view;
  document.querySelectorAll('[data-view-btn]').forEach(b => {
    const k = b.dataset.viewBtn, on = b.closest('#vsw') ? (k === 'atlas') === (st.view === 'atlas') : k === st.view;
    b.setAttribute('aria-pressed', on);
  });
}
document.querySelectorAll('[data-view-btn]').forEach(b => b.addEventListener('click', () => setView(b.dataset.viewBtn)));
function addHere() {
  if (picking) { setPick(false); return; }
  if (st.view === 'atlas') openSpForm();
  else if (st.view === 'map') setPick(true);
  else show('addOv');
}
$('navAdd').addEventListener('click', addHere);
$('addBtn').addEventListener('click', addHere);
$('addSp').addEventListener('click', () => { hide('addOv'); setView('atlas'); openSpForm(); });
$('addPt').addEventListener('click', () => { hide('addOv'); setView('map'); setPick(true); });
$('addClose').addEventListener('click', () => hide('addOv'));
$('menuBtn').addEventListener('click', () => $('menuBtn').setAttribute('aria-expanded', $('acts').classList.toggle('open')));
document.addEventListener('click', e => { if (!e.target.closest('#acts,#menuBtn') || e.target.closest('#acts button')) { $('acts').classList.remove('open'); $('menuBtn').setAttribute('aria-expanded', false); } });
$('status').addEventListener('click', () => { if (mobile()) sheet(!$('sheet').classList.contains('open')); });

// ---------- synchronizace (Supabase)
const CFG = window.MAPA_CONFIG || {};
const sb = (CFG.supabaseUrl && CFG.supabaseAnonKey && window.supabase) ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {auth:{persistSession:true, autoRefreshToken:true}}) : null;
let session = null, syncing = false, syncTimer = null;

(() => { const d = document.createElement('div'); d.id = 'sync'; d.innerHTML = '<b></b><span></span>'; $('sub').after(d); })();
function syncBadge(state, text) { const s = $('sync'); s.className = state; s.querySelector('span').textContent = text; }
function idleBadge() {
  if (!sb) syncBadge('', 'Ukládá se jen v tomto zařízení');
  else if (!session) syncBadge('wait', 'Nepřihlášeno – přihlas se v Účtu');
  else if (!navigator.onLine) syncBadge('wait', `Offline – ${dirty.size} změn čeká`);
  else { const t = lsGet(K_SYNC, 0); syncBadge(dirty.size ? 'wait' : 'ok', dirty.size ? `${dirty.size} změn čeká na odeslání` : `Synchronizováno ${t ? new Date(t).toLocaleTimeString('cs-CZ',{hour:'2-digit',minute:'2-digit'}) : ''}`); }
}
function scheduleSync() { idleBadge(); clearTimeout(syncTimer); syncTimer = setTimeout(sync, 1500); }

async function sync() {
  if (!sb || !session || syncing || !navigator.onLine) { idleBadge(); return; }
  syncing = true; syncBadge('wait', 'Synchronizuji…');
  try {
    const {data, error} = await sb.from('items').select('id,data,updated_at');
    if (error) throw error;
    const remote = new Map();
    for (const row of data || []) { const it = clean(row.data); if (it) remote.set(it.id, it); }
    for (const [id, r] of remote) {
      const l = store[id];
      if (!l || r.updated > l.updated) { store[id] = r; dirty.delete(id); }
      else if (r.updated === l.updated) dirty.delete(id);
    }
    const push = [...dirty].map(id => store[id]).filter(it => it && (!remote.has(it.id) || it.updated > remote.get(it.id).updated));
    if (push.length) {
      const me = session.user.id;
      for (let i = 0; i < push.length; i += 200) {
        const chunk = push.slice(i, i + 200).map(it => ({user_id:me, id:it.id, data:it, updated_at:new Date(it.updated || Date.now()).toISOString()}));
        const {error:e2} = await sb.from('items').upsert(chunk, {onConflict:'user_id,id'});
        if (e2) throw e2;
      }
    }
    dirty.clear(); linkSpecies(); persist(); lsSet(K_SYNC, Date.now());
    render(); idleBadge();
  } catch (e) {
    console.warn('Sync error', e);
    syncBadge('err', 'Synchronizace selhala – zkusím znovu');
    clearTimeout(syncTimer); syncTimer = setTimeout(sync, 30000);
  } finally { syncing = false; }
}
addEventListener('online', scheduleSync);
addEventListener('offline', idleBadge);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleSync(); });
setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 120000);

function renderAcct() {
  $('acctInfo').textContent = sb
    ? 'Přihlášením se body, zápisky a okruhy synchronizují mezi všemi tvými zařízeními (počítač, iPhone).'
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
  for (const sp of species()) if (sp.own && ownUrl.has(sp.id)) {
    try { photos.push({kind:'photo', id:sp.id, data:await toData(await fetch(ownUrl.get(sp.id)).then(r => r.blob()))}); } catch (e) { $('dataMsg').textContent = 'Některou vlastní fotku se do zálohy nepodařilo přidat.'; }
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
  for (const x of arr) if (x && x.kind === 'photo' && store[x.id] && /^data:image\//.test(x.data || '')) {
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
    const a = await fetch('samples.json', {cache:'no-cache'}).then(r => r.json());
    for (const x of a) {
      const it = clean(x); if (!it) continue;
      const cur = store[it.id];
      if (!cur || (cur.updated <= 1 && !cur.deleted)) { it.updated = 1; store[it.id] = it; if (!cur) dirty.add(it.id); }
    }
  } catch (e) {}
  persist();
  for (const id in store) { const it = clean(store[id]); if (it) store[id] = it; else delete store[id]; }
  linkSpecies(); persist();
  render(); idleBadge();
  loadOwn().then(() => { if (ownUrl.size) renderAtlas(); }).catch(() => {});
  if (sb) { const {data} = await sb.auth.getSession(); session = data.session; renderAcct(); idleBadge(); if (session) sync(); }
}
start();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
})();
