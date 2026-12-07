/* CielDrone — préparation de vol drone (données ouvertes IGN / DGAC / PatriNat, météo Open-Meteo) */
(() => {
'use strict';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const APPV = 36;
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
  { g: 'Données aéronautiques', id: 'mil', name: 'Zones militaires', sub: 'Très basse altitude (RTBA), vols tactiques, zones D et R, champs de tir', wmts: 'ENR.AERO.MILITAIRE', color: '#a0328c', on: true, op: .45, legendUrl: `${GP}/annexes/ressources/legendes/ENR/ENR.AERO.MILITAIRE-legend.png` },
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

// Remet une géométrie en longitude/latitude : inverse l'ordre si le serveur a répondu en latitude/longitude, écarte les coordonnées hors degrés
function lonLat(g) {
  let c = g.coordinates; while (Array.isArray(c?.[0])) c = c[0];
  if (!c || Math.abs(c[0]) > 180 || Math.abs(c[1]) > 90) return null;
  if (!(c[0] > 38 && c[0] < 53 && c[1] > -6 && c[1] < 10)) return g; // déjà dans l'ordre lon/lat (France métropolitaine)
  const sw = a => typeof a[0] === 'number' ? [a[1], a[0], ...a.slice(2)] : a.map(sw);
  return { ...g, coordinates: sw(g.coordinates) };
}
async function wfs(type, props, wkt, gcol = 'geom', full = false, extra = '') {
  const p = new URLSearchParams({ SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', TYPENAMES: type,
    OUTPUTFORMAT: 'application/json', PROPERTYNAME: props, COUNT: '80', CQL_FILTER: `INTERSECTS(${gcol},SRID=4326;${wkt})${extra}` });
  if (full) p.set('SRSNAME', 'EPSG:4326'); // géométries en degrés (certaines couches sont stockées en Lambert 93)
  const r = await fetch(`${GP}/wfs/ows?${p}`);
  if (!r.ok) throw new Error('WFS ' + r.status);
  const j = await r.json();
  return (j.features || []).map(f => full ? (f.geometry && (f.geometry = lonLat(f.geometry)), f) : (f.properties || {}));
}
const toRad = d => d * Math.PI / 180;
function dist(a, b) { // km entre {lat,lng}
  const dl = toRad(b.lat - a.lat), dg = toRad(b.lng - a.lng);
  const h = Math.sin(dl / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dg / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
function bearing(from, to) {
  const y = Math.sin(toRad(to.lng - from.lng)) * Math.cos(toRad(to.lat));
  const x = Math.cos(toRad(from.lat)) * Math.sin(toRad(to.lat)) - Math.sin(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.cos(toRad(to.lng - from.lng));
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
const fmtKm = d => d < 1 ? Math.round(d * 1000) + ' m' : d.toFixed(1).replace('.', ',') + ' km';
// Aérodromes proches (BD TOPO IGN, source SIA)
async function aerodromes(a) {
  const c = a.center, d = 0.3;
  const bb = `POLYGON((${c.lng - d} ${c.lat - d},${c.lng + d} ${c.lat - d},${c.lng + d} ${c.lat + d},${c.lng - d} ${c.lat + d},${c.lng - d} ${c.lat - d}))`;
  const fs = await wfs('BDTOPO_V3:aerodrome', 'toponyme,nature,categorie,code_icao,altitude,usage,etat_de_l_objet,geometrie', bb, 'geometrie', true, " AND etat_de_l_objet='En service'");
  const pts = a.ring ? a.ring.map(r => ({ lat: r[1], lng: r[0] })) : [c];
  return fs.map(f => {
    let ring = f.geometry?.coordinates; while (Array.isArray(ring?.[0]?.[0])) ring = ring[0];
    const ctr = ring ? { lng: ring.reduce((s, x) => s + x[0], 0) / ring.length, lat: ring.reduce((s, x) => s + x[1], 0) / ring.length } : c;
    const p = f.properties; const km = Math.min(...pts.map(x => dist(x, ctr)));
    return { nom: p.toponyme || (p.nature === 'Héliport' ? 'Héliport' : 'Aérodrome'), nature: p.nature, icao: p.code_icao || '', alt: p.altitude, usage: p.usage, km, cap: Math.round(bearing(ctr, c)), lat: ctr.lat, lng: ctr.lng };
  }).filter(x => x.nature === 'Héliport' ? x.km <= 5 : x.km <= 25).sort((x, y) => (y.icao ? 1 : 0) - (x.icao ? 1 : 0) || x.km - y.km)
    .filter((x, i, arr) => { const k = n => n.toLowerCase().normalize('NFD').replace(/[^a-z]/g, ''); return arr.findIndex(y => k(y.nom) === k(x.nom) && y.nature !== 'Héliport') === i || x.nature === 'Héliport'; })
    .sort((x, y) => x.km - y.km).slice(0, 5);
}
// Altitude du sol (IGN RGE ALTI)
async function ground(a) {
  const pts = (a.ring ? a.ring.slice(0, -1).map(r => ({ lng: r[0], lat: r[1] })) : []).concat([a.center]).slice(0, 60);
  const p = `lon=${pts.map(x => x.lng.toFixed(6)).join('|')}&lat=${pts.map(x => x.lat.toFixed(6)).join('|')}&resource=ign_rge_alti_wld&zonly=true`;
  const j = await fetch(`${GP}/altimetrie/1.0/calcul/alti/rest/elevation.json?${p}`).then(r => r.json());
  const e = (j.elevations || []).filter(v => v > -500);
  if (!e.length) return null;
  return { centre: Math.round(e[e.length - 1]), min: Math.round(Math.min(...e)), max: Math.round(Math.max(...e)) };
}
// Commune et département (ADMIN EXPRESS IGN)
async function place(a) {
  const w = `POINT(${a.center.lng.toFixed(6)} ${a.center.lat.toFixed(6)})`;
  const [c, d] = await Promise.all([wfs('ADMINEXPRESS-COG.LATEST:commune', 'nom_officiel,code_insee,code_insee_du_departement', w, 'geometrie'), wfs('ADMINEXPRESS-COG.LATEST:departement', 'nom_officiel,code_insee', w, 'geometrie')]);
  return c[0] ? { commune: c[0].nom_officiel, insee: c[0].code_insee, dep: d[0]?.nom_officiel || '', depCode: c[0].code_insee_du_departement } : null;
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
// Intensité générale des zones (multiplie l'opacité de chaque couche). Plus discrète par défaut sur téléphone.
let zInt = store.get('zInt', innerWidth < 760 ? .55 : 1);
const opOf = l => Math.max(.05, l.op * zInt);
const wms = {};
for (const l of LAYERS) {
  const st = lyrState[l.id] || { on: l.on, op: l.op };
  l.on = st.on; l.op = st.op;
  wms[l.id] = l.wmts ? L.tileLayer(`${GP}/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${l.wmts}&STYLE=${l.wmts}&TILEMATRIXSET=PM_6_18&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/png`, { opacity: opOf(l), minZoom: 6, maxNativeZoom: 18, maxZoom: 19, attribution: ATTR })
    : L.tileLayer.wms(`${GP}/${l.ep}`, { layers: l.layer, format: 'image/png', transparent: true, version: '1.3.0', opacity: opOf(l), maxZoom: 19, attribution: ATTR });
  if (l.on) wms[l.id].addTo(map);
}
const saveLayers = () => store.set('layers', Object.fromEntries(LAYERS.map(l => [l.id, { on: l.on, op: l.op }])));
setBase(baseId);
L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);

function renderLayers() {
  const groups = [...new Set(LAYERS.map(l => l.g))];
  $('#layers-b').innerHTML = `<div class="grp"><h3>Intensité des zones</h3><div class="zint"><span>Discret</span><input type="range" id="z-int" min="0.2" max="1" step="0.05" value="${zInt}" aria-label="Intensité des zones"><span>Fort</span></div></div><div class="grp"><h3>Fond de carte</h3><div class="bases">${Object.entries(BASES).map(([k, b]) => `<button data-b="${k}" class="${k === baseId ? 'on' : ''}">${b.name}</button>`).join('')}</div></div>` +
    groups.map(g => `<div class="grp"><h3>${g}</h3>${LAYERS.filter(l => l.g === g).map(l => `
      <div class="lyr"><span class="sw" style="background:${l.color}"></span><label for="l-${l.id}">${l.name}${l.sub ? `<small>${l.sub}</small>` : ''}</label><input type="checkbox" class="tg" id="l-${l.id}" data-l="${l.id}" ${l.on ? 'checked' : ''}></div>
      <input type="range" class="op" min="0.1" max="1" step="0.05" value="${l.op}" data-op="${l.id}" aria-label="Opacité ${l.name}">
      ${l.legendUrl ? `<details class="small"><summary>Légende</summary><img class="legend" alt="Légende des zones militaires" src="${l.legendUrl}"></details>` : ''}
      ${l.legend ? `<img class="legend" alt="Légende des restrictions drones" src="${GP}/annexes/ressources/legendes/TRANSPORTS.DRONES.RESTRICTIONS-legend.png">` : ''}`).join('')}</div>`).join('') +
    `<div class="grp"><h3>Aviation</h3><div class="lyr"><span class="sw" style="background:#2b2f36"></span><label for="l-rwy">Pistes et hélistations<small>Axes d’arrivée et de départ des avions, « H » des hélicoptères (zoom proche)</small></label><input type="checkbox" class="tg" id="l-rwy" ${rwyOn ? 'checked' : ''}></div></div>` +
    `<p class="small">Sources : IGN Géoplateforme, DGAC (carte des restrictions UAS), PatriNat (OFB/MNHN). Les données officielles font foi : vérifiez aussi les NOTAM et zones temporaires.</p>`;
}
$('#layers-b').addEventListener('click', e => { const b = e.target.closest('[data-b]'); if (b) setBase(b.dataset.b); });
$('#layers-b').addEventListener('change', e => {
  if (e.target.id === 'l-rwy') { rwyOn = e.target.checked; store.set('rwy', rwyOn); return loadRwy(); }
  const id = e.target.dataset.l; if (!id) return; const l = LAYERS.find(x => x.id === id);
  l.on = e.target.checked; l.on ? wms[id].addTo(map) : map.removeLayer(wms[id]); saveLayers();
});
$('#layers-b').addEventListener('input', e => {
  if (e.target.id === 'z-int') { zInt = +e.target.value; store.set('zInt', zInt); for (const l of LAYERS) wms[l.id].setOpacity(opOf(l)); return; }
  const id = e.target.dataset.op; if (!id) return; const l = LAYERS.find(x => x.id === id);
  l.op = +e.target.value; wms[id].setOpacity(opOf(l)); saveLayers();
});

/* ---------- Pistes d'aérodrome et hélistations (BD TOPO IGN) ---------- */
let rwyOn = store.get('rwy', true), rwyT, rwySeq = 0;
const rwyLayer = L.layerGroup().addTo(map);
const DECL = 2; // déclinaison magnétique moyenne en France (°E) : numéro de piste ≈ cap magnétique / 10
// Axe principal d'une surface (analyse en composantes principales) : centre, direction, longueur, largeur
function axisOf(coords) {
  const lat0 = coords[0][1], kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
  const P = coords.map(c => [(c[0] - coords[0][0]) * kx, (c[1] - lat0) * ky]), n = P.length;
  const mx = P.reduce((s, p) => s + p[0], 0) / n, my = P.reduce((s, p) => s + p[1], 0) / n;
  let sxx = 0, syy = 0, sxy = 0; for (const [x, y] of P) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), u = [Math.cos(th), Math.sin(th)];
  const pr = P.map(p => (p[0] - mx) * u[0] + (p[1] - my) * u[1]), w = P.map(p => -(p[0] - mx) * u[1] + (p[1] - my) * u[0]);
  const a = Math.min(...pr), b = Math.max(...pr), toLL = t => [lat0 + (my + t * u[1]) / ky, coords[0][0] + (mx + t * u[0]) / kx];
  const hdg = ((90 - th * 180 / Math.PI) % 360 + 360) % 360; // cap vrai de l'extrémité « b »
  return { len: b - a, wid: Math.max(...w) - Math.min(...w), A: toLL(a), B: toLL(b), at: t => toLL(t < 0 ? a + t : b + t), a, b, hdg };
}
const qfu = h => { const n = Math.round((((h - DECL) % 360) + 360) % 360 / 10) || 36; return String(n).padStart(2, '0'); };
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
async function overpass(q) {
  for (const u of OVERPASS) {
    try { const r = await fetch(u, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }); if (r.ok) return (await r.json()).elements || []; } catch {}
  }
  throw new Error('overpass');
}
const brg = (p, q) => bearing({ lat: p[0], lng: p[1] }, { lat: q[0], lng: q[1] });
const dest = (p, h, m) => { const r = h * Math.PI / 180; return [p[0] + m * Math.cos(r) / 110540, p[1] + m * Math.sin(r) / (111320 * Math.cos(p[0] * Math.PI / 180))]; };
// Infobulle compacte (bloc étroit près de la piste au lieu d'une longue ligne)
const TIP = { className: 'rwy-tip', direction: 'auto', offset: [12, 0] };
// Dessin d'une piste : rectangle, axe, numéros aux seuils, flèches d'arrivée sur 3 km
function drawRunway(A, B, o) {
  const ctr = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], hAB = brg(A, B), len = dist({ lat: A[0], lng: A[1] }, { lat: B[0], lng: B[1] }) * 1000;
  const mpp = 156543 * Math.cos(ctr[0] * Math.PI / 180) / 2 ** map.getZoom(), wpx = Math.max(10, Math.round((o.width || (o.herbe ? 60 : 40)) / mpp));
  const parts = (o.ref || '').split('/').map(x => x.trim()).filter(Boolean);
  const lab = h => { const q = +qfu(h); const m = parts.find(x => Math.abs(((parseInt(x) - q + 54) % 36) - 18) <= 2); return m || qfu(h); };
  const nA = lab(hAB), nB = lab((hAB + 180) % 360);
  const tip = `<b>${esc(o.name || 'Aérodrome')}</b><br>Piste ${esc(o.ref || [nA, nB].sort().join('/'))} · ${Math.round(len / 10) * 10} m${o.herbe ? ' · herbe' : ''}<br><small>Selon le vent, la piste s’utilise dans un sens ou dans l’autre. Flèches bleues : avions qui atterrissent. Flèches orange : avions qui décollent. Tous passent bas dans cet axe.</small>`;
  L.polyline([A, B], { color: o.herbe ? '#3d7a3a' : '#2b2f36', weight: wpx, lineCap: 'butt', opacity: .95 }).bindTooltip(tip, TIP).addTo(rwyLayer);
  L.polyline([A, B], { color: '#fff', weight: Math.max(1.5, wpx / 8), dashArray: '10 8', interactive: false }).addTo(rwyLayer);
  for (const [thr, num, cap] of [[A, nA, hAB], [B, nB, (hAB + 180) % 360]]) {
    const back = (cap + 180) % 360, end = dest(thr, back, 3000), pIn = dest(thr, back, 900), pOut = dest(thr, back, 2100), cap13 = map.getZoom() >= 13;
    L.polyline([thr, end], { color: '#0b3d5c', weight: 3, opacity: .85, dashArray: '2 8', lineCap: 'round' }).bindTooltip(tip, TIP).addTo(rwyLayer);
    // Flèche bleue : atterrissage (vers la piste) · flèche orange : décollage (s'éloigne de la piste)
    L.marker(pIn, { interactive: false, icon: L.divIcon({ className: '', html: `<div class="rwy-arr in" style="transform:rotate(${cap - 90}deg)">➤</div>${cap13 ? '<span class="rwy-cap in">atterrissage</span>' : ''}`, iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(rwyLayer);
    L.marker(pOut, { interactive: false, icon: L.divIcon({ className: '', html: `<div class="rwy-arr out" style="transform:rotate(${back - 90}deg)">➤</div>${cap13 ? '<span class="rwy-cap out">décollage</span>' : ''}`, iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(rwyLayer);
    L.marker(thr, { icon: L.divIcon({ className: '', html: `<div class="rwy-num">${esc(num)}</div>`, iconSize: [34, 20], iconAnchor: [17, 10] }) }).bindTooltip(tip, TIP).addTo(rwyLayer);
  }
}
function drawHeli(lat, lng, name) {
  L.marker([lat, lng], { icon: L.divIcon({ className: '', html: '<div class="heli">H</div>', iconSize: [30, 30], iconAnchor: [15, 15] }) })
    .bindTooltip(`<b>${esc(name || 'Hélistation')}</b><br><small>Hélicoptères en approche dans toutes les directions.</small>`, TIP).addTo(rwyLayer);
}
const rwyCache = new Map();
function loadRwy() {
  clearTimeout(rwyT);
  rwyT = setTimeout(async () => {
    const seq = ++rwySeq;
    if (!rwyOn || map.getZoom() < 11) { rwyLayer.clearLayers(); return; }
    const bb = map.getBounds().pad(0.3), r2 = x => Math.round(x * 20) / 20; // grille de 0,05° pour réutiliser les résultats
    const S = r2(bb.getSouth() - .025), W = r2(bb.getWest() - .025), N = r2(bb.getNorth() + .025), E = r2(bb.getEast() + .025), k = [S, W, N, E].join(',');
    let data = rwyCache.get(k);
    if (!data) {
      try {
        const el = await overpass(`[out:json][timeout:25];(way["aeroway"="runway"](${k});nw["aeroway"~"^(helipad|heliport)$"](${k}););out geom tags;`);
        data = { osm: el };
      } catch {
        const w = `POLYGON((${W} ${S},${E} ${S},${E} ${N},${W} ${N},${W} ${S}))`;
        const [pist, aer] = await Promise.all([
          wfs('BDTOPO_V3:piste_d_aerodrome', 'nature,geometrie', w, 'geometrie', true, " AND etat_de_l_objet='En service'").catch(() => []),
          wfs('BDTOPO_V3:aerodrome', 'toponyme,nature,code_icao,geometrie', w, 'geometrie', true, " AND etat_de_l_objet='En service'").catch(() => [])]);
        data = { pist, aer };
      }
      rwyCache.set(k, data);
    }
    if (seq !== rwySeq) return;
    rwyLayer.clearLayers();
    // Une seule piste par aérodrome : la plus longue (les autres pistes à moins de 3 km sont ignorées)
    const cand = [], keep = [];
    if (data.osm) {
      for (const e of data.osm) {
        const t = e.tags || {};
        if (t.aeroway === 'runway' && e.geometry?.length > 1) {
          const g = e.geometry.map(p => [p.lat, p.lon]);
          cand.push([g[0], g[g.length - 1], { ref: t.ref, width: +t.width || null, herbe: /grass|herbe|ground|dirt/i.test(t.surface || ''), name: t['name'] || '' }]);
        } else if (/heli/.test(t.aeroway)) {
          const pts = e.geometry || (e.lat ? [{ lat: e.lat, lon: e.lon }] : []); if (!pts.length) continue;
          drawHeli(pts.reduce((s, p) => s + p.lat, 0) / pts.length, pts.reduce((s, p) => s + p.lon, 0) / pts.length, t.name || (t.aeroway === 'helipad' ? 'Hélistation' : 'Héliport'));
        }
      }
    } else {
    // Secours IGN : seules les pistes nettes (longues et étroites) sont dessinées
    const ads = data.aer.map(f => { let r = f.geometry?.coordinates; while (Array.isArray(r?.[0]?.[0])) r = r[0];
      return r ? { ...f.properties, lat: r.reduce((s, x) => s + x[1], 0) / r.length, lng: r.reduce((s, x) => s + x[0], 0) / r.length } : null; }).filter(Boolean);
    for (const f of data.pist) {
      const g = f.geometry; if (!g) continue;
      const ring = (g.type === 'MultiPolygon' ? g.coordinates.flatMap(p => p[0]) : g.coordinates[0]);
      const ax = axisOf(ring), area = areaM2(ring);
      const mw = area / ax.len; if (ax.len < 500 || mw > 120 || ax.len / mw < 8) continue; // largeur moyenne : écarte aires de parking et bretelles
      const ctr = { lat: (ax.A[0] + ax.B[0]) / 2, lng: (ax.A[1] + ax.B[1]) / 2 };
      const ad = ads.filter(x => x.nature !== 'Héliport').map(x => ({ ...x, d: dist(ctr, x) })).sort((x, y) => x.d - y.d)[0];
      cand.push([ax.A, ax.B, { herbe: /herbe/i.test(f.properties.nature || ''), name: ad && ad.d < 3 ? `${ad.toponyme || 'Aérodrome'}${ad.code_icao ? ' (' + ad.code_icao + ')' : ''}` : '' }]);
    }
    for (const h of ads.filter(x => x.nature === 'Héliport')) drawHeli(h.lat, h.lng, h.toponyme);
    }
    const P = x => ({ lat: x[0], lng: x[1] }), mid = c => ({ lat: (c[0][0] + c[1][0]) / 2, lng: (c[0][1] + c[1][1]) / 2 });
    cand.map(c => [...c, dist(P(c[0]), P(c[1]))]).sort((x, y) => y[3] - x[3])
      .forEach(c => { if (!keep.some(k => dist(mid(k), mid(c)) < 3)) keep.push(c); });
    keep.forEach(c => drawRunway(c[0], c[1], c[2]));
  }, 400);
}
function areaM2(r) { const lat0 = r[0][1], kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540; let A = 0;
  for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; A += (p[0] - r[0][0]) * kx * (q[1] - lat0) * ky - (q[0] - r[0][0]) * kx * (p[1] - lat0) * ky; } return Math.abs(A) / 2; }
map.on('moveend', loadRwy); loadRwy();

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
  if (h < 120) return { cls: 'v-green', big: `${h} m max`, txt: 'Vol possible sans demande en restant sous cette hauteur au-dessus du sol (catégorie ouverte).' };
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
  last = a; $('#hint').classList.add('off'); clearHl(); autoLayer.clearLayers();
  $('#info-t').textContent = a.title;
  const head = a.kind === 'point'
    ? `<p class="coords">${a.center.lat.toFixed(5)}, ${a.center.lng.toFixed(5)}</p>`
    : `<p class="coords">${a.ring.length - 1} sommets · ${fmtArea(a.area)}</p>`;
  $('#info-b').innerHTML = head + `<div class="verdict v-load" id="vd"><div class="big">…</div><p>Interrogation de la carte DGAC</p></div>
    <div id="r-cons" class="card"><h4>Contraintes et démarches</h4><p class="small">Analyse en cours…</p></div>
    <div id="r-aero" class="card"><h4>Hauteur de vol autorisée</h4><p class="small">Calcul en cours…</p></div><div id="r-drone"></div><div id="r-wx" class="card"><h4>Météo</h4><p class="small">Chargement…</p></div>
    <div id="r-nat" class="card"><h4>Zones naturelles</h4><p class="small">Chargement…</p></div>
    <div id="r-reg" class="card"><h4>Autres contraintes</h4><p class="small">Chargement…</p></div>
    <div class="actions"><button class="btn ghost" id="a-save">Enregistrer</button><button class="btn" id="a-req">Préparer une demande</button></div>
    <p class="small">Information indicative issue des données publiques. Elle ne remplace pas la consultation officielle (Géoportail, NOTAM/SUP AIP, arrêtés préfectoraux).</p>`;
  open('info');
  $('#a-save').onclick = () => saveMission(a);
  $('#a-req').onclick = () => { if (!a.saved) saveMission(a, true); window.CDReq?.openFor(a.saved); };
  $('#r-cons').onclick = e => {
    if (e.target.closest('[data-req]')) return $('#a-req').click();
    if (e.target.closest('[data-notam]')) return showView('v-notam');
    if (e.target.closest('a')) return;
    const st = e.target.closest('[data-i]'); if (!st || !a.cons) return;
    const c = a.cons[+st.dataset.i]; if (c.cat === 'Météo') return $('#r-wx').scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (c.geo || c.pt || c.gj) highlight(c);
  };

  const q = (t, p) => wfs(t, p, a.wkt).catch(() => null);
  // Restrictions drones
  const pDgac = q('TRANSPORTS.DRONES.RESTRICTIONS:carte_restriction_drones_lf', 'limite,remarque').then(fs => {
    a.dgac = fs ? { limits: [...new Set(fs.map(f => f.limite).filter(Boolean))], remarks: [...new Set(fs.map(f => f.remarque).filter(Boolean))] } : null;
    a.dgacF = fs ? fs.map(f => ({ limite: f.limite || '', remarque: f.remarque || '', wkt: a.wkt })).filter((f, i, r) => r.findIndex(g => g.limite === f.limite && g.remarque === f.remarque) === i) : null;
    if (fs) a.height = fs.length ? Math.min(...fs.map(f => heightOf(f.limite))) : 120;
    const vd = $('#vd'); if (!vd || last !== a) return;
    if (!fs) { vd.className = 'verdict v-load'; vd.innerHTML = '<div class="big">—</div><p>Carte DGAC injoignable. Réessayez.</p>'; return; }
    const h = fs.length ? Math.min(...fs.map(f => heightOf(f.limite))) : 120;
    const v = verdictOf(h); a.height = h;
    vd.className = 'verdict ' + v.cls; vd.innerHTML = `<div class="big">${v.big}</div><p>${v.txt}</p>`;
    const ok = ceiling(a); a.mixed = h === 0 && ok != null;
    if (a.mixed) { vd.className = 'verdict v-mixed'; vd.innerHTML = `<div class="big">Zone mixte</div><p>Vol interdit sur une partie de la zone · ${ok} m max sur le reste. Redessinez la zone hors de la partie rouge pour voler sans dérogation.</p>`; }
    const rem = [...new Set(fs.map(f => f.remarque).filter(Boolean))];
    const lim = [...new Set(fs.map(f => f.limite).filter(Boolean))];
    if (rem.length || (a.kind === 'zone' && lim.length > 1))
      $('#r-drone').innerHTML = `<div class="card"><h4>Détail DGAC</h4><ul>${a.kind === 'zone' ? lim.map(x => `<li><b>${esc(x)}</b></li>`).join('') : ''}${rem.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
  });
  // Zones naturelles
  const pNat = Promise.all(NATURE.map(n => q(n.t, 'nom_site,url_fiche,gest_site').then(fs => (fs || []).map(f => ({ ...f, n: n.n, t: n.t }))))).then(rs => {
    const all = rs.flat(); a.nature = all.map(f => `${f.n} : ${f.nom_site}`); a.natureFull = all.map(f => ({ type: f.n, t: f.t, nom: f.nom_site, url: f.url_fiche, gest: f.gest_site }));
    const el = $('#r-nat'); if (!el || last !== a) return;
    el.innerHTML = `<h4>Zones naturelles <span class="tag ${all.length ? 'warn' : 'ok'}">${all.length ? all.length + ' zone' + (all.length > 1 ? 's' : '') : 'aucune'}</span></h4>` +
      (all.length ? `<ul>${all.map(f => `<li><b>${esc(f.n)}</b> — ${f.url_fiche ? `<a href="${esc(f.url_fiche)}" target="_blank" rel="noopener">${esc(f.nom_site)}</a>` : esc(f.nom_site)}</li>`).join('')}</ul><p class="small">Réglementation propre à chaque espace (survol souvent interdit en cœur de parc national et en réserve). Consultez le gestionnaire.</p>` : '<p class="small">Aucun espace protégé recensé ici.</p>');
  });
  // Prise de vue + servitudes
  const pReg = Promise.all([q('ORTHOIMAGERY.ORTHOPHOS.RESTRICTEDAREAS:arrete', 'site,comm,ministere,dateeffet'), q('dgac_psa_arrete_wfs:dgac_psa_arrete', 'nom,oaci')]).then(([z, p]) => {
    a.zipva = (z || []).map(f => ({ site: f.site || f.comm || '', ministere: f.ministere || '' })); a.psa = (p || []).map(f => ({ nom: f.nom || '', oaci: f.oaci || '' }));
    a.other = [...(z || []).map(f => 'ZIPVA ' + (f.site || '')), ...(p || []).map(f => 'PSA ' + (f.nom || ''))];
    const el = $('#r-reg'); if (!el || last !== a) return;
    const items = [];
    (z || []).forEach(f => items.push(`<li><span class="tag bad">Prise de vue interdite</span> ${esc(f.site || f.comm || 'Zone interdite à la prise de vue aérienne')}${f.ministere ? ` <small>(${esc(f.ministere)})</small>` : ''}</li>`));
    (p || []).forEach(f => items.push(`<li><span class="tag">Servitude aéro.</span> ${esc(f.nom || '')} ${f.oaci ? '(' + esc(f.oaci) + ')' : ''}</li>`));
    el.innerHTML = `<h4>Autres contraintes <span class="tag ${items.length ? 'warn' : 'ok'}">${items.length || 'aucune'}</span></h4>` + (items.length ? `<ul>${items.join('')}</ul>` : '<p class="small">Pas de zone interdite à la prise de vue ni de servitude aéronautique ici.</p>');
  });
  const pAero = Promise.all([aerodromes(a).catch(() => null), ground(a).catch(() => null), place(a).catch(() => null), pDgac]).then(([ad, gr, pl]) => {
    a.aero = ad || []; a.ground = gr; a.place = pl;
    const c = calc(a); a.hmax = c ? c.hmax : (a.height ?? null); a.plaf = c?.plaf ?? null; a.aeroRef = concerned(a); a.refAlt = refAlt(a); a.H = c?.H ?? null;
    const el = $('#r-aero'); if (!el || last !== a) return;
    el.innerHTML = aeroHtml(a); updVerdict(a);
  });
  // La carte DGAC ne superpose pas les zones : en agglomération, celles des aérodromes et hélistations voisins sont masquées. On les cherche à moins de 300 m.
  const pNear = pDgac.then(() => {
    if (!(a.dgacF || []).some(f => /agglom/i.test(f.remarque))) return [];
    const pts = a.ring ? a.ring.map(r => ({ lat: r[1], lng: r[0] })) : [a.center];
    const dy = 0.0027, dx = dy / Math.cos(a.center.lat * Math.PI / 180);
    const la = pts.map(p => p.lat), ln = pts.map(p => p.lng), x0 = Math.min(...ln) - dx, x1 = Math.max(...ln) + dx, y0 = Math.min(...la) - dy, y1 = Math.max(...la) + dy;
    const T = 'TRANSPORTS.DRONES.RESTRICTIONS:carte_restriction_drones_lf', c = a.center;
    const inRing = (r, p) => { let k = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > p.lat) !== (r[j][1] > p.lat) && p.lng < (r[j][0] - r[i][0]) * (p.lat - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) k = !k; return k; };
    return Promise.all([
      (w => wfs(T, 'limite,remarque', w).then(fs => fs.map(f => ({ ...f, wkt: w }))))(`POLYGON((${x0} ${y0},${x1} ${y0},${x1} ${y1},${x0} ${y1},${x0} ${y0}))`).catch(() => []),
      // zone d'aérodrome qui entoure l'agglomération (le point est dans son contour extérieur)
      wfs(T, 'limite,remarque,geom', `LINESTRING(${c.lng - 0.15} ${c.lat},${c.lng + 0.15} ${c.lat})`, 'geom', true, " AND remarque LIKE '%rodrome%'").catch(() => [])
        .then(fs => fs.filter(f => { const g = f.geometry; if (!g) return false; const polys = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]; return polys.some(pl => inRing(pl[0], c)); }).map(f => ({ ...f.properties, around: true, wkt: `LINESTRING(${c.lng - 0.15} ${c.lat},${c.lng + 0.15} ${c.lat})` })))
    ]).then(([n, e]) => [...n, ...e]);
  }).then(fs => { a.dgacNear = (fs || []).filter(f => /h[ée]li|a[ée]rodrome/i.test(f.remarque || '') && !(a.dgacF || []).some(g => g.remarque === f.remarque)).filter((f, i, r) => r.findIndex(g => g.remarque === f.remarque && g.limite === f.limite) === i).map(f => ({ limite: f.limite || '', remarque: f.remarque, wkt: f.wkt, near: true, around: !!f.around })); });
  const pMil = milZones(a.center).then(m => { a.mil = m; }).catch(() => { a.mil = []; });
  const pSens = pDgac.then(() => (a.dgacF || []).some(f => heightOf(f.limite) === 0 && !f.remarque) ? sensitive(a).catch(() => []) : []).then(s => { a.sens = s; });
  a.ready = Promise.all([pDgac, pNat, pReg, pAero, pSens, pNear, pMil]).then(() => { a.done = true; renderCons(a); autoHl(a); if (a.saved) updateMission(a); });
  weather(a);
}
function refAlt(a) { const R = a.dgac?.remarks || []; return refOf(R.find(r => /a[ée]rodrome/i.test(r) && refOf(r) != null)) ?? refOf(R.join(' ')); }
function ceiling(a) { // hauteur la plus basse non nulle de la zone
  const hs = (a.dgac?.limits || []).map(heightOf).filter(h => h > 0); return hs.length ? Math.min(...hs) : null;
}
// Aérodrome à l'origine de la restriction : celui dont l'altitude correspond à l'« altitude de référence » de la carte DGAC
function concerned(a) {
  const ref = refAlt(a), L = (a.aero || []).filter(x => x.nature !== 'Héliport');
  if (ref != null) { const m = L.filter(x => x.alt != null && Math.abs(x.alt - ref) <= 3).sort((x, y) => x.km - y.km)[0]; if (m) return m; }
  if (a.height != null && a.height < 120 && /a[ée]rodrome|piste/i.test((a.dgac?.remarks || []).join(' '))) return L.find(x => x.km <= 10) || null;
  return null;
}
// Altitude de référence d'une remarque DGAC (aérodrome, hélistation, héliport)
const refOf = r => { const m = (r || '').match(/altitude de r[ée]f[ée]rence[^:]*:\s*(\d+)/i); return m ? +m[1] : null; };
const clampH = (ref, H, z) => Math.max(0, Math.min(120, ref + H - z));
// Hauteur réelle au-dessus du sol : calcul pour chaque zone DGAC, on retient la plus contraignante
function calc(a) {
  const g = a.ground;
  const F = (a.dgacF || (a.dgac?.limits || []).map(l => ({ limite: l, remarque: (a.dgac?.remarks || []).join(' ') })))
    .map(f => ({ H: heightOf(f.limite), ref: refOf(f.remarque), src: /h[ée]li/i.test(f.remarque) ? 'hélistation' : 'aérodrome' })).filter(f => f.H > 0);
  if (!F.length) return null;
  const res = F.map(({ H, ref, src }) => (ref == null || !g) ? { H, ref: null, src, g, hmax: H, hmin: H, plaf: g ? g.max + H : null }
    : { H, ref, src, g, hmax: clampH(ref, H, g.max), hmin: clampH(ref, H, g.min), plaf: g.max + clampH(ref, H, g.max), plafRef: ref + H });
  return res.sort((x, y) => x.hmax - y.hmax || (y.ref != null) - (x.ref != null))[0];
}
// Sites sensibles proches (BD TOPO) pour nommer une zone interdite sans motif
async function sensitive(a) {
  const c = a.center, d = 0.04;
  const bb = `POLYGON((${c.lng - d} ${c.lat - d},${c.lng + d} ${c.lat - d},${c.lng + d} ${c.lat + d},${c.lng - d} ${c.lat + d},${c.lng - d} ${c.lat - d}))`;
  const N = ['Enceinte militaire', 'Camp militaire', 'Champ de tir', 'Centrale électrique', 'Établissement pénitentiaire', 'Gendarmerie'];
  const fs = await wfs('BDTOPO_V3:zone_d_activite_ou_d_interet', 'nature,toponyme,geometrie', bb, 'geometrie', true, ` AND nature IN (${N.map(n => `'${n.replace(/'/g, "''")}'`).join(',')})`);
  return fs.map(f => { let r = f.geometry?.coordinates; while (Array.isArray(r?.[0]?.[0])) r = r[0];
    const p = r ? { lng: r.reduce((s, x) => s + x[0], 0) / r.length, lat: r.reduce((s, x) => s + x[1], 0) / r.length } : c;
    return { nature: f.properties.nature, nom: f.properties.toponyme || '', km: dist(c, p), lat: p.lat, lng: p.lng }; })
    .filter(x => x.nature === 'Gendarmerie' ? x.km < 0.4 : x.km < 3).sort((x, y) => x.km - y.km).slice(0, 3);
}
const gmaps = q => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
// Liste des contraintes, une par motif, avec couleur et interlocuteur
function constraints(a) {
  const out = [], g = a.ground, seen = new Set(), dep = a.place ? `${a.place.dep} (${a.place.depCode})` : '';
  const add = (k, o) => { if (seen.has(k)) return; seen.add(k); out.push(o); };
  const hTxt = (H, ref) => H === 0 ? 'vol interdit sans accord' : ref != null && g ? `${H} m comptés depuis ${ref} m → ${clampH(ref, H, g.max)} m max au-dessus du sol ici` : `${H} m max au-dessus du sol`;
  const lvlH = (H, ref) => H === 0 || (ref != null && g && clampH(ref, H, g.max) === 0) ? 'bad' : 'ok'; // sous la hauteur autorisée : vol libre, sans demande
  const aero = a.aero || [];
  if (!a.dgacF) add('nodata', { lvl: 'warn', cat: 'Carte DGAC', title: 'Données DGAC indisponibles', detail: 'Relancez l’analyse pour connaître les restrictions.' });
  for (const f of [...(a.dgacF || []), ...(a.dgacNear || [])]) {
    const H = heightOf(f.limite), r = (f.remarque || '').trim(), ref = refOf(r), geo = { t: DGAC_T, wkt: f.wkt || a.wkt, f: dgacFilter(f) }, nb = f.around ? 'Votre point est en ville, à l’intérieur de la zone de cet aérodrome (la carte DGAC n’affiche que l’agglomération ici, mais la limite de hauteur s’applique). ' : f.near ? 'Votre point n’est pas dans cette zone, mais elle commence à moins de 300 m : si votre vol la déborde, ses règles s’appliquent. ' : '';
    const cl = (lbl) => ({ lbl, ref, H, sol: g ? (g.min === g.max ? `${g.centre}` : `${g.min}–${g.max}`) : null, hmax: H === 0 ? 0 : ref != null && g ? clampH(ref, H, g.max) : H, near: !!f.near && !f.around });
    const cTxt = (lbl) => H === 0 ? '' : ref != null && g ? ` Calcul : ${ref} m (${lbl}) + ${H} m = ${ref + H} m d’altitude ; sol à ${g.max} m → ${ref + H - g.max <= 0 ? 'terrain au-dessus du plafond, vol interdit' : ref + H - g.max > 120 ? `${ref + H - g.max} m, limité à 120 m (maximum de la catégorie ouverte)` : `${ref + H - g.max} m maximum au-dessus du sol`}.` : '';
    if (/agglom/i.test(r)) {
      add('agglo', { lvl: 'bad', cat: 'Agglomération', title: 'Survol de l’espace public interdit', detail: 'Vol en agglomération : autorisation préfectorale nécessaire (Cerfa 15476*04, préavis de 10 jours ouvrés pleins, hors week-ends et jours fériés). Hors espace public (terrain privé fermé), l’accord du propriétaire suffit en catégorie ouverte.', who: `Préfecture${dep ? ' – ' + dep : ''}`, act: 'demande', geo });
    } else if (/h[ée]listation|h[ée]liport/i.test(r)) {
      const hp = aero.filter(x => x.nature === 'Héliport').sort((x, y) => x.km - y.km)[0];
      const near = hp && hp.km <= 0.4 ? hp : null;
      add('heli' + ref, { lvl: f.near && H === 0 ? 'warn' : lvlH(H, ref), cat: 'Hélistation', title: `Hélistation${near ? ' à ' + fmtKm(near.km) : ''}${H === 0 ? ' – vol interdit sans accord' : ''}`, calc: cl('hélistation'), detail: `${nb}Zone de protection d’une hélistation (souvent un hôpital / SAMU, ou un site de secours). ${H === 0 ? 'Vol interdit sans l’accord de l’exploitant.' : 'Aucune demande à faire si vous restez sous cette hauteur. Seulement pour voler plus haut : accord de l’exploitant et de la DSAC.'} Les hélicoptères peuvent arriver à tout moment, de jour comme de nuit.${cTxt('hélistation')}`, who: 'Exploitant de l’hélistation (accueil de l’hôpital) + DSAC', link: near ? gmaps(`${near.lat.toFixed(5)},${near.lng.toFixed(5)}`) : `https://www.google.com/maps/search/h%C3%B4pital/@${a.center.lat.toFixed(5)},${a.center.lng.toFixed(5)},15z`, linkTxt: near ? 'Voir l’hélistation' : 'Trouver l’hôpital / l’hélistation à côté', geo, pt: near ? [near.lat, near.lng] : null });
    } else if (/a[ée]rodrome|a[ée]roport|piste/i.test(r)) {
      const L = aero.filter(x => x.nature !== 'Héliport');
      const ad = (ref != null && L.filter(x => x.alt != null && Math.abs(x.alt - ref) <= 3).sort((x, y) => x.km - y.km)[0]) || L[0];
      add('aero' + ref + '-' + H, { lvl: f.near && H === 0 ? 'warn' : lvlH(H, ref), cat: 'Aérodrome', title: `${ad ? ad.nom + (ad.icao ? ' (' + ad.icao + ')' : '') : 'Aérodrome'}${H === 0 ? ' – vol interdit sans accord' : ''}`, calc: cl('aérodrome'), detail: nb + (H === 0 ? 'Zone rouge de l’aérodrome : aucun vol sans l’accord préalable de l’aérodrome (tour de contrôle ou exploitant) et de la DSAC.' : `Aucune demande à faire si vous restez sous ${ref != null && g ? clampH(ref, H, g.max) : H} m au-dessus du sol (catégorie ouverte). Zone limitée à ${H} m, comptés depuis l’altitude de l’aérodrome. Seulement pour voler plus haut : accord de l’aérodrome et de la DSAC.`) + cTxt('aérodrome'), who: ad ? `${ad.nom}${ad.icao ? ' (' + ad.icao + ')' : ''} · ${fmtKm(ad.km)}${ad.usage ? ' · ' + ad.usage : ''} + DSAC` : 'Aérodrome + DSAC', link: ad ? gmaps(`Aérodrome ${ad.nom}${ad.icao ? ' ' + ad.icao : ''}`) : null, linkTxt: 'Coordonnées de l’aérodrome', aero: ad, geo, pt: ad ? [ad.lat, ad.lng] : null });
    } else if (/notification/i.test(r))
      add('notif', { lvl: 'warn', cat: 'Notification', title: 'Notification préalable (drone > 900 g)', detail: 'Déclarez le vol sur AlphaTango avant de décoller si votre drone dépasse 900 g.', who: 'AlphaTango (DGAC)', link: 'https://alphatango.aviation-civile.gouv.fr/', linkTxt: 'Ouvrir AlphaTango', geo });
    else if (H === 0 && !r) {
      const mil = (a.aero || []).find(x => (/milit/i.test(x.usage || '') || /base a[ée]rienne|^BA \d/i.test(x.nom)) && x.km < 5);
      const s = mil ? { nature: 'Base aérienne militaire', nom: mil.nom, km: mil.km, lat: mil.lat, lng: mil.lng } : (a.sens || [])[0];
      add('mil', { lvl: 'bad', cat: 'Zone interdite', title: `Vol interdit – zone militaire, réglementée (P/R) ou site sensible${s ? ' : ' + (s.nom || s.nature) : ''}`, detail: `La carte DGAC interdit le vol ici sans en donner le motif (base militaire, centrale, prison, zone P ou R…).${s ? ` Site sensible le plus proche : ${s.nature}${s.nom ? ' « ' + s.nom + ' »' : ''} à ${fmtKm(s.km)}.` : ''} Aucune dérogation en catégorie ouverte : il faut l’accord de l’autorité gestionnaire de la zone.`, who: 'Autorité de la zone (armée, préfecture) via la DSAC', link: s ? gmaps(`${s.lat.toFixed(5)},${s.lng.toFixed(5)}`) : null, linkTxt: 'Voir le site', geo, pt: s ? [s.lat, s.lng] : null });
    } else if (r || H < 120)
      add('o' + r + H, { lvl: H === 0 ? 'bad' : 'warn', cat: 'Restriction DGAC', title: H === 0 ? 'Vol interdit' : `Hauteur limitée à ${H} m`, detail: r || 'Restriction de la carte DGAC.', who: 'DSAC', geo });
  }
  (a.mil || []).forEach((m, i) => add('mil' + m.k[1] + m.nom, { lvl: m.k[3], cat: 'Zone militaire', title: `${m.k[1]}${m.nom ? ' « ' + m.nom.charAt(0) + m.nom.slice(1).toLowerCase() + ' »' : ''}`, detail: m.k[2], who: 'Activité publiée par le SIA (SOFIA Briefing)', link: 'https://sofia-briefing.aviation-civile.gouv.fr/sofia/pages/prepavol.html', linkTxt: 'Vérifier l’activité', gj: m.gj }));
  (a.zipva || []).forEach((z, i) => add('z' + i, { lvl: 'bad', cat: 'Prise de vue', title: `Photo / vidéo interdite – ${z.site || 'zone ZIPVA'}`, detail: 'Zone interdite à la prise de vue aérienne : aucune image sans autorisation.', who: z.ministere || 'Ministère concerné', geo: { t: 'ORTHOIMAGERY.ORTHOPHOS.RESTRICTEDAREAS:arrete', wkt: a.wkt } }));
  (a.natureFull || []).forEach((n, i) => {
    const strict = /national|r[ée]serve|biotope/i.test(n.type), n2k = /natura/i.test(n.type), oiseaux = /ZPS|oiseaux/i.test(n.type);
    const type = n2k ? `Site Natura 2000 (${oiseaux ? 'oiseaux' : 'milieux naturels'})` : n.type;
    add('n' + i, { lvl: strict ? 'bad' : 'warn', soft: !strict, cat: 'Nature', title: `${type} – ${n.nom}`,
      detail: strict ? 'Survol souvent interdit ou très encadré : demandez l’avis du gestionnaire.'
        : n2k ? `« Natura 2000 » est le nom du réseau européen d’espaces protégés : ce n’est pas une limite de hauteur. Pas d’interdiction de vol propre à ce site.${oiseaux ? ' Évitez de survoler les oiseaux, surtout au printemps (nidification).' : ' Restez discret avec la faune.'} Pour un événement ou un tournage organisé, une évaluation des incidences peut être demandée.`
        : 'Espace protégé : vérifiez sa réglementation et prévenez le gestionnaire.',
      who: n.gest || 'Gestionnaire de l’espace', link: n.url || null, linkTxt: 'Fiche de l’espace', geo: n.t ? { t: n.t, wkt: a.wkt, f: ` AND nom_site=${qs(n.nom)}` } : null });
  });
  (a.psa || []).forEach((p, i) => add('p' + i, { lvl: 'warn', cat: 'Servitude', title: `Servitude aéronautique – ${p.nom}${p.oaci ? ' (' + p.oaci + ')' : ''}`, detail: 'Plan de servitudes aéronautiques : vérifiez les hauteurs d’obstacles.', who: 'DGAC' }));
  if (a.wxC) out.push(a.wxC);
  const order = { bad: 0, warn: 1, ok: 2 };
  out.sort((x, y) => order[x.lvl] - order[y.lvl]);
  if (!out.some(x => x.lvl !== 'ok' && x.cat !== 'Météo')) out.push({ lvl: 'ok', cat: 'Carte DGAC', title: 'Aucune restriction particulière', detail: 'Catégorie ouverte : 120 m max au-dessus du sol, drone à vue, jamais au-dessus de rassemblements.' });
  const icaos = (a.aero || []).filter(x => x.icao).slice(0, 3).map(x => x.icao);
  out.push({ lvl: 'ok', cat: 'NOTAM', title: 'Vérifier les NOTAM et zones temporaires', detail: `Les zones temporaires (NOTAM, ZRT, SUP AIP, exercices, manifestations) ne sont pas sur la carte DGAC. Touchez « Remplir SOFIA pas à pas » : l’appli vous donne, case par case, ce qu’il faut mettre dans SOFIA (site du SIA)${icaos.length ? `, avec le code ${icaos[0]}` : ''}.`, link: 'https://sofia-briefing.aviation-civile.gouv.fr/sofia/pages/prepavol.html', linkTxt: 'Ouvrir SOFIA Briefing', act: 'notam' });
  return out;
}
const DGAC_T = 'TRANSPORTS.DRONES.RESTRICTIONS:carte_restriction_drones_lf';
const qs = v => `'${String(v).replace(/'/g, "''")}'`;
const dgacFilter = f => ` AND limite=${qs(f.limite)} AND ` + (f.remarque ? `remarque=${qs(f.remarque)}` : `(remarque IS NULL OR remarque='')`);
// Infos à coller dans SOFIA Briefing pour consulter les NOTAM de la zone
const dms = (v, p, n) => { const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60), s = Math.round(((a - d) * 60 - m) * 60);
  return `${d}°${String(m).padStart(2, '0')}'${String(s).padStart(2, '0')}"${v >= 0 ? p : n}`; };
async function copyNotam(a) { // copie seulement le code OACI (SOFIA refuse tout autre texte)
  const ad = (a.aero || []).find(x => x.icao), v = ad ? ad.icao : `${a.center.lat.toFixed(5)}, ${a.center.lng.toFixed(5)}`;
  try { await navigator.clipboard.writeText(v); toast(`« ${v} » copié`); } catch { prompt('Copiez :', v); }
}
// Zones militaires au point (couche IGN « contraintes aéronautiques militaires »)
const MIL = [
  [/RTBA/i, 'Réseau très basse altitude (RTBA)', 'Itinéraire d’entraînement des avions de chasse, qui volent très près du sol à grande vitesse. Les créneaux d’activité sont publiés chaque jour par le SIA : vérifiez-les (onglet NOTAM / SOFIA Briefing, rubrique RTBA) et ne volez pas pendant les heures actives.', 'bad'],
  [/VOLTAC|SETBA/i, 'Secteur de vols tactiques à très basse altitude', 'Avions et hélicoptères militaires à très basse hauteur. Vérifiez l’activité du jour (NOTAM) et restez bas, près de vous.', 'bad'],
  [/ZMT/i, 'Zone de mise à terre militaire', 'Zone d’atterrissage d’entraînement d’hélicoptères militaires : prudence, hélicoptères à basse hauteur.', 'warn'],
  [/tir/i, 'Champ de tir', 'Terrain militaire de tir : vol interdit pendant les activités. Renseignez-vous auprès de l’autorité militaire.', 'bad'],
  [/(^|_)(ZDR|D|R)(_|$)|dangereu|r[ée]glement/i, 'Zone dangereuse ou réglementée (D / R)', 'Zone militaire d’activité aérienne : consultez son statut du jour dans SOFIA Briefing (NOTAM).', 'bad']];
async function milZones(c) {
  const z = 12, n = 2 ** z, x = (c.lng + 180) / 360 * n, y = (1 - Math.log(Math.tan(c.lat * Math.PI / 180) + 1 / Math.cos(c.lat * Math.PI / 180)) / Math.PI) / 2 * n;
  const u = `${GP}/wmts?SERVICE=WMTS&REQUEST=GetFeatureInfo&VERSION=1.0.0&LAYER=ENR.AERO.MILITAIRE&STYLE=ENR.AERO.MILITAIRE&TILEMATRIXSET=PM_6_18&TILEMATRIX=${z}&TILEROW=${Math.floor(y)}&TILECOL=${Math.floor(x)}&FORMAT=image/png&INFOFORMAT=application/json&I=${Math.floor((x % 1) * 256)}&J=${Math.floor((y % 1) * 256)}`;
  const j = await fetch(u).then(r => r.json());
  const to = ([X, Y]) => [X / 6378137 * 180 / Math.PI, (2 * Math.atan(Math.exp(Y / 6378137)) - Math.PI / 2) * 180 / Math.PI]; // Web Mercator → lng, lat
  const conv = g => g && ({ type: g.type, coordinates: g.type === 'MultiPolygon' ? g.coordinates.map(p => p.map(r => r.map(to))) : g.type === 'Polygon' ? g.coordinates.map(r => r.map(to)) : null });
  return (j.features || []).map(f => { const p = f.properties || {}, k = MIL.find(m => m[0].test(p.nature || '')); return k ? { nature: p.nature, nom: p.nom || '', k, gj: conv(f.geometry) } : null; }).filter(Boolean);
}
function renderCons(a) { if (!a.done) return; a.cons = constraints(a); const el = $('#r-cons'); if (el && last === a) el.innerHTML = consHtml(a.cons); }
// Mise en évidence sur la carte de la zone d'une contrainte, dans sa couleur
const LVLC = { bad: '#d93025', warn: '#f08c00', ok: '#1e9e5a' };
let hl = null;
let hlView = null; // vue de la carte avant la mise en évidence, pour y revenir
function clearHl(restore) { if (hl) map.removeLayer(hl); hl = null; $('#hlbar').hidden = true; if (restore && hlView) map.setView(hlView[0], hlView[1]); hlView = null; }
async function highlight(c) {
  clearHl(); const col = LVLC[c.lvl] || LVLC.warn, g = L.featureGroup().addTo(map); hl = g;
  toast('Recherche de la zone…');
  if (c.geo) {
    const fs = await wfs(c.geo.t, 'geom', c.geo.wkt, 'geom', true, c.geo.f || '').catch(() => []);
    fs.forEach(f => f.geometry && L.geoJSON(f.geometry, { interactive: false, style: () => ({ color: col, weight: 4, fillColor: col, fillOpacity: .45 }) }).addTo(g));
  }
  if (c.gj?.coordinates) L.geoJSON(c.gj, { interactive: false, style: () => ({ color: col, weight: 4, fillColor: col, fillOpacity: .3 }) }).addTo(g);
  if (c.pt) L.circleMarker(c.pt, { radius: 9, color: '#fff', weight: 3, fillColor: col, fillOpacity: 1 }).bindTooltip(esc(c.aero?.nom || c.cat), { permanent: true, direction: 'top', offset: [0, -8] }).addTo(g);
  if (hl !== g) return;
  if (!g.getLayers().length) { clearHl(); toast('Zone introuvable sur la carte'); return; }
  $('#info').hidden = true;
  hlView = [map.getCenter(), map.getZoom()];
  map.fitBounds(g.getBounds(), { padding: [40, 40], maxZoom: 16 });
  const b = $('#hlbar'); b.hidden = false; b.style.setProperty('--c', col);
  $('#hl-t').textContent = c.cat + ' – ' + c.title.replace(/^(Zone voisine \(moins de 300 m\)|Ville dans la zone de l’aérodrome) : /, '');
}
// Surlignage automatique des zones à problème autour du point analysé (nature, prise de vue, militaire…),
// avec une étiquette qui dit la problématique. Les zones DGAC (aérodrome, agglo…) sont déjà colorées sur la carte.
const autoLayer = L.layerGroup().addTo(map);
const AUTO_SKIP = /^(Aérodrome|Hélistation|Agglomération|Notification|Restriction DGAC|Carte DGAC|NOTAM|Météo|Servitude)$/;
async function autoHl(a) {
  const list = (a.cons || []).filter(c => (c.geo || c.gj) && c.lvl !== 'ok' && !c.soft && !AUTO_SKIP.test(c.cat));
  for (const c of list) {
    const col = LVLC[c.lvl] || LVLC.warn, g = L.featureGroup();
    if (c.geo) {
      const fs = await wfs(c.geo.t, 'geom', c.geo.wkt, 'geom', true, c.geo.f || '').catch(() => []);
      fs.forEach(f => f.geometry && L.geoJSON(f.geometry, { interactive: false, style: () => ({ color: col, weight: 4, dashArray: '8 6', fillColor: col, fillOpacity: .25 }) }).addTo(g));
    }
    if (c.gj?.coordinates) L.geoJSON(c.gj, { interactive: false, style: () => ({ color: col, weight: 4, dashArray: '8 6', fillColor: col, fillOpacity: .2 }) }).addTo(g);
    if (last !== a) return;
    if (!g.getLayers().length) continue;
    g.addTo(autoLayer);
    // Étiquette au centre de la zone si elle est petite, sinon près du point analysé
    const b = g.getBounds(), small = b.getNorthEast().distanceTo(b.getSouthWest()) < 4000;
    const at = small && b.contains(b.getCenter()) ? b.getCenter() : a.center;
    L.marker(at, { interactive: false, opacity: 0, icon: L.divIcon({ className: '', iconSize: [0, 0] }) })
      .bindTooltip(`<span class="zl-dot" style="background:${col}"></span><b>${esc(c.cat)}</b><br>${esc(c.title)}`, { permanent: true, direction: 'auto', className: 'zone-lbl', offset: [10, 0] }).addTo(autoLayer);
  }
}
$('#hl-back').onclick = () => { clearHl(true); $('#info').hidden = false; };
$('#hl-x').onclick = () => clearHl(true);
function calcHtml(k) {
  const tile = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  return `<div class="ccalc">${tile(k.ref != null ? k.ref + ' m' : '—', `altitude de l’${k.lbl}`)}${tile(k.H === 0 ? 'interdit' : k.H + ' m', 'hauteur de la zone')}${tile(k.sol != null ? k.sol + ' m' : '—', 'altitude de votre point')}</div>
    <div class="cres ${k.hmax === 0 ? 'bad' : 'ok'}"><b>${k.hmax === 0 ? 'Vol interdit' : k.hmax + ' m'}</b><span>${k.hmax === 0 ? 'sans accord de l’' + k.lbl : (k.near ? 'maximum au-dessus du sol si vous entrez dans la zone · sans demande en dessous' : 'maximum au-dessus du sol ici · sans demande en dessous')}</span></div>`;
}
function consHtml(L) {
  const n = { bad: L.filter(x => x.lvl === 'bad').length, warn: L.filter(x => x.lvl === 'warn').length };
  return `<h4>Contraintes et démarches ${n.bad ? `<span class="tag bad">${n.bad} interdiction${n.bad > 1 ? 's' : ''}</span>` : ''}${n.warn ? ` <span class="tag warn">${n.warn} limite${n.warn > 1 ? 's' : ''}</span>` : ''}${!n.bad && !n.warn ? '<span class="tag ok">OK</span>' : ''}</h4>
  <div class="steps cons">${L.map((c, i) => `<div class="step ${c.lvl}${c.geo || c.pt || c.gj || c.cat === 'Météo' ? ' tap' : ''}" data-i="${i}"><small class="cat">${esc(c.cat)}</small><b>${esc(c.title)}</b>${c.calc ? calcHtml(c.calc) : ''}<p>${esc(c.detail)}</p>${c.who ? `<p class="who">À contacter : <b>${esc(c.who)}</b></p>` : ''}${c.link ? `<a class="lnk" href="${esc(c.link)}" target="_blank" rel="noopener">${esc(c.linkTxt || 'Lien')} ›</a>` : ''}${c.geo || c.pt || c.gj ? `<button class="lnk">📍 Voir sur la carte</button>` : c.cat === 'Météo' ? `<button class="lnk">Voir la météo ›</button>` : ''}${c.act === 'demande' ? `<button class="lnk" data-req>Préparer la demande ›</button>` : ''}${c.act === 'notam' ? `<button class="lnk" data-notam>✍️ Remplir SOFIA pas à pas ›</button>` : ''}</div>`).join('')}</div>`;
}
const ft = m => Math.round(m * 3.2808);
function aeroHtml(a) {
  const c = calc(a), ad = concerned(a), pl = a.place, g = a.ground;
  let out = `<h4>Hauteur de vol autorisée ${c ? `<span class="tag ${c.hmax === 0 ? 'bad' : 'ok'}">${c.hmax} m max</span>` : ''}</h4>`;
  if (a.mixed) out += `<p class="small" style="margin:0 0 8px;color:var(--red)">Une partie de la zone est en vol interdit : le calcul ci-dessous vaut pour la partie autorisée.</p>`;
  if (c) {
    out += `<div class="wx hcalc">
      <div><b>${c.H} m</b><span>hauteur de la zone (DGAC)</span></div>
      <div><b>${c.ref != null ? c.ref + ' m' : '—'}</b><span>altitude de l’${c.src || 'aérodrome'}</span></div>
      <div><b>${g ? (g.min === g.max ? g.centre : g.min + '–' + g.max) + ' m' : '—'}</b><span>altitude du sol ${a.kind === 'zone' ? '(zone)' : 'au point'}</span></div>
      <div class="res ${c.hmax === 0 ? 'bad' : 'ok'}"><b>${c.hmax} m</b><span>hauteur max au-dessus du sol${a.kind === 'zone' && c.hmin !== c.hmax ? ` (au point le plus haut · jusqu’à ${c.hmin} m au point le plus bas)` : ''}</span></div>
      <div class="res2"><b>${c.plaf != null ? c.plaf + ' m' : '—'}</b><span>altitude max${c.plaf != null ? ' · ' + ft(c.plaf) + ' ft' : ''}</span></div>
    </div>`;
    if (c.ref != null && g) out += `<p class="small">Calcul : ${c.ref} m (${c.src}) + ${c.H} m = plafond de ${c.plafRef} m d’altitude. Sol à ${g.max} m → ${c.plafRef} − ${g.max} = <b>${c.plafRef - g.max} m</b>${c.plafRef - g.max > 120 ? ', limité à <b>120 m</b> (maximum de la catégorie ouverte)' : ''} au-dessus du sol. Terrain plus haut que la référence : la hauteur diminue ; plus bas : elle augmente.</p>`;
  } else if (a.height === 0) out += `<p class="small">Vol interdit ${a.kind === 'zone' ? 'sur toute la zone' : 'à ce point'} : aucune hauteur autorisée sans dérogation.</p>`;
  else if (a.height === 120) out += `<p class="small">Pas de limite particulière : 120 m maximum au-dessus du sol (catégorie ouverte).</p>`;
  if (ad) out += `<p style="margin:10px 0 0;font-size:14px">Aérodrome concerné : <b>${esc(ad.nom)}</b>${ad.icao ? ` <span class="tag">${esc(ad.icao)}</span>` : ''} — ${fmtKm(ad.km)}${ad.alt != null ? ` · alt. ${Math.round(ad.alt)} m` : ''}</p>`;
  if (pl) out += `<p class="small" style="margin:6px 0 0">Commune : ${esc(pl.commune)} (${esc(pl.dep)} ${esc(pl.depCode)})</p>`;
  return out;
}
function updVerdict(a) { // affine le bandeau avec la hauteur calculée
  const c = calc(a), vd = $('#vd'); if (!c || !vd || last !== a) return;
  if (a.mixed) { vd.innerHTML = `<div class="big">Zone mixte</div><p>Vol interdit sur une partie de la zone · ailleurs ${c.hmax} m max au-dessus du sol${c.ref != null ? ` (${c.H} m comptés depuis l’aérodrome à ${c.ref} m)` : ''}. Redessinez la zone hors de la partie rouge pour voler sans dérogation.</p>`; return; }
  if (a.height === 0 || c.ref == null || c.hmax === c.H) return;
  const v = verdictOf(c.hmax || 0);
  vd.className = 'verdict ' + v.cls;
  vd.innerHTML = `<div class="big">${c.hmax ? c.hmax + ' m max' : 'Vol interdit'}</div><p>Zone à ${c.H} m comptés depuis l’aérodrome (${c.ref} m). Sol à ${c.g.max} m : ${c.hmax > c.H ? 'terrain plus bas, la hauteur augmente' : 'terrain plus haut, la hauteur diminue'} → ${c.hmax} m au-dessus du sol${a.kind === 'zone' ? ' au point le plus haut' : ''}. Pas de demande à faire en restant en dessous.</p>`;
}

/* ---------- Météo (Open-Meteo) + indice Kp (NOAA) ---------- */
const WMO = { 0: 'Ciel clair', 1: 'Peu nuageux', 2: 'Partiellement nuageux', 3: 'Couvert', 45: 'Brouillard', 48: 'Brouillard givrant', 51: 'Bruine', 53: 'Bruine', 55: 'Bruine forte', 61: 'Pluie faible', 63: 'Pluie', 65: 'Pluie forte', 71: 'Neige', 73: 'Neige', 75: 'Neige forte', 80: 'Averses', 81: 'Averses', 82: 'Averses fortes', 95: 'Orage', 96: 'Orage grêle', 99: 'Orage grêle' };
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
// Lever et coucher du soleil (équation solaire, précision ~1 min) pour n'importe quelle date
function sunTimes(ymd, lat, lng) {
  const rad = Math.PI / 180, J = Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10), 12) / 864e5 + 2440587.5;
  const n = Math.round(J - 2451545 + 0.0008), Js = n - lng / 360, M = (357.5291 + 0.98560028 * Js) % 360;
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad), lam = (M + C + 282.9372) % 360;
  const Jt = 2451545 + Js + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * lam * rad), dec = Math.asin(Math.sin(lam * rad) * Math.sin(23.4397 * rad));
  const cw = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(dec)) / (Math.cos(lat * rad) * Math.cos(dec));
  if (cw > 1 || cw < -1) return null;
  const w = Math.acos(cw) / rad / 360, d = j => new Date((j - 2440587.5) * 864e5);
  return { rise: d(Jt - w), set: d(Jt + w) };
}
const wxLvl = (v, g, w120) => g >= 40 || v >= 30 || w120 >= 45 ? 'bad' : g >= 28 || v >= 20 || w120 >= 35 ? 'warn' : 'ok';
const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'], MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const dayLbl = (d, today) => { const dt = new Date(d + 'T12:00'), t0 = new Date(today + 'T12:00'), n = Math.round((dt - t0) / 864e5);
  return n === 0 ? 'Aujourd’hui' : n === 1 ? 'Demain' : `${JOURS[dt.getDay()]} ${dt.getDate()} ${MOIS[dt.getMonth()]}`; };
async function weather(a) {
  const c = a.center, H = 'temperature_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,wind_speed_120m,precipitation_probability,precipitation,visibility,weather_code,cloud_cover';
  const p = new URLSearchParams({ latitude: c.lat.toFixed(4), longitude: c.lng.toFixed(4), timezone: 'auto', wind_speed_unit: 'kmh', forecast_days: '16',
    current: 'temperature_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation,cloud_cover,visibility,weather_code', hourly: H, daily: 'sunrise,sunset' });
  const el = () => last === a ? $('#r-wx') : null;
  try {
    const [r, kp] = await Promise.all([fetch('https://api.open-meteo.com/v1/forecast?' + p).then(x => x.json()), kpIndex()]);
    if (!el() || !r.current || !r.hourly) throw 0;
    a.wxData = { r, kp };
    const w = store.get('wxWhen', null); // créneau choisi précédemment, gardé s'il est encore à venir
    a.wxSel = w && r.hourly.time.includes(w) && w >= r.current.time.slice(0, 13) ? w : null;
    el().onclick = e => {
      const h = e.target.closest('[data-h]'); if (h) return setWx(a, h.dataset.h);
      if (e.target.closest('[data-now]')) setWx(a, null);
    };
    el().onchange = e => { if (e.target.id === 'wx-day') { const d = e.target.value, hr = (a.wxSel || r.current.time).slice(11, 13); setWx(a, d === r.current.time.slice(0, 10) && !a.wxSel ? null : `${d}T${+hr < 7 || +hr > 20 ? '10' : hr}:00`); } };
    renderWx(a);
  } catch { if (el()) el().innerHTML = '<h4>Météo au point</h4><p class="small">Météo indisponible pour le moment.</p>'; }
}
function setWx(a, t) { a.wxSel = t; store.set('wxWhen', t); renderWx(a); }
function renderWx(a) {
  const el = last === a ? $('#r-wx') : null; if (!el || !a.wxData) return;
  const { r, kp } = a.wxData, hr = r.hourly, cur = r.current, today = cur.time.slice(0, 10);
  const nowI = Math.max(0, hr.time.findIndex(t => t >= cur.time.slice(0, 13)));
  const sel = a.wxSel, i = sel ? hr.time.indexOf(sel) : nowI, day = (sel || cur.time).slice(0, 10);
  const pick = k => hr[k]?.[i];
  const v10 = sel ? pick('wind_speed_10m') : cur.wind_speed_10m, g = sel ? pick('wind_gusts_10m') : cur.wind_gusts_10m, w120 = pick('wind_speed_120m');
  const dir = sel ? pick('wind_direction_10m') : cur.wind_direction_10m, temp = sel ? pick('temperature_2m') : cur.temperature_2m, code = sel ? pick('weather_code') : cur.weather_code;
  const vis = sel ? pick('visibility') : cur.visibility, pp = pick('precipitation_probability'), cloud = sel ? pick('cloud_cover') : cur.cloud_cover;
  const lvl = wxLvl(v10, g, w120), t = x => x ? x.slice(11, 16) : '—';
  const di = r.daily.time.indexOf(day), sr = r.daily.sunrise[di], ss = r.daily.sunset[di];
  // Heures de vol réglementaires : de 30 min avant le lever à 30 min après le coucher du soleil
  const mn = x => x ? +x.slice(11, 13) * 60 + +x.slice(14, 16) : null, hm = m => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
  const v0 = sr ? mn(sr) - 30 : 0, v1 = ss ? mn(ss) + 30 : 1440;
  const curMin = sel ? +sel.slice(11, 13) * 60 : mn(cur.time), nuit = curMin < v0 || curMin >= v1;
  // Frise de la journée : une barre par heure, de 6 h à 21 h
  const hours = hr.time.map((x, k) => ({ x, k })).filter(o => o.x.startsWith(day) && +o.x.slice(11, 13) >= 6 && +o.x.slice(11, 13) <= 21);
  const L = hours.map(o => ({ ...o, l: wxLvl(hr.wind_speed_10m[o.k], hr.wind_gusts_10m[o.k], hr.wind_speed_120m?.[o.k]), g: hr.wind_gusts_10m[o.k], past: o.k < nowI, day: (+o.x.slice(11, 13) + 1) * 60 > v0 && +o.x.slice(11, 13) * 60 < v1 }));
  const maxG = Math.max(45, ...L.map(o => o.g || 0));
  // Meilleur créneau : plus longue suite d'heures vertes, de jour et à venir
  let best = null, run = null;
  for (const o of L) { if (o.l === 'ok' && o.day && !o.past) { run = run ? { ...run, b: o } : { a: o, b: o }; if (!best || run.b.k - run.a.k > best.b.k - best.a.k) best = run; } else run = null; }
  const H2 = x => +x.slice(11, 13) + ' h';
  const whenTxt = sel ? `${dayLbl(day, today)} à ${+sel.slice(11, 13)} h` : 'Maintenant';
  const days = r.daily.time.map(d => `<option value="${d}"${d === day ? ' selected' : ''}>${dayLbl(d, today)}${d > r.daily.time[6] ? ' (indicatif)' : ''}</option>`).join('');
  el.innerHTML = `<h4>Météo <span class="tag ${lvl}">${lvl === 'ok' ? 'Vent faible' : lvl === 'warn' ? 'Vent soutenu' : 'Vent fort'}</span></h4>
    <div class="wxwhen"><button class="btn ${sel ? 'ghost' : ''}" data-now>Maintenant</button><select id="wx-day" aria-label="Jour du vol">${days}</select></div>
    <div class="frise" role="list" aria-label="Vent heure par heure">${L.map(o => `<button data-h="${o.x}" class="f-${o.l}${o.k === i ? ' on' : ''}${o.past ? ' past' : ''}${o.day ? '' : ' nuit'}" aria-label="${H2(o.x)} : rafales ${Math.round(o.g)} km/h"><i style="height:${Math.max(12, Math.round(o.g / maxG * 100))}%"></i><span>${+o.x.slice(11, 13)}</span></button>`).join('')}</div>
    <p class="small" style="margin:4px 0 8px">${best ? `Créneau le plus calme : <b>${H2(best.a.x)} – ${+best.b.x.slice(11, 13) + 1} h</b>. ` : L.some(o => !o.past) ? '<b>Aucun créneau à vent faible ce jour-là.</b> ' : ''}Vol autorisé ${sr && ss ? `de <b>${hm(v0)}</b> à <b>${hm(v1)}</b>` : 'de jour'} (hachuré : hors heures de vol). Touchez une heure pour le détail.</p>
    <p class="wxsel">${whenTxt}${nuit ? ' <span class="tag bad">hors heures de vol</span>' : ''}</p>
    <div class="wx">
      <div><b>${Math.round(v10)} km/h</b><span>vent ${DIRS[Math.round(dir / 45) % 8]} (10 m)</span></div>
      <div><b>${Math.round(g)} km/h</b><span>rafales</span></div>
      <div><b>${w120 != null ? Math.round(w120) + ' km/h' : '—'}</b><span>vent à 120 m</span></div>
      <div><b>${Math.round(temp)} °C</b><span>${esc(WMO[code] || '')}</span></div>
      <div><b>${pp != null ? pp + ' %' : '—'}</b><span>risque pluie</span></div>
      <div><b>${vis != null ? (vis >= 10000 ? '>10 km' : (vis / 1000).toFixed(1) + ' km') : '—'}</b><span>visibilité</span></div>
      <div><b>${sr ? hm(v0) : '—'}</b><span>début des vols (lever ${t(sr)} − 30 min)</span></div>
      <div><b>${ss ? hm(v1) : '—'}</b><span>fin des vols (coucher ${t(ss)} + 30 min)</span></div>
      <div><b>${!sel && kp != null ? 'Kp ' + kp : '—'}</b><span>${sel ? 'Kp : à voir le jour même' : 'activité géomagn.' + (kp >= 5 ? ' ⚠' : '')}</span></div>
    </div><p class="small">Prévision Open-Meteo, couverture nuageuse ${cloud ?? '—'} %. ${day > r.daily.time[6] ? 'Au-delà de 7 jours, la prévision est indicative : revérifiez la veille. ' : ''}Kp ≥ 5 : GPS moins fiable.</p>`;
  a.wx = { vent: Math.round(v10), rafales: Math.round(g), quand: sel || null };
  el.classList.remove('lvl-bad', 'lvl-warn', 'lvl-ok'); el.classList.add('lvl-' + lvl);
  const vs = `vent ${Math.round(v10)} km/h, rafales ${Math.round(g)} km/h${w120 != null ? `, ${Math.round(w120)} km/h à 120 m` : ''}`;
  if (nuit) { a.wxC = { lvl: 'bad', cat: 'Météo', title: `${whenTxt} : hors des heures de vol`, detail: `Ce jour-là, le vol est possible de ${hm(v0)} à ${hm(v1)} (30 min avant le lever du soleil jusqu’à 30 min après son coucher).${best ? ` Créneau calme : ${H2(best.a.x)} – ${+best.b.x.slice(11, 13) + 1} h.` : ''}` }; renderCons(a); return; }
  a.wxC = { lvl, cat: 'Météo', title: `${whenTxt} : ${lvl === 'bad' ? 'vent trop fort' : lvl === 'warn' ? 'rafales importantes' : 'vent faible'} – ${vs}`,
    detail: (lvl === 'bad' ? 'Vol déconseillé : au-delà de ~38 km/h, la plupart des drones C0/C1 ne tiennent plus leur position et peinent à revenir face au vent.' : lvl === 'warn' ? 'Vol possible avec prudence : gardez le drone près de vous, surveillez la batterie (le retour face au vent consomme plus) et évitez de monter haut.' : 'Conditions de vent favorables.') + (best && lvl !== 'ok' ? ` Créneau plus calme ce jour-là : ${H2(best.a.x)} – ${+best.b.x.slice(11, 13) + 1} h.` : '') };
  renderCons(a);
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
  if (pin) { map.removeLayer(pin); pin = null; } if (poly) { map.removeLayer(poly); poly = null; } autoLayer.clearLayers();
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
function snap(a) {
  return { dgacNear: a.dgacNear || null, kind: a.kind, center: [a.center.lat, a.center.lng], ring: a.ring || null, area: a.area || 0, height: a.height ?? null,
    nature: a.nature || [], natureFull: a.natureFull || [], other: a.other || [], wx: a.wx || null, dgac: a.dgac || null,
    zipva: a.zipva || [], psa: a.psa || [], aero: a.aero || [], ground: a.ground || null, place: a.place || null,
    hmax: a.hmax ?? null, plaf: a.plaf ?? null, aeroRef: a.aeroRef || null, refAlt: a.refAlt ?? null, H: a.H ?? null, dgacF: a.dgacF || null, cons: a.cons || null };
}
function saveMission(a, quiet) {
  const name = (a.place?.commune ? a.place.commune + ' – ' : '') + (a.kind === 'zone' ? 'zone' : 'point') + ' du ' + new Date().toLocaleDateString('fr-FR');
  const m = { id: Date.now(), name, date: new Date().toISOString(), ...snap(a) };
  a.saved = m.id; missions.unshift(m);
  store.set('missions', missions); renderMissions(); if (!quiet) toast('Mission enregistrée dans l’onglet Missions');
  return m;
}
function updateMission(a) {
  const m = missions.find(x => x.id === a.saved); if (!m) return;
  Object.assign(m, snap(a)); store.set('missions', missions); renderMissions(); window.CDReq?.refresh(m.id);
}
function colorOf(h) { return h === 0 ? 'var(--red)' : h == null ? 'var(--mute)' : h < 120 ? 'var(--orange)' : 'var(--green)'; }
function renderPreZone() {
  const el = $('#pre-zone'); if (!el) return; const m = missions[0];
  if (!m) { el.innerHTML = '<div class="card"><h4>Zone de vol</h4><p class="small">Analysez un point ou tracez une zone sur la carte et enregistrez-la : sa hauteur autorisée s’affichera ici.</p></div>'; return; }
  const H = m.H ?? (m.height > 0 && m.height < 120 ? m.height : null), ad = m.aeroRef, g = m.ground;
  el.innerHTML = `<div class="card"><h4>${esc(m.name)} <span class="tag ${m.hmax === 0 || (m.hmax == null && m.height === 0) ? 'bad' : (m.hmax ?? m.height) < 120 ? 'warn' : 'ok'}">${m.hmax ?? m.height ?? '?'} m max</span></h4>
    <div class="wx hcalc"><div><b>${H != null ? H + ' m' : m.height === 120 ? '120 m' : '—'}</b><span>hauteur de la zone</span></div><div><b>${m.refAlt != null ? m.refAlt + ' m' : '—'}</b><span>altitude aérodrome</span></div><div><b>${g ? (g.min === g.max ? g.centre : g.min + '–' + g.max) + ' m' : '—'}</b><span>altitude du sol</span></div>
    <div class="res"><b>${m.hmax ?? m.height ?? '—'} m</b><span>hauteur max au-dessus du sol</span></div><div class="res2"><b>${m.plaf != null ? m.plaf + ' m' : '—'}</b><span>altitude max${m.plaf != null ? ' · ' + ft(m.plaf) + ' ft' : ''}</span></div></div>
    ${ad ? `<p class="small" style="margin-top:8px">Aérodrome concerné : ${esc(ad.nom)}${ad.icao ? ' (' + esc(ad.icao) + ')' : ''} — ${fmtKm(ad.km)}</p>` : ''}</div>`;
}
function renderMissions() { renderPreZone();
  const el = $('#missions');
  if (!missions.length) { el.innerHTML = '<div class="empty">Aucune mission. Analysez un point ou tracez une zone sur la carte, puis « Enregistrer la mission ».</div>'; return; }
  el.innerHTML = missions.map(m => `<div class="mis" data-id="${m.id}"><span class="dot" style="background:${colorOf(m.height)}"></span>
    <div><b contenteditable="true" spellcheck="false" data-rename="${m.id}">${esc(m.name)}</b><small>${new Date(m.date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · ${m.height == null ? '?' : m.height === 0 && !m.hmax ? 'Vol interdit' : (m.hmax ?? m.height) + ' m max'}${m.nature.length ? ' · ' + m.nature.length + ' zone(s) naturelle(s)' : ''}</small></div>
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
  ['Zone de vol', ['Hauteur max vérifiée sur la carte (onglet Carte)', 'Pas de zone interdite à la prise de vue (si photo/vidéo)', 'Zones naturelles et arrêtés préfectoraux vérifiés', 'NOTAM et zones temporaires consultés la veille et le jour du vol (SOFIA Briefing)', 'Notification préalable faite si requise', 'Accord du propriétaire du terrain']],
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

/* ---------- Onglet NOTAM ---------- */
let notamA = null;
async function renderNotam() {
  const el = $('#notam');
  // Zone : le dernier point analysé, sinon le centre de la carte
  const src = last || { center: map.getCenter() }, key = src.center.lat.toFixed(4) + ',' + src.center.lng.toFixed(4);
  if (!notamA || notamA.key !== key) {
    notamA = { key, center: src.center, wxSel: src.wxSel, aero: src.aero, place: src.place, hmax: src.hmax, height: src.height, fromLast: !!last };
    el.innerHTML = '<p class="small">Recherche des aérodromes proches…</p>';
    if (!notamA.aero) notamA.aero = await aerodromes(notamA).catch(() => []);
    if (!notamA.place) notamA.place = await place(notamA).catch(() => null);
  }
  const a = notamA, ad = (a.aero || []).filter(x => x.icao).slice(0, 3);
  const chk = store.get('notamChk', null), day = store.get('notamDay', (a.wxSel || '').slice(0, 10) || new Date().toISOString().slice(0, 10));
  const hr = store.get('notamHr', '10:00');
  a.wxSel = day + 'T12:00';
  // Heure de départ en UTC (format SOFIA : HHMM), calculée depuis l'heure française du jour choisi
  const utc = (() => { const d = new Date(`${day}T${hr}:00`); return isNaN(d) ? '' : String(d.getUTCHours()).padStart(2, '0') + String(d.getUTCMinutes()).padStart(2, '0'); })();
  const dmy = day.split('-').reverse().join('/');
  // Cases du formulaire SOFIA, dans l'ordre où elles apparaissent sur le site
  const F = [
    { lbl: 'Choisissez votre type de vol', val: 'Local', how: 'Touchez le bouton « Local »', copy: false },
    { lbl: 'Date', val: dmy, how: 'Choisissez cette date' },
    { lbl: 'Heure de départ (UTC)', val: utc, how: `Votre heure : ${hr} (heure française) → ${utc.slice(0, 2)} h ${utc.slice(2)} UTC` },
    ad[0] ? { lbl: 'Aérodrome de départ/destination', val: ad[0].icao, how: `${ad[0].nom.replace(/^A[ée]rodrome (de |d')?/i, '')} · ${fmtKm(ad[0].km)} — le code seul, 4 lettres` } : null,
    ...ad.slice(1).map(x => ({ lbl: 'Aérodromes de dégagement ou survolés', val: x.icao, how: `« + Ajouter un Aérodrome », puis collez · ${x.nom.replace(/^A[ée]rodrome (de |d')?/i, '')} · ${fmtKm(x.km)}` }))
  ].filter(Boolean);
  const done = a.nDone || (a.nDone = new Set());
  const cur = F.findIndex((_, i) => !done.has(i));
  el.innerHTML = `<div class="card"><h4>Votre vol</h4>
      <p style="margin:0 0 4px;font-size:15px"><b>${esc(a.place?.commune || 'Point')}</b>${a.place ? ` (${esc(a.place.depCode)})` : ''} · <small>${a.fromLast ? 'dernier point analysé' : 'centre de la carte'}</small></p>
      <div class="nrow"><label class="field"><span>Date du vol</span><input type="date" id="n-day" value="${day}"></label>
      <label class="field"><span>Heure de décollage</span><input type="time" id="n-hr" value="${hr}"></label></div>
    </div>
    <a class="btn wide nopen" id="n-open" href="https://sofia-briefing.aviation-civile.gouv.fr/sofia/pages/prepavol.html" target="_blank" rel="noopener">1. Ouvrir SOFIA ›</a>
    <div id="n-pipbox" class="pipbox" ${pipOk() && matchMedia('(pointer: coarse)').matches ? '' : 'hidden'}></div>
    <button class="btn ghost wide" id="n-pip" ${pipOk() && matchMedia('(pointer: coarse)').matches ? '' : 'hidden'}>📌 Garder ces infos en petit par-dessus SOFIA</button>
    <h4 class="nh">2. Remplissez SOFIA case par case</h4>
    <p class="small" style="margin-top:0">La case qui clignote est la prochaine à remplir. Touchez-la pour copier, puis collez dans SOFIA dans la case du même nom.</p>
    ${ad.length ? '' : '<p class="small">Aucun aérodrome avec code OACI à moins de 25 km : dans SOFIA, choisissez « Navigation » et recherchez par position.</p>'}
    <div class="nform">${F.map((f, i) => `<button class="nf${done.has(i) ? ' ok' : ''}${i === cur ? ' go' : ''}" data-f="${i}">
        <span class="nl">${done.has(i) ? '✅' : i + 1}. ${esc(f.lbl)}</span>
        <span class="nv">${esc(f.val)}</span>
        <span class="nhow">${esc(f.how)}</span>
        <span class="nc">${f.copy === false ? (done.has(i) ? 'Fait' : 'Touchez quand c’est fait') : done.has(i) ? 'Copié ✓' : '📋 Copier'}</span></button>`).join('')}</div>
    <div class="nform"><div class="nf nstatic"><span class="nl">Ensuite, plus bas dans SOFIA</span><span class="nv" style="font-size:18px">NOTAM › Trajet</span><span class="nhow">Affiche les NOTAM de votre vol (zones temporaires, manifestations, travaux…). Lisez ceux de votre date et de votre heure.</span></div>
    <div class="nf nstatic"><span class="nl">Puis, dans « Autres »</span><span class="nv" style="font-size:18px">Cartes AZBA</span><span class="nhow">Montre si les zones de vol militaire à très basse altitude (RTBA) sont actives ce jour-là. Si votre secteur est actif : pas de vol.</span></div></div>
    <h4 class="nh">3. Collez ici le résultat de SOFIA</h4>
    <p class="small" style="margin-top:0">Sur la page des NOTAM de SOFIA : Cmd + A (tout sélectionner), Cmd + C (copier), puis collez ci-dessous. Sur téléphone : appui long › Tout sélectionner › Copier.</p>
    <textarea id="n-txt" class="ntxt" placeholder="Collez ici le texte des NOTAM…">${esc(store.get('notamTxt', ''))}</textarea>
    <button class="btn wide" id="n-dec" style="margin-top:8px">Traduire en clair</button>
    <div id="n-out"></div>
    <button class="btn ghost wide" id="n-done">${chk ? `✅ Vérifiés le ${new Date(chk).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · revérifier` : '4. J’ai vérifié les NOTAM'}</button>
    <p class="small">Pour changer de zone : touchez un autre point sur la carte, puis revenez ici.</p><p class="small" style="opacity:.5">Version ${APPV}</p>`;
  el.querySelectorAll('[data-f]').forEach(b => b.onclick = async () => {
    const i = +b.dataset.f, f = F[i];
    if (f.copy !== false) {
      try { await navigator.clipboard.writeText(f.val); toast(`« ${f.val} » copié : collez-le dans « ${f.lbl} »`); }
      catch { prompt('Copiez :', f.val); }
    }
    done.add(i); renderNotam();
  });
  $('#n-day').onchange = e => { store.set('notamDay', e.target.value); a.nDone = null; renderNotam(); };
  $('#n-hr').onchange = e => { store.set('notamHr', e.target.value); done.delete(2); renderNotam(); };
  pipDraw(F, done);
  const box = $('#n-pipbox');
  if (box && !box.hidden && pipC) {
    if (pipNo()) {
      box.innerHTML = `<img alt="Mémo des valeurs à saisir dans SOFIA" src="${pipC.toDataURL('image/png')}"><p class="small">Astuce : faites une capture d’écran de ce mémo (bouton latéral + volume haut) avant d’ouvrir SOFIA, ou enregistrez-le ci-dessous.</p>`;
      $('#n-pip').textContent = '📸 Enregistrer le mémo dans Photos';
      $('#n-pip').onclick = () => pipC.toBlob(async b => {
        const f = new File([b], 'memo-sofia.png', { type: 'image/png' });
        try { if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title: 'Mémo SOFIA' }); else throw 0; }
        catch (e) { if (e?.name !== 'AbortError') toast('Faites plutôt une capture d’écran du mémo'); }
      });
    } else {
      if (pipV.parentNode !== box) box.appendChild(pipV); pipV.play().catch(() => {});
      $('#n-pip').onclick = () => pipOpen(F, done);
    }
  }
  const dec = () => { const t = $('#n-txt').value; store.set('notamTxt', t); if (!t.trim()) return; $('#n-out').innerHTML = window.CDNotam.decode(t, { center: a.center, when: new Date(`${day}T${hr}:00`), dist, fmtKm }); };
  $('#n-dec').onclick = () => { dec(); $('#n-out').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  $('#n-txt').addEventListener('paste', () => setTimeout(dec, 50));
  if ($('#n-txt').value.trim()) dec();
  $('#n-done').onclick = () => { store.set('notamChk', Date.now()); toast('Vérification enregistrée'); renderNotam(); };
}

/* Mini-fenêtre flottante (image dans l'image) avec les valeurs à saisir dans SOFIA :
   elle reste visible par-dessus Safari ou Chrome pendant qu'on remplit le formulaire */
let pipC, pipV;
// iPhone/iPad en appli d'écran d'accueil : iOS refuse la mini-fenêtre (NotSupportedError)
function pipNo() { return navigator.standalone === true || store.get('pipNo', false); }
function pipOk() { const v = document.createElement('video'); return !!(HTMLCanvasElement.prototype.captureStream && (document.pictureInPictureEnabled || v.webkitSupportsPresentationMode)); }
function pipDraw(F, done) {
  if (!pipOk()) return;
  if (!pipC) {
    pipC = document.createElement('canvas'); pipC.width = 640; pipC.height = 360;
    pipV = document.createElement('video'); pipV.muted = true; pipV.playsInline = true; pipV.autoplay = true; pipV.setAttribute('playsinline', '');
    pipV.setAttribute('aria-label', 'Mémo des valeurs à saisir dans SOFIA');
  }
  const x = pipC.getContext('2d'), cur = F.findIndex((_, i) => !done.has(i)), rows = F.slice(0, 6), h = Math.min(56, 300 / rows.length);
  x.fillStyle = '#0f1720'; x.fillRect(0, 0, 640, 360);
  x.fillStyle = '#7cc4ec'; x.font = '600 26px system-ui,sans-serif'; x.fillText('CielDrone › à saisir dans SOFIA', 24, 42);
  rows.forEach((f, i) => {
    const y = 64 + i * h, on = i === cur;
    if (on) { x.fillStyle = 'rgba(255,179,0,.22)'; x.fillRect(12, y, 616, h - 6); }
    x.fillStyle = done.has(i) ? '#6f8291' : on ? '#ffcf4d' : '#e8eef3';
    x.font = `500 ${Math.round(h * .38)}px system-ui,sans-serif`; x.fillText((done.has(i) ? '✓ ' : '') + f.lbl.replace('Choisissez votre type de vol', 'Type de vol').replace(' ou survolés', ''), 24, y + h * .62);
    x.font = `800 ${Math.round(h * .58)}px system-ui,sans-serif`; x.textAlign = 'right'; x.fillText(f.val, 616, y + h * .68); x.textAlign = 'left';
  });
  if (!pipNo()) pipRec();
}
// iPhone : la mini-fenêtre accepte mieux une vraie petite vidéo (enregistrée depuis le dessin) qu'un flux direct
let pipTok = 0;
function pipRec() {
  const tok = ++pipTok, stream = pipC.captureStream(15);
  const mt = ['video/mp4', 'video/webm;codecs=vp8', 'video/webm'].find(t => window.MediaRecorder?.isTypeSupported?.(t));
  if (!mt) { if (!pipV.srcObject) { pipV.srcObject = stream; pipV.play().catch(() => {}); } return; }
  const x = pipC.getContext('2d'), rec = new MediaRecorder(stream, { mimeType: mt }), parts = [];
  let f = 0; const tick = () => { if (rec.state !== 'recording') return; x.fillStyle = f++ % 2 ? '#0f1720' : '#101821'; x.fillRect(636, 356, 4, 4); requestAnimationFrame(tick); };
  rec.ondataavailable = e => e.data.size && parts.push(e.data);
  rec.onstop = () => {
    if (tok !== pipTok) return;
    const url = URL.createObjectURL(new Blob(parts, { type: mt.split(';')[0] })), old = pipV.src, inPip = document.pictureInPictureElement === pipV || pipV.webkitPresentationMode === 'picture-in-picture';
    pipV.srcObject = null; pipV.loop = true; pipV.src = url; pipV.play().catch(() => {});
    if (old?.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(old), 3000);
    if (inPip) pipV.addEventListener('loadeddata', () => pipV.play().catch(() => {}), { once: true });
  };
  rec.start(); tick(); setTimeout(() => rec.state === 'recording' && rec.stop(), 1200);
}
async function pipOpen(F, done) {
  try {
    if (pipV.readyState < 2) throw new Error('pas prête');
    if (pipV.paused) pipV.play().catch(() => {});
    if (pipV.webkitSupportsPresentationMode?.('picture-in-picture')) pipV.webkitSetPresentationMode('picture-in-picture');
    else await pipV.requestPictureInPicture();
    toast('Ouvrez SOFIA : la mini-fenêtre reste visible. Vous pouvez la déplacer ou l’agrandir.');
  } catch (e) {
    if (e.name === 'NotSupportedError') { store.set('pipNo', true); renderNotam(); return toast('Mini-fenêtre impossible sur ce téléphone : utilisez le mémo en image'); }
    toast(e.message === 'pas prête' ? 'Préparation de la mini-fenêtre… réessayez dans 2 secondes' : `Mini-fenêtre refusée par le téléphone (${e.name || e.message}) : faites une capture d’écran de cette page avant d’ouvrir SOFIA`);
  }
}

/* ---------- Onglets ---------- */
function showView(id) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === id));
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === id));
  if (id === 'v-map') setTimeout(() => map.invalidateSize(), 30);
  if (id === 'v-notam') renderNotam();
}
document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) showView(b.dataset.v); });
const HASH = { carte: 'v-map', prevol: 'v-pre', demande: 'v-req', missions: 'v-mis', notam: 'v-notam' };
// Lien personnel « #profil=… » : importe le profil sur cet appareil. Le fragment d'URL n'est jamais envoyé au serveur, rien n'est publié.
function importProfil(h) {
  const b = h.slice(h.indexOf('#profil=') + 8).trim().replace(/-/g, '+').replace(/_/g, '/');
  const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b), c => c.charCodeAt(0))));
  store.set('profil', { ...store.get('profil', {}), ...j }); return j;
}
window.CDImport = importProfil;
if (location.hash.startsWith('#profil=')) {
  try {
    importProfil(location.hash);
    history.replaceState(null, '', location.pathname + '#demande');
    setTimeout(() => toast('Profil enregistré sur cet appareil'), 600);
  } catch { setTimeout(() => toast('Lien de profil illisible'), 600); }
}
setTimeout(() => { if (location.hash === '#ici') { showView('v-map'); $('#b-locate').click(); return; } const v = HASH[location.hash.slice(1)]; if (v) { showView(v); if (v === 'v-req') document.querySelector('.tabs [data-v="v-req"]').click(); } }, 0);

renderCheck(); renderMissions(); renderLayers();
window.CD = { sunTimes, calc, concerned, constraints, refOf, esc, store, toast, showView, fmtArea, fmtKm, heightOf, refAlt, ceiling, missions: () => missions, saveMissions: () => store.set('missions', missions) };
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // Nouvelle version publiée : on recharge une fois pour l'appliquer tout de suite
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !window.__cdReload) { window.__cdReload = 1; location.reload(); } });
  navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => {});
}
})();
