/* CielDrone — préparation de vol drone (données ouvertes IGN / DGAC / PatriNat, météo Open-Meteo) */
(() => {
'use strict';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('cd.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('cd.' + k, JSON.stringify(v)); } catch {} }
};
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 2600); }

/* ---------- Sources ---------- */
const GP = 'https://data.geopf.fr';
const ATTR = '© <a href="https://www.ign.fr">IGN</a> · DGAC · PatriNat/MNHN';
const BASES = {
  plan:  { name: 'Plan IGN',  layer: 'GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', fmt: 'image/png', max: 19 },
  sat:   { name: 'Satellite', layer: 'ORTHOIMAGERY.ORTHOPHOTOS', fmt: 'image/jpeg', max: 19 },
  osm:   { name: 'OSM', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', max: 19, attr: '© OpenStreetMap' }
};
const LAYERS = [
  { g: 'Données aéronautiques', id: 'drone', name: 'Restrictions drones (DGAC)', sub: 'Hauteurs max. catégorie ouverte', ep: 'wms-r', layer: 'TRANSPORTS.DRONES.RESTRICTIONS', color: '#f08a7e', on: true, op: .65, legend: true },
  { g: 'Données aéronautiques', id: 'zipva', name: 'Zones interdites à la prise de vue', sub: 'Photo / vidéo aérienne interdite', ep: 'wms-r', layer: 'ORTHOIMAGERY.ORTHOPHOS.RESTRICTEDAREAS', color: '#7a3db8', on: true, op: .8 },
  { g: 'Données aéronautiques', id: 'psa', name: 'Servitudes aéronautiques (PSA)', sub: 'Plans de servitudes des aérodromes', ep: 'wms-v/ows', layer: 'dgac_psa_plan_wmsv', color: '#2f6fb3', on: false, op: .7 },
  { g: 'Zones naturelles', id: 'pn',  name: 'Parcs nationaux', ep: 'wms-v/ows', layer: 'Patrinat_PN_France', color: '#2e9e4f', on: true, op: .6 },
  { g: 'Zones naturelles', id: 'rnn', name: 'Réserves naturelles nationales', ep: 'wms-v/ows', layer: 'Patrinat_RNN_France', color: '#58a83a', on: true, op: .7 },
  { g: 'Zones naturelles', id: 'rnr', name: 'Réserves naturelles régionales', ep: 'wms-v/ows', layer: 'Patrinat_RNR_France', color: '#8bbf3f', on: true, op: .7 },
  { g: 'Zones naturelles', id: 'apb', name: 'Arrêtés de protection de biotope', ep: 'wms-v/ows', layer: 'Patrinat_APB_France', color: '#c0a020', on: true, op: .7 },
  { g: 'Zones naturelles', id: 'zps', name: 'Natura 2000 – Oiseaux (ZPS)', ep: 'wms-v/ows', layer: 'Patrinat_ZPS_France', color: '#3c8dbc', on: false, op: .5 },
  { g: 'Zones naturelles', id: 'sic', name: 'Natura 2000 – Habitats (SIC/ZSC)', ep: 'wms-v/ows', layer: 'Patrinat_SIC_France', color: '#1aa3a3', on: false, op: .5 },
  { g: 'Zones naturelles', id: 'pnr', name: 'Parcs naturels régionaux', ep: 'wms-v/ows', layer: 'Patrinat_PNR_France', color: '#9b8f4a', on: false, op: .4 }
];
// Requêtes WFS pour l'analyse (point ou zone)
const NATURE = [
  { t: 'patrinat_pn:parc_national', n: 'Parc national' },
  { t: 'patrinat_rnn:rnn', n: 'Réserve naturelle nationale' },
  { t: 'patrinat_rnr:rnr', n: 'Réserve naturelle régionale' },
  { t: 'patrinat_apb:apb', n: 'Arrêté de protection de biotope' },
  { t: 'patrinat_zps:zps', n: 'Natura 2000 – ZPS (oiseaux)' },
  { t: 'patrinat_sic:sic', n: 'Natura 2000 – SIC/ZSC (habitats)' },
  { t: 'patrinat_pnr:pnr', n: 'Parc naturel régional' }
];

async function wfs(type, props, wkt) {
  const p = new URLSearchParams({ SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', TYPENAMES: type,
    OUTPUTFORMAT: 'application/json', PROPERTYNAME: props, COUNT: '80', CQL_FILTER: `INTERSECTS(geom,SRID=4326;${wkt})` });
  const r = await fetch(`${GP}/wfs/ows?${p}`);
  if (!r.ok) throw new Error('WFS ' + r.status);
  const j = await r.json();
  return (j.features || []).map(f => f.properties || {});
}

/* ---------- Carte ---------- */
const map = L.map('map', { zoomControl: false, attributionControl: true, tap: true }).setView(store.get('view', [46.6, 2.4]), store.get('zoom', 6));
map.on('moveend', () => { const c = map.getCenter(); store.set('view', [c.lat, c.lng]); store.set('zoom', map.getZoom()); });
let base, baseId = store.get('base', 'plan');
function setBase(id) {
  const b = BASES[id]; if (!b) return;
  if (base) map.removeLayer(base);
  base = b.url ? L.tileLayer(b.url, { maxZoom: b.max, attribution: b.attr })
    : L.tileLayer(`${GP}/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${b.layer}&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=${b.fmt}`, { maxZoom: b.max, maxNativeZoom: 19, attribution: ATTR });
  base.addTo(map).bringToBack(); baseId = id; store.set('base', id);
  document.querySelectorAll('.bases button').forEach(x => x.classList.toggle('on', x.dataset.b === id));
}
const lyrState = store.get('layers', {});
const wms = {};
for (const l of LAYERS) {
  const st = lyrState[l.id] || { on: l.on, op: l.op };
  l.on = st.on; l.op = st.op;
  wms[l.id] = L.tileLayer.wms(`${GP}/${l.ep}`, { layers: l.layer, format: 'image/png', transparent: true, version: '1.3.0', opacity: l.op, maxZoom: 19, attribution: ATTR });
  if (l.on) wms[l.id].addTo(map);
}
const saveLayers = () => store.set('layers', Object.fromEntries(LAYERS.map(l => [l.id, { on: l.on, op: l.op }])));
setBase(baseId);
L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);

function renderLayers() {
  const groups = [...new Set(LAYERS.map(l => l.g))];
  $('#layers-b').innerHTML = `<div class="grp"><h3>Fond de carte</h3><div class="bases">${Object.entries(BASES).map(([k, b]) => `<button data-b="${k}" class="${k === baseId ? 'on' : ''}">${b.name}</button>`).join('')}</div></div>` +
    groups.map(g => `<div class="grp"><h3>${g}</h3>${LAYERS.filter(l => l.g === g).map(l => `
      <div class="lyr"><span class="sw" style="background:${l.color}"></span><label for="l-${l.id}">${l.name}${l.sub ? `<small>${l.sub}</small>` : ''}</label><input type="checkbox" class="tg" id="l-${l.id}" data-l="${l.id}" ${l.on ? 'checked' : ''}></div>
      <input type="range" class="op" min="0.1" max="1" step="0.05" value="${l.op}" data-op="${l.id}" aria-label="Opacité ${l.name}">
      ${l.legend ? `<img class="legend" alt="Légende des restrictions drones" src="${GP}/annexes/ressources/legendes/TRANSPORTS.DRONES.RESTRICTIONS-legend.png">` : ''}`).join('')}</div>`).join('') +
    `<p class="small">Sources : IGN Géoplateforme, DGAC (carte des restrictions UAS), PatriNat (OFB/MNHN). Les données officielles font foi : vérifiez aussi les NOTAM et zones temporaires.</p>`;
}
$('#layers-b').addEventListener('click', e => { const b = e.target.closest('[data-b]'); if (b) setBase(b.dataset.b); });
$('#layers-b').addEventListener('change', e => {
  const id = e.target.dataset.l; if (!id) return; const l = LAYERS.find(x => x.id === id);
  l.on = e.target.checked; l.on ? wms[id].addTo(map) : map.removeLayer(wms[id]); saveLayers();
});
$('#layers-b').addEventListener('input', e => {
  const id = e.target.dataset.op; if (!id) return; const l = LAYERS.find(x => x.id === id);
  l.op = +e.target.value; wms[id].setOpacity(l.op); saveLayers();
});

/* ---------- Panneaux ---------- */
function open(id) { for (const s of ['layers', 'info']) $('#' + s).hidden = s !== id; $('#b-layers').classList.toggle('on', id === 'layers'); }
function closeAll() { open(null); }
document.addEventListener('click', e => { const c = e.target.closest('[data-close]'); if (c) { $('#' + c.dataset.close).hidden = true; $('#b-layers').classList.remove('on'); } });
$('#b-layers').onclick = () => { if (!$('#layers').hidden) return closeAll(); renderLayers(); open('layers'); };
setTimeout(() => $('#hint').classList.add('off'), 6000);

/* ---------- Recherche ---------- */
let qT;
$('#q').addEventListener('input', () => { clearTimeout(qT); qT = setTimeout(search, 300); });
$('#search').addEventListener('submit', e => { e.preventDefault(); search(true); });
async function search(go) {
  const q = $('#q').value.trim(); const ul = $('#results');
  if (q.length < 3) { ul.hidden = true; return; }
  try {
    const r = await fetch(`${GP}/geocodage/search?${new URLSearchParams({ q, limit: 6 })}`);
    const j = await r.json(); const f = j.features || [];
    if (go && f[0]) return pick(f[0]);
    ul.innerHTML = f.length ? f.map((x, i) => `<li><button data-i="${i}">${esc(x.properties.label)}<small>${esc(x.properties.context || '')}</small></button></li>`).join('') : '<li class="small" style="padding:10px">Aucun résultat</li>';
    ul.hidden = false; ul.onclick = e => { const b = e.target.closest('[data-i]'); if (b) pick(f[+b.dataset.i]); };
  } catch { toast('Recherche indisponible (réseau ?)'); }
}
function pick(f) {
  const [lng, lat] = f.geometry.coordinates; $('#results').hidden = true; $('#q').blur();
  map.setView([lat, lng], f.properties.type === 'municipality' ? 13 : 16); analysePoint(L.latLng(lat, lng));
}

/* ---------- Localisation ---------- */
let me;
$('#b-locate').onclick = () => {
  if (!navigator.geolocation) return toast('Géolocalisation non disponible');
  toast('Localisation…');
  navigator.geolocation.getCurrentPosition(p => {
    const ll = L.latLng(p.coords.latitude, p.coords.longitude);
    if (me) me.setLatLng(ll); else me = L.marker(ll, { icon: L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [18, 18] }), interactive: false }).addTo(map);
    map.setView(ll, Math.max(map.getZoom(), 15)); analysePoint(ll);
  }, err => toast(err.code === 1 ? 'Autorisez la localisation dans les réglages' : 'Position introuvable'), { enableHighAccuracy: true, timeout: 15000 });
};

/* ---------- Interprétation des restrictions ---------- */
function heightOf(limite) {
  const s = String(limite || '').toLowerCase();
  if (s.includes('interdit') && !s.includes('dessus')) return 0;
  const m = s.match(/(\d+)\s*m/); return m ? +m[1] : 120;
}
function verdictOf(h) {
  if (h === 0) return { cls: 'v-red', big: 'Vol interdit', txt: 'Sauf conditions particulières de l’arrêté « espace » (autorisation, scénario spécifique, accord du gestionnaire).' };
  if (h < 120) return { cls: h <= 30 ? 'v-orange' : 'v-yellow', big: `${h} m max`, txt: 'Hauteur maximale au-dessus du sol en catégorie ouverte.' };
  return { cls: 'v-green', big: '120 m max', txt: 'Pas de restriction spécifique sur la carte DGAC : règles générales de la catégorie ouverte.' };
}

/* ---------- Analyse (point ou zone) ---------- */
let pin, poly, last;
map.on('click', e => { if (drawing) return addVertex(e.latlng); $('#results').hidden = true; analysePoint(e.latlng); });

function analysePoint(ll) {
  if (poly) { map.removeLayer(poly); poly = null; }
  if (pin) pin.setLatLng(ll); else pin = L.marker(ll, { icon: L.divIcon({ className: '', html: '<div class="pin"></div>', iconSize: [22, 22], iconAnchor: [11, 24] }) }).addTo(map);
  const wkt = `POINT(${ll.lng.toFixed(6)} ${ll.lat.toFixed(6)})`;
  runAnalysis({ kind: 'point', title: 'Analyse du point', center: ll, wkt, coords: [ll.lng, ll.lat] });
}

async function runAnalysis(a) {
  last = a; $('#hint').classList.add('off');
  $('#info-t').textContent = a.title;
  const head = a.kind === 'point'
    ? `<p class="coords">${a.center.lat.toFixed(5)}, ${a.center.lng.toFixed(5)}</p>`
    : `<p class="coords">${a.ring.length - 1} sommets · ${fmtArea(a.area)}</p>`;
  $('#info-b').innerHTML = head + `<div class="verdict v-load" id="vd"><div class="big">…</div><p>Interrogation de la carte DGAC</p></div>
    <div id="r-drone"></div><div id="r-wx" class="card"><h4>Météo au point</h4><p class="small">Chargement…</p></div>
    <div id="r-nat" class="card"><h4>Zones naturelles</h4><p class="small">Chargement…</p></div>
    <div id="r-reg" class="card"><h4>Autres contraintes</h4><p class="small">Chargement…</p></div>
    <div class="actions"><button class="btn" id="a-save">Enregistrer la mission</button></div>
    <p class="small">Information indicative issue des données publiques. Elle ne remplace pas la consultation officielle (Géoportail, NOTAM/SUP AIP, arrêtés préfectoraux).</p>`;
  open('info');
  $('#a-save').onclick = () => saveMission(a);

  const q = (t, p) => wfs(t, p, a.wkt).catch(() => null);
  // Restrictions drones
  q('TRANSPORTS.DRONES.RESTRICTIONS:carte_restriction_drones_lf', 'limite,remarque').then(fs => {
    const vd = $('#vd'); if (!vd || last !== a) return;
    if (!fs) { vd.className = 'verdict v-load'; vd.innerHTML = '<div class="big">—</div><p>Carte DGAC injoignable. Réessayez.</p>'; return; }
    const h = fs.length ? Math.min(...fs.map(f => heightOf(f.limite))) : 120;
    const v = verdictOf(h); a.height = h;
    vd.className = 'verdict ' + v.cls; vd.innerHTML = `<div class="big">${v.big}</div><p>${v.txt}</p>`;
    const rem = [...new Set(fs.map(f => f.remarque).filter(Boolean))];
    const lim = [...new Set(fs.map(f => f.limite).filter(Boolean))];
    if (rem.length || (a.kind === 'zone' && lim.length > 1))
      $('#r-drone').innerHTML = `<div class="card"><h4>Détail DGAC</h4><ul>${a.kind === 'zone' ? lim.map(x => `<li><b>${esc(x)}</b></li>`).join('') : ''}${rem.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
  });
  // Zones naturelles
  Promise.all(NATURE.map(n => q(n.t, 'nom_site,url_fiche').then(fs => (fs || []).map(f => ({ ...f, n: n.n }))))).then(rs => {
    const el = $('#r-nat'); if (!el || last !== a) return;
    const all = rs.flat(); a.nature = all.map(f => `${f.n} : ${f.nom_site}`);
    el.innerHTML = `<h4>Zones naturelles <span class="tag ${all.length ? 'warn' : 'ok'}">${all.length ? all.length + ' zone' + (all.length > 1 ? 's' : '') : 'aucune'}</span></h4>` +
      (all.length ? `<ul>${all.map(f => `<li><b>${esc(f.n)}</b> — ${f.url_fiche ? `<a href="${esc(f.url_fiche)}" target="_blank" rel="noopener">${esc(f.nom_site)}</a>` : esc(f.nom_site)}</li>`).join('')}</ul><p class="small">Réglementation propre à chaque espace (survol souvent interdit en cœur de parc national et en réserve). Consultez le gestionnaire.</p>` : '<p class="small">Aucun espace protégé recensé ici.</p>');
  });
  // Prise de vue + servitudes
  Promise.all([q('ORTHOIMAGERY.ORTHOPHOS.RESTRICTEDAREAS:arrete', 'site,comm'), q('dgac_psa_arrete_wfs:dgac_psa_arrete', 'nom,oaci')]).then(([z, p]) => {
    const el = $('#r-reg'); if (!el || last !== a) return;
    const items = [];
    (z || []).forEach(f => items.push(`<li><span class="tag bad">Prise de vue interdite</span> ${esc(f.site || f.comm || 'Zone interdite à la prise de vue aérienne')}</li>`));
    (p || []).forEach(f => items.push(`<li><span class="tag">Servitude aéro.</span> ${esc(f.nom || '')} ${f.oaci ? '(' + esc(f.oaci) + ')' : ''}</li>`));
    a.other = [...(z || []).map(f => 'ZIPVA ' + (f.site || '')), ...(p || []).map(f => 'PSA ' + (f.nom || ''))];
    el.innerHTML = `<h4>Autres contraintes <span class="tag ${items.length ? 'warn' : 'ok'}">${items.length || 'aucune'}</span></h4>` + (items.length ? `<ul>${items.join('')}</ul>` : '<p class="small">Pas de zone interdite à la prise de vue ni de servitude aéronautique ici.</p>');
  });
  weather(a);
}

/* ---------- Météo (Open-Meteo) + indice Kp (NOAA) ---------- */
const WMO = { 0: 'Ciel clair', 1: 'Peu nuageux', 2: 'Partiellement nuageux', 3: 'Couvert', 45: 'Brouillard', 48: 'Brouillard givrant', 51: 'Bruine', 53: 'Bruine', 55: 'Bruine forte', 61: 'Pluie faible', 63: 'Pluie', 65: 'Pluie forte', 71: 'Neige', 73: 'Neige', 75: 'Neige forte', 80: 'Averses', 81: 'Averses', 82: 'Averses fortes', 95: 'Orage', 96: 'Orage grêle', 99: 'Orage grêle' };
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
async function weather(a) {
  const c = a.center;
  const p = new URLSearchParams({ latitude: c.lat.toFixed(4), longitude: c.lng.toFixed(4), timezone: 'auto', wind_speed_unit: 'kmh', forecast_days: '2',
    current: 'temperature_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation,cloud_cover,visibility,weather_code',
    hourly: 'wind_speed_120m,wind_gusts_10m,precipitation_probability', daily: 'sunrise,sunset' });
  const el = () => last === a ? $('#r-wx') : null;
  try {
    const [r, kp] = await Promise.all([fetch('https://api.open-meteo.com/v1/forecast?' + p).then(x => x.json()), kpIndex()]);
    if (!el() || !r.current) throw 0;
    const w = r.current, hr = r.hourly, now = hr.time.findIndex(t => t >= w.time.slice(0, 13));
    const i = Math.max(0, now);
    const w120 = hr.wind_speed_120m?.[i], pp = hr.precipitation_probability?.[i];
    const g = w.wind_gusts_10m, warn = g >= 40 || w120 >= 45 ? 'bad' : g >= 28 ? 'warn' : 'ok';
    const t = s => s ? s.slice(11, 16) : '—';
    const next = [3, 6, 9].map(k => hr.time[i + k] ? `<div><b>${Math.round(hr.wind_gusts_10m[i + k])} km/h</b><span>rafales à ${t(hr.time[i + k])}</span></div>` : '').join('');
    el().innerHTML = `<h4>Météo au point <span class="tag ${warn}">${warn === 'ok' ? 'Vent faible' : warn === 'warn' ? 'Vent soutenu' : 'Vent fort'}</span></h4>
      <div class="wx">
        <div><b>${Math.round(w.wind_speed_10m)} km/h</b><span>vent ${DIRS[Math.round(w.wind_direction_10m / 45) % 8]} (10 m)</span></div>
        <div><b>${Math.round(g)} km/h</b><span>rafales</span></div>
        <div><b>${w120 != null ? Math.round(w120) + ' km/h' : '—'}</b><span>vent à 120 m</span></div>
        <div><b>${Math.round(w.temperature_2m)} °C</b><span>${esc(WMO[w.weather_code] || '')}</span></div>
        <div><b>${pp != null ? pp + ' %' : w.precipitation + ' mm'}</b><span>risque pluie</span></div>
        <div><b>${w.visibility != null ? (w.visibility >= 10000 ? '>10 km' : (w.visibility / 1000).toFixed(1) + ' km') : '—'}</b><span>visibilité</span></div>
        <div><b>${t(r.daily.sunrise[0])}</b><span>lever du soleil</span></div>
        <div><b>${t(r.daily.sunset[0])}</b><span>coucher du soleil</span></div>
        <div><b>${kp != null ? 'Kp ' + kp : '—'}</b><span>activité géomagn.${kp >= 5 ? ' ⚠' : ''}</span></div>
        ${next}
      </div><p class="small">Prévision Open-Meteo, couverture nuageuse ${w.cloud_cover} %. Kp ≥ 5 : GPS moins fiable.</p>`;
    a.wx = { vent: Math.round(w.wind_speed_10m), rafales: Math.round(g) };
  } catch { if (el()) el().innerHTML = '<h4>Météo au point</h4><p class="small">Météo indisponible pour le moment.</p>'; }
}
let kpCache;
async function kpIndex() {
  if (kpCache && Date.now() - kpCache.t < 9e5) return kpCache.v;
  try {
    const j = await fetch('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json').then(r => r.json());
    const row = j[j.length - 1]; const v = Array.isArray(row) ? +row[1] : +(row.Kp ?? row.kp_index);
    kpCache = { t: Date.now(), v: isFinite(v) ? Math.round(v * 10) / 10 : null }; return kpCache.v;
  } catch { return null; }
}

/* ---------- Tracé de zone ---------- */
let drawing = false, pts = [], drawLayer;
$('#b-draw').onclick = () => drawing ? stopDraw() : startDraw();
function startDraw() {
  drawing = true; pts = []; closeAll(); map.doubleClickZoom.disable(); $('#drawbar').hidden = false; $('#b-draw').classList.add('on'); $('#hint').classList.add('off');
  if (pin) { map.removeLayer(pin); pin = null; } if (poly) { map.removeLayer(poly); poly = null; }
  redraw();
}
function stopDraw() { drawing = false; map.doubleClickZoom.enable(); $('#drawbar').hidden = true; $('#b-draw').classList.remove('on'); if (drawLayer) map.removeLayer(drawLayer); drawLayer = null; }
function addVertex(ll) { pts.push(ll); redraw(); }
function redraw() {
  if (drawLayer) map.removeLayer(drawLayer);
  drawLayer = L.layerGroup([pts.length > 2 ? L.polygon(pts, { color: '#d92d20', weight: 3, dashArray: '6 6', fillOpacity: .12 }) : L.polyline(pts, { color: '#d92d20', weight: 3, dashArray: '6 6' }),
    ...pts.map(p => L.circleMarker(p, { radius: 6, color: '#fff', weight: 2, fillColor: '#d92d20', fillOpacity: 1 }))]).addTo(map);
  $('#draw-hint').textContent = pts.length < 3 ? `Touchez la carte pour poser les sommets (${pts.length}/3 minimum)` : `${pts.length} sommets · ${fmtArea(area(pts))}`;
  $('#d-done').disabled = pts.length < 3;
}
$('#d-undo').onclick = () => { pts.pop(); redraw(); };
$('#d-cancel').onclick = stopDraw;
$('#d-done').onclick = () => { if (pts.length < 3) return; const p = pts.slice(); stopDraw(); analyseZone(p); };
function analyseZone(p) {
  if (pin) { map.removeLayer(pin); pin = null; }
  if (poly) map.removeLayer(poly);
  poly = L.polygon(p, { color: '#d92d20', weight: 3, fillOpacity: .1 }).addTo(map);
  map.fitBounds(poly.getBounds(), { paddingBottomRight: [0, 260], padding: [30, 30] });
  const ring = [...p, p[0]].map(x => [x.lng, x.lat]);
  const wkt = `POLYGON((${ring.map(c => c[0].toFixed(6) + ' ' + c[1].toFixed(6)).join(',')}))`;
  runAnalysis({ kind: 'zone', title: 'Analyse de la zone', center: poly.getBounds().getCenter(), wkt, ring, area: area(p) });
}
function area(p) { // m², projection locale
  const R = 6371008.8, lat0 = p.reduce((s, x) => s + x.lat, 0) / p.length * Math.PI / 180;
  const xy = p.map(x => [x.lng * Math.PI / 180 * R * Math.cos(lat0), x.lat * Math.PI / 180 * R]);
  let s = 0; for (let i = 0; i < xy.length; i++) { const [a, b] = xy[i], [c, d] = xy[(i + 1) % xy.length]; s += a * d - c * b; }
  return Math.abs(s / 2);
}
function fmtArea(m2) { return m2 >= 1e6 ? (m2 / 1e6).toFixed(2) + ' km²' : m2 >= 1e4 ? (m2 / 1e4).toFixed(2) + ' ha' : Math.round(m2) + ' m²'; }

/* ---------- Missions ---------- */
let missions = store.get('missions', []);
function saveMission(a) {
  const name = (a.kind === 'zone' ? 'Zone' : 'Point') + ' du ' + new Date().toLocaleDateString('fr-FR');
  missions.unshift({ id: Date.now(), name, date: new Date().toISOString(), kind: a.kind, center: [a.center.lat, a.center.lng], ring: a.ring || null,
    height: a.height ?? null, nature: a.nature || [], other: a.other || [], wx: a.wx || null });
  store.set('missions', missions); renderMissions(); toast('Mission enregistrée dans l’onglet Missions');
}
function colorOf(h) { return h === 0 ? 'var(--red)' : h == null ? 'var(--mute)' : h < 120 ? 'var(--orange)' : 'var(--green)'; }
function renderMissions() {
  const el = $('#missions');
  if (!missions.length) { el.innerHTML = '<div class="empty">Aucune mission. Analysez un point ou tracez une zone sur la carte, puis « Enregistrer la mission ».</div>'; return; }
  el.innerHTML = missions.map(m => `<div class="mis" data-id="${m.id}"><span class="dot" style="background:${colorOf(m.height)}"></span>
    <div><b contenteditable="true" spellcheck="false" data-rename="${m.id}">${esc(m.name)}</b><small>${new Date(m.date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · ${m.height == null ? '?' : m.height === 0 ? 'Vol interdit' : m.height + ' m max'}${m.nature.length ? ' · ' + m.nature.length + ' zone(s) naturelle(s)' : ''}</small></div>
    <button data-go="${m.id}">Voir</button><button data-del="${m.id}" aria-label="Supprimer">×</button></div>`).join('');
}
$('#missions').addEventListener('click', e => {
  const go = e.target.dataset.go, del = e.target.dataset.del;
  if (del) { if (e.target.dataset.sure) { missions = missions.filter(m => m.id != del); store.set('missions', missions); renderMissions(); } else { e.target.dataset.sure = 1; e.target.textContent = 'Supprimer ?'; } }
  if (go) {
    const m = missions.find(x => x.id == go); showView('v-map');
    setTimeout(() => { map.invalidateSize(); m.ring ? analyseZone(m.ring.slice(0, -1).map(c => L.latLng(c[1], c[0]))) : (map.setView(m.center, 15), analysePoint(L.latLng(...m.center))); }, 60);
  }
});
$('#missions').addEventListener('focusout', e => {
  const id = e.target.dataset.rename; if (!id) return; const m = missions.find(x => x.id == id);
  m.name = e.target.textContent.trim() || m.name; store.set('missions', missions);
});
$('#m-export').onclick = async () => {
  const gj = { type: 'FeatureCollection', features: missions.map(m => ({ type: 'Feature', properties: { nom: m.name, date: m.date, hauteur_max_m: m.height, zones_naturelles: m.nature, autres: m.other },
    geometry: m.ring ? { type: 'Polygon', coordinates: [m.ring] } : { type: 'Point', coordinates: [m.center[1], m.center[0]] } })) };
  try { await navigator.clipboard.writeText(JSON.stringify(gj, null, 1)); toast('Copié dans le presse-papiers'); } catch { toast('Copie impossible sur ce navigateur'); }
};

/* ---------- Prévol ---------- */
const CHECK = [
  ['Documents', ['Drone enregistré sur AlphaTango (si > 800 g)', 'Numéro d’exploitant UAS apposé sur le drone', 'Attestation / certificat de formation télépilote sur soi', 'Assurance responsabilité civile valide', 'Signalement électronique actif (si > 800 g)']],
  ['Zone de vol', ['Hauteur max vérifiée sur la carte (onglet Carte)', 'Pas de zone interdite à la prise de vue (si photo/vidéo)', 'Zones naturelles et arrêtés préfectoraux vérifiés', 'NOTAM / zones temporaires consultés', 'Notification préalable faite si requise', 'Accord du propriétaire du terrain']],
  ['Météo', ['Vent et rafales compatibles avec le drone', 'Pas de pluie ni brouillard', 'Visibilité suffisante pour le vol à vue', 'Indice Kp acceptable']],
  ['Matériel', ['Batteries drone et radiocommande chargées', 'Hélices en bon état et bien fixées', 'Carte mémoire insérée et vide', 'Firmware et application à jour', 'Compas / IMU calibrés si demandé', 'Hauteur de retour automatique (RTH) réglée']],
  ['Sur le terrain', ['Zone de décollage dégagée et sécurisée', 'Tiers à distance, pas de rassemblement survolé', 'Signal GPS suffisant (nombre de satellites)', 'Point de retour enregistré']]
];
let ck = store.get('check', {});
function renderCheck() {
  const total = CHECK.reduce((s, [, l]) => s + l.length, 0), done = Object.values(ck).filter(Boolean).length;
  $('#checklist').innerHTML = `<div class="prog"><i style="width:${done / total * 100}%"></i></div><p class="small">${done} / ${total} points vérifiés</p>` +
    CHECK.map(([g, l], gi) => `<div class="ck"><h3>${g}</h3>${l.map((t, i) => { const k = gi + '.' + i; return `<label><input type="checkbox" data-k="${k}" ${ck[k] ? 'checked' : ''}><span>${t}</span></label>`; }).join('')}</div>`).join('');
}
$('#checklist').addEventListener('change', e => { const k = e.target.dataset.k; if (!k) return; ck[k] = e.target.checked; store.set('check', ck); renderCheck(); });
$('#pre-reset').onclick = () => { ck = {}; store.set('check', ck); renderCheck(); toast('Check-list remise à zéro'); };
$('#pre-notes').value = store.get('notes', '');
$('#pre-notes').addEventListener('input', e => store.set('notes', e.target.value));

/* ---------- Onglets ---------- */
function showView(id) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === id));
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === id));
  if (id === 'v-map') setTimeout(() => map.invalidateSize(), 30);
}
document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) showView(b.dataset.v); });

renderCheck(); renderMissions(); renderLayers();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
