/* CielDrone — assistant de demande d'autorisation (préfecture, DSAC/aérodrome, gestionnaire d'espace naturel) */
(() => {
'use strict';
const CD = window.CD; if (!CD) return;
const { esc, store, toast } = CD;
const $ = s => document.querySelector(s);

/* ---------- Champs ---------- */
const PROFIL = [
  ['Pilote et exploitant', [
    ['nom', 'Nom et prénom'], ['societe', 'Société / statut (facultatif)'], ['adresse', 'Adresse postale', 'textarea'],
    ['tel', 'Téléphone', 'tel'], ['email', 'E-mail', 'email'], ['exploitant', 'N° d’exploitant UAS (FRA…)'],
    ['certs', 'Formations', 'checks', ['A1/A3 (formation en ligne)', 'A2 (certificat d’aptitude)', 'STS-01', 'STS-02', 'Brevet de télépilote (ex-scénarios nationaux)']],
    ['certnum', 'N° des attestations / certificats']]],
  ['Drone', [
    ['modele', 'Marque et modèle'], ['classe', 'Classe', 'select', ['C0', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'Sans marquage de classe']],
    ['masse', 'Masse au décollage (g)', 'number'], ['serie', 'N° de série'], ['enreg', 'N° d’enregistrement AlphaTango (si > 800 g)'],
    ['signal', 'Signalement électronique / Remote ID', 'select', ['Oui', 'Non', 'Non requis']], ['assur', 'Assurance (compagnie et n° de contrat)']]]
];
const VOL = [
  ['d1', 'Date du vol (ou début)', 'date'], ['d2', 'Date de fin (si plusieurs jours)', 'date'],
  ['h1', 'Heure de début', 'time'], ['h2', 'Heure de fin', 'time'],
  ['hauteur', 'Hauteur max demandée (m / sol)', 'number'],
  ['cat', 'Catégorie / scénario', 'select', ['Ouverte A1', 'Ouverte A2', 'Ouverte A3', 'Spécifique STS-01', 'Spécifique STS-02', 'Spécifique (autorisation d’exploitation)']],
  ['objet', 'Objet du vol', 'select', ['Prises de vues photo et vidéo', 'Inspection technique', 'Relevé / cartographie', 'Couverture d’un événement', 'Loisir', 'Autre']],
  ['detail', 'Description du vol', 'textarea'], ['client', 'Pour le compte de (client, facultatif)'],
  ['decol', 'Lieu de décollage et accord du propriétaire', 'textarea'],
  ['secu', 'Mesures de sécurité', 'textarea'], ['contact', 'Téléphone joignable pendant le vol', 'tel']
];
const SECU = 'Vol en vue directe uniquement, aucun survol de rassemblement de personnes. Zone de décollage et d’atterrissage balisée, tiers tenus à distance, présence d’un observateur. Retour automatique réglé sous la hauteur autorisée. Vérification des NOTAM et de la météo le jour du vol ; annulation si les conditions ne sont pas réunies.';

let profil = store.get('profil', {});
let cur = null; // mission courante
const vol = () => store.get('vol.' + cur?.id, {});
const setVol = v => store.set('vol.' + cur?.id, v);

function field([k, label, type = 'text', opts], val, scope) {
  const id = `f-${scope}-${k}`, v = val ?? '';
  if (type === 'textarea') return `<label class="field"><span>${label}</span><textarea id="${id}" data-s="${scope}" data-k="${k}" rows="3">${esc(v)}</textarea></label>`;
  if (type === 'select') return `<label class="field"><span>${label}</span><select id="${id}" data-s="${scope}" data-k="${k}"><option value="">—</option>${opts.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
  if (type === 'checks') return `<fieldset class="field checks"><legend>${label}</legend>${opts.map(o => `<label><input type="checkbox" data-s="${scope}" data-k="${k}" value="${esc(o)}" ${(v || []).includes(o) ? 'checked' : ''}><span>${esc(o)}</span></label>`).join('')}</fieldset>`;
  return `<label class="field"><span>${label}</span><input id="${id}" type="${type}" data-s="${scope}" data-k="${k}" value="${esc(v)}" ${type === 'number' ? 'inputmode="numeric"' : ''}></label>`;
}

const defH = m => m.hmax > 0 ? m.hmax : m.height > 0 ? Math.min(m.height, 120) : 120;
/* ---------- Format ---------- */
function dms(v, pos, neg) {
  const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60), s = ((a - d) * 3600 - m * 60).toFixed(1);
  return `${d}°${String(m).padStart(2, '0')}'${s.padStart(4, '0')}" ${v >= 0 ? pos : neg}`;
}
const ll = (lat, lng) => `${dms(lat, 'N', 'S')}, ${dms(lng, 'E', 'O')} (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
const fdate = s => s ? new Date(s + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '[date]';
const today = () => new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const CAP = ['au nord', 'au nord-est', 'à l’est', 'au sud-est', 'au sud', 'au sud-ouest', 'à l’ouest', 'au nord-ouest'];
const rems = m => (m.dgac?.remarks || []).map(x => x.trim().replace(/\.$/, '')).join('. ') + ((m.dgac?.remarks || []).length ? '.' : '');
const near = m => m.aeroRef || (m.height != null && m.height < 120 ? (m.aero || []).find(x => x.nature !== 'Héliport' && x.km <= 10) : null);
const geoLink = m => `https://www.geoportail.gouv.fr/carte?c=${m.center[1].toFixed(5)},${m.center[0].toFixed(5)}&z=16&l0=ORTHOIMAGERY.ORTHOPHOTOS::GEOPORTAIL:OGC:WMTS(1)&l1=TRANSPORTS.DRONES.RESTRICTIONS::GEOPORTAIL:OGC:WMTS(0.7)&permalink=yes`;

/* ---------- Démarches à prévoir ---------- */
function steps(m) {
  const r = m.dgac?.remarks || [], lim = m.dgac?.limits || [], txt = r.join(' ').toLowerCase(), out = [];
  const ad = near(m), h = m.height;
  const aeroZone = /a[ée]rodrome|h[ée]liport|piste/.test(txt) || (h != null && h < 120 && ad && ad.km < 15);
  if (!m.dgac) out.push(['warn', 'Données DGAC manquantes', 'Relancez l’analyse de la zone depuis l’onglet Missions (bouton « Voir ») pour compléter la demande.']);
  if (m.cons) m.cons.filter(c => c.lvl !== 'ok').forEach(c => out.push([c.lvl, `${c.cat} – ${c.title}`, c.detail + (c.who ? ` À contacter : ${c.who}.` : '') + (c.cat === 'Agglomération' || ((c.cat === 'Aérodrome' || c.cat === 'Hélistation') && c.lvl === 'bad') ? ' Courrier prêt ci-dessous.' : '')]));
  else {
  if (aeroZone && h != null && h < 120)
      out.push(['bad', `Accord aéronautique${ad ? ` – ${ad.nom}${ad.icao ? ' (' + ad.icao + ')' : ''}` : ''}`, `La carte DGAC limite le vol (${lim.join(' ; ') || 'restriction'}). Pour voler au-delà, il faut l’accord de la DSAC interrégionale compétente, qui coordonne avec le contrôle ou l’exploitant de l’aérodrome. Prévoyez plusieurs semaines de délai. Courrier prêt ci-dessous.`]);
    if (/agglom/.test(txt))
      out.push(['bad', `Préfecture ${m.place?.dep ? '– ' + m.place.dep : ''}`, 'Le survol de l’espace public en agglomération est interdit en catégorie ouverte, sauf dans les conditions de l’arrêté « espace ». Selon le scénario, la démarche passe par une déclaration préalable sur AlphaTango ou par une demande écrite à la préfecture (cabinet du préfet / SIDPC). Confirmez la procédure auprès de la préfecture. Courrier prêt ci-dessous.']);
    else if (h === 0) out.push(['bad', 'Autorisation préalable', 'Zone où le vol est interdit : une autorisation est nécessaire. Le courrier à la préfecture et la demande d’accord aéronautique sont prêts ci-dessous.']);
  }
  if (/agglom/.test(txt)) { const pv = window.CDCerfa?.preavis(vol()); out.push(['warn', 'Cerfa 15476*04 à envoyer à la préfecture', pv ? (pv.late ? 'Le préavis de 10 jours ouvrés est dépassé pour la date choisie.' : `Au plus tard le ${window.CDCerfa.fr(pv.dl)} (10 jours ouvrés pleins avant le vol, hors week-ends et jours fériés). Il est prérempli plus bas.`) : 'Préavis de 10 jours ouvrés pleins. Indiquez la date du vol : le formulaire est prérempli plus bas.']); }
  if (!m.cons && /notification/.test(txt)) out.push(['warn', 'Notification préalable sur AlphaTango', 'Obligatoire pour les drones de plus de 900 g dans cette zone, sans préjudice des autres règles.']);
  if (!m.cons) (m.zipva || []).forEach(z => out.push(['bad', 'Prise de vue aérienne interdite', `${z.site || 'Zone interdite à la prise de vue'}${z.ministere ? ' – autorité : ' + z.ministere : ''}. Aucune photo ni vidéo sans autorisation de cette autorité.`]));
  if (!m.cons) (m.natureFull || []).forEach(n => out.push(['warn', `${n.type} – ${n.nom}`, `Vérifiez la réglementation de l’espace et sollicitez l’avis du gestionnaire${n.gest ? ' (' + n.gest + ')' : ''}. Courrier prêt ci-dessous.`]));
  const v0 = vol(), c = m.center;
  if (v0.d1 && c && window.CD.sunTimes) {
    const st = CD.sunTimes(v0.d1, c[0], c[1]);
    if (st) {
      const a0 = new Date(st.rise - 18e5), a1 = new Date(+st.set + 18e5), hh = d => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).replace(':', ' h ');
      const mn = d => { const [h, mi] = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).split(':'); return +h * 60 + +mi; }, tm = x => x ? +x.slice(0, 2) * 60 + +x.slice(3, 5) : null;
      const h1 = tm(v0.h1), h2 = tm(v0.h2), out1 = (h1 != null && h1 < mn(a0)) || (h2 != null && h2 > mn(a1)) || (h1 != null && h1 > mn(a1));
      out.push([out1 ? 'bad' : 'ok', out1 ? 'Horaires hors des heures de vol' : 'Heures de vol ce jour-là', `Le ${new Date(v0.d1 + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}, le vol est autorisé de ${hh(a0)} à ${hh(a1)} (30 min avant le lever du soleil, ${hh(st.rise)}, jusqu’à 30 min après son coucher, ${hh(st.set)}).${out1 ? ' Modifiez les heures de début et de fin.' : ''}`]);
    }
  }
  out.push(['ok', 'Accord du propriétaire', 'Obtenez l’accord écrit du propriétaire du terrain de décollage et d’atterrissage.']);
  out.push(['ok', 'NOTAM et SUP AIP', 'Consultez-les la veille et le jour du vol (site du SIA) : des zones temporaires peuvent s’ajouter.']);
  if (profil.classe === 'C1') out.push(['ok', 'Votre drone C1', 'Il permet la sous-catégorie A1 : survol ponctuel de personnes isolées accepté, jamais de rassemblements.']);
  return out;
}

/* ---------- Courriers ---------- */
function blocks(m, v) {
  const p = profil, ad = near(m), g = m.ground, h = +v.hauteur || defH(m);
  const altMax = g ? g.max + h : null;
  const dates = v.d2 && v.d2 !== v.d1 ? `du ${fdate(v.d1)} au ${fdate(v.d2)}` : `le ${fdate(v.d1)}`;
  const heures = `de ${v.h1 || '[heure]'} à ${v.h2 || '[heure]'}`;
  const lieu = m.place ? `${m.place.commune} (${m.place.depCode})` : '[commune]';
  const pts = m.ring ? m.ring.slice(0, -1) : [[m.center[1], m.center[0]]];
  const exp = [p.nom || '[Nom Prénom]', p.societe, ...(p.adresse || '[Adresse]').split('\n'), [p.tel, p.email].filter(Boolean).join(' – '), p.exploitant ? 'N° d’exploitant UAS : ' + p.exploitant : ''].filter(Boolean).join('\n');
  const pilote = `1. Télépilote et exploitant
- ${p.nom || '[Nom Prénom]'}${p.societe ? ', ' + p.societe : ''}
- N° d’exploitant UAS : ${p.exploitant || '[FRA…]'}
- Formations : ${(p.certs || []).join(', ') || '[formations]'}${p.certnum ? ' (n° ' + p.certnum + ')' : ''}

2. Aéronef
- Drone : ${p.modele || '[modèle]'}, classe ${p.classe || '[classe]'}, masse ${p.masse ? p.masse + ' g' : '[masse]'}, n° de série ${p.serie || '[n° de série]'}
- Enregistrement : ${p.enreg || 'non requis / [n°]'} ; signalement électronique : ${p.signal || '[oui/non]'}
- Assurance : ${p.assur || '[compagnie et n° de contrat]'}`;
  const volTxt = `3. Vol envisagé
- Date(s) : ${dates}, ${heures}
- Catégorie / scénario : ${v.cat || '[catégorie]'}
- Objet : ${v.objet || '[objet]'}${v.client ? ', pour le compte de ' + v.client : ''}${v.detail ? '\n- Description : ' + v.detail : ''}
- Hauteur maximale : ${h} m au-dessus du sol${altMax ? ` (altitude maximale ≈ ${altMax} m, soit ${Math.round(altMax * 3.2808)} ft AMSL)` : ''}
- Zone : ${m.kind === 'zone' ? `polygone de ${CD.fmtArea(m.area)}, centre ${ll(m.center[0], m.center[1])}` : ll(m.center[0], m.center[1])} – voir annexe
${ad ? `- Position par rapport à ${ad.nom}${ad.icao ? ' (' + ad.icao + ')' : ''} : ${CD.fmtKm(ad.km)} ${CAP[Math.round(ad.cap / 45) % 8]} (${ad.cap}°) du terrain` : ''}
- Décollage : ${v.decol || '[lieu de décollage, accord du propriétaire]'}

4. Mesures de sécurité
${v.secu || SECU}
- Contact pendant le vol : ${v.contact || p.tel || '[téléphone]'}`;
  const annexe = `ANNEXE – Zone de vol
Coordonnées (WGS 84) :
${pts.map((c, i) => `  ${m.kind === 'zone' ? 'P' + (i + 1) : 'Point'} : ${ll(c[1], c[0])}`).join('\n')}
${m.kind === 'zone' ? 'Surface : ' + CD.fmtArea(m.area) + '\n' : ''}${g ? `Altitude du sol : ${g.min === g.max ? g.centre + ' m' : g.min + ' à ' + g.max + ' m'} (IGN RGE ALTI)\n` : ''}Carte DGAC des restrictions drones : ${(m.dgac?.limits || []).join(' ; ') || 'aucune restriction particulière'}
${(m.dgac?.remarks || []).map(x => '  ' + x).join('\n')}
${near(m) ? `Aérodrome concerné : ${near(m).nom}${near(m).icao ? ' (' + near(m).icao + ')' : ''} à ${CD.fmtKm(near(m).km)}${near(m).alt != null ? ', alt. ' + Math.round(near(m).alt) + ' m' : ''}\n` : ''}${m.H != null && m.refAlt != null ? `Hauteur de la zone : ${m.H} m (altitude de référence de l’aérodrome : ${m.refAlt} m) – hauteur max retenue au-dessus du sol : ${m.hmax} m, altitude max ${m.plaf} m (${Math.round(m.plaf * 3.2808)} ft)\n` : ''}${(m.natureFull || []).length ? 'Espaces naturels : ' + m.natureFull.map(n => n.type + ' ' + n.nom).join(' ; ') + '\n' : ''}${(m.zipva || []).length ? 'Zone interdite à la prise de vue : ' + m.zipva.map(z => z.site).join(' ; ') + '\n' : ''}Visualisation : ${geoLink(m)}`;
  return { exp, pilote, volTxt, annexe, dates, heures, lieu, ad, h, altMax };
}

function docs(m, v) {
  const b = blocks(m, v), p = profil, out = [];
  const sign = `\n\n${p.nom || '[Nom Prénom]'}\n\nPièces jointes : attestations de formation, attestation d’assurance, plan de la zone.\n\n${b.annexe}`;
  const pref = m.place?.dep ? `${m.place.dep} (${m.place.depCode})` : '[département]';
  out.push({ id: 'pref', label: 'Préfecture', to: '', subject: `Demande d’autorisation de vol de drone – ${b.lieu} – ${b.dates.replace(/^(le|du) /, '')}`,
    body: `${b.exp}

À l’attention de Madame ou Monsieur le Préfet
Préfecture : ${pref}
Cabinet du préfet – Service interministériel de défense et de protection civiles

Le ${today()}

Objet : demande d’autorisation de vol de drone à ${b.lieu}

Madame, Monsieur le Préfet,

J’ai l’honneur de solliciter l’autorisation d’effectuer des vols de drone à ${b.lieu}, ${b.dates}, ${b.heures}, pour l’objet suivant : ${(v.objet || '[objet]').toLowerCase()}${v.client ? ', pour le compte de ' + v.client : ''}.

La zone concernée est indiquée sur la carte des restrictions de la DGAC : ${(m.dgac?.limits || []).join(' ; ') || '[restriction]'}.${rems(m) ? ' ' + rems(m) : ''}

${b.pilote}

${b.volTxt}
${b.ad && m.height != null && m.height < 120 ? `\nUne demande d’accord est adressée en parallèle à la DSAC pour la coordination avec ${b.ad.nom}.\n` : ''}
Je me tiens à votre disposition pour tout renseignement complémentaire et vous prie d’agréer, Madame, Monsieur le Préfet, l’expression de ma haute considération.${sign}` });

  if (b.ad && (m.height == null || m.height < 120))
    out.push({ id: 'dsac', label: 'DSAC / aérodrome', to: '', subject: `Demande d’accord – vol de drone à proximité de ${b.ad.nom}${b.ad.icao ? ' (' + b.ad.icao + ')' : ''} – ${b.lieu}`,
      body: `${b.exp}

À l’attention de la Direction de la sécurité de l’aviation civile interrégionale
Copie : service de la navigation aérienne / exploitant de ${b.ad.nom}${b.ad.icao ? ' (' + b.ad.icao + ')' : ''}

Le ${today()}

Objet : demande d’accord pour un vol de drone à proximité de ${b.ad.nom}

Madame, Monsieur,

Je sollicite votre accord pour effectuer un vol de drone à ${b.lieu}, ${b.dates}, ${b.heures}, à ${CD.fmtKm(b.ad.km)} ${CAP[Math.round(b.ad.cap / 45) % 8]} de ${b.ad.nom}.

Selon la carte DGAC, la zone est soumise à : ${(m.dgac?.limits || []).join(' ; ') || '[restriction]'}.${rems(m) ? ' ' + rems(m) : ''}
Hauteur maximale demandée : ${b.h} m au-dessus du sol${b.altMax ? `, soit une altitude maximale d’environ ${b.altMax} m (${Math.round(b.altMax * 3.2808)} ft AMSL)` : ''}.

${b.pilote}

${b.volTxt}

Je m’engage à respecter les conditions que vous fixerez, notamment à contacter l’organisme de contrôle avant le décollage et à la fin du vol si nécessaire, et à interrompre le vol immédiatement à sa demande.

Je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.${sign}` });

  (m.natureFull || []).forEach((n, i) => out.push({ id: 'nat' + i, label: n.nom.length > 22 ? n.nom.slice(0, 20) + '…' : n.nom, to: '', subject: `Demande d’avis – vol de drone – ${n.nom}`,
    body: `${b.exp}

À l’attention du gestionnaire de l’espace naturel « ${n.nom} »${n.gest ? '\n' + n.gest : ''}

Le ${today()}

Objet : demande d’avis pour un vol de drone – ${n.type} « ${n.nom} »

Madame, Monsieur,

Je prévois un vol de drone à ${b.lieu}, ${b.dates}, ${b.heures}, dans ou à proximité de l’espace naturel « ${n.nom} » (${n.type}${n.url ? ', ' + n.url : ''}).
Afin de respecter la réglementation de cet espace et la tranquillité de la faune, je sollicite votre avis et les éventuelles conditions à respecter (périodes sensibles, secteurs à éviter, hauteur minimale de survol).

${b.volTxt}

Je vous remercie par avance et vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.${sign}` }));
  return out;
}

/* ---------- Rendu ---------- */
let docId = 'pref', edited = {};
function render() {
  const ms = CD.missions(), el = $('#req');
  if (!ms.length) { el.innerHTML = '<div class="empty">Aucune mission. Sur la carte, analysez un point ou tracez une zone puis touchez « Préparer une demande ».</div>'; return; }
  if (!cur || !ms.find(x => x.id === cur.id)) cur = ms[0];
  const v = { hauteur: defH(cur), secu: SECU, ...vol() };
  const st = steps(cur), ds = docs(cur, v);
  if (!ds.find(d => d.id === docId)) docId = ds[0].id;
  const d = ds.find(x => x.id === docId), key = cur.id + '.' + d.id;
  const tos = store.get('to', {});
  el.innerHTML = `
    <label class="field"><span>Mission</span><select id="r-mis">${ms.map(m => `<option value="${m.id}" ${m.id === cur.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
    ${window.CDCerfa ? window.CDCerfa.delaiHtml(v) : ''}
    <h2 class="h2">Démarches à prévoir</h2>
    <div class="steps">${st.map(([k, t, x]) => `<div class="step ${k}"><b>${esc(t)}</b><p>${esc(x)}</p></div>`).join('')}</div>
    <details class="blk" ${profil.nom ? '' : 'open'}><summary>Pilote, exploitant et drone <small>${profil.nom ? esc(profil.nom) : 'à remplir une seule fois'}</small></summary>
      ${PROFIL.map(([g, fs]) => `<h3>${g}</h3>${fs.map(f => field(f, profil[f[0]], 'p')).join('')}`).join('')}<button class="btn ghost wide" id="p-link" style="margin-top:14px">Copier le lien de mon profil</button><button class="btn ghost wide" id="p-paste" style="margin-top:8px">Coller un lien de profil</button><p class="small">Pour retrouver votre profil sur un autre appareil : ouvrez ce lien dessus. Il contient vos données personnelles, ne le partagez pas.</p></details>
    <details class="blk" open><summary>Vol prévu</summary><div class="grid2">${VOL.map(f => field(f, v[f[0]], 'v')).join('')}</div></details>
    ${window.CDCerfa ? window.CDCerfa.html(cur, v, profil) : ''}
    <h2 class="h2">Courriers</h2>
    <div class="seg">${ds.map(x => `<button data-doc="${x.id}" class="${x.id === docId ? 'on' : ''}">${esc(x.label)}</button>`).join('')}</div>
    <label class="field"><span>Destinataire (e-mail)</span><input id="r-to" type="email" value="${esc(tos[d.id] || '')}" placeholder="adresse du service"></label>
    <label class="field"><span>Objet</span><input id="r-subj" value="${esc(d.subject)}"></label>
    <label class="field"><span>Texte ${edited[key] ? '<small>(modifié)</small>' : ''}</span><textarea id="r-body" rows="18">${esc(edited[key] ?? d.body)}</textarea></label>
    <div class="actions wrap"><button class="btn" id="r-copy">Copier le texte</button><button class="btn ghost" id="r-mail">Envoyer par e-mail</button><button class="btn ghost" id="r-print">Imprimer / PDF</button>${edited[key] ? '<button class="btn ghost" id="r-reset">Annuler mes modifications</button>' : ''}</div>
    <p class="small">Les adresses des services (préfecture, DSAC interrégionale, gestionnaires) figurent sur leurs sites officiels. Relisez et complétez les champs entre crochets avant l’envoi.</p>`;
  bind(d, key); window.CDCerfa?.bind();
}
function bind(d, key) {
  $('#p-paste').onclick = async () => {
    let t = ''; try { t = await navigator.clipboard.readText(); } catch {}
    if (!t.includes('#profil=')) t = prompt('Collez ici le lien de votre profil :') || '';
    if (!t.includes('#profil=')) return toast('Pas de lien de profil');
    try { window.CDImport(t); profil = store.get('profil', {}); render(); toast('Profil enregistré sur cet appareil'); } catch { toast('Lien de profil illisible'); }
  };
  $('#p-link').onclick = async () => {
    const b = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(profil)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const url = location.origin + location.pathname + '#profil=' + b;
    try { await navigator.clipboard.writeText(url); toast('Lien copié'); } catch { prompt('Copiez ce lien :', url); }
  };
  $('#r-mis').onchange = e => { cur = CD.missions().find(m => m.id == e.target.value); render(); };
  $('#req').querySelectorAll('[data-doc]').forEach(b => b.onclick = () => { docId = b.dataset.doc; render(); });
  $('#r-to').oninput = e => { const t = store.get('to', {}); t[d.id] = e.target.value; store.set('to', t); };
  $('#r-body').oninput = e => { edited[key] = e.target.value; store.set('edited', edited); };
  $('#r-reset') && ($('#r-reset').onclick = () => { delete edited[key]; store.set('edited', edited); render(); });
  const body = () => $('#r-body').value, subj = () => $('#r-subj').value;
  $('#r-copy').onclick = async () => { try { await navigator.clipboard.writeText(`Objet : ${subj()}\n\n${body()}`); toast('Texte copié'); } catch { $('#r-body').select(); toast('Sélectionnez puis copiez le texte'); } };
  $('#r-mail').onclick = () => { location.href = `mailto:${encodeURIComponent($('#r-to').value.trim())}?subject=${encodeURIComponent(subj())}&body=${encodeURIComponent(body())}`; };
  $('#r-print').onclick = () => { $('#print').textContent = `Objet : ${subj()}\n\n${body()}`; window.print(); };
}
let saveT;
document.addEventListener('input', e => {
  const t = e.target; if (!t.dataset?.s || !$('#req').contains(t)) return;
  if (t.dataset.s === 'p') {
    if (t.type === 'checkbox') profil[t.dataset.k] = [...document.querySelectorAll(`#req input[data-k="${t.dataset.k}"]:checked`)].map(x => x.value);
    else profil[t.dataset.k] = t.value;
    store.set('profil', profil);
  } else { const v = vol(); v[t.dataset.k] = t.value; setVol(v); }
  clearTimeout(saveT); saveT = setTimeout(/^d[12]$/.test(t.dataset.k) ? render : refreshDocs, 400);
});
function refreshDocs() { // met à jour démarches et courrier sans perdre le focus du formulaire
  if (!cur) return;
  const v = { hauteur: defH(cur), secu: SECU, ...vol() }, ds = docs(cur, v), d = ds.find(x => x.id === docId) || ds[0];
  const key = cur.id + '.' + d.id;
  if (!edited[key]) $('#r-body').value = d.body;
  $('#r-subj').value = d.subject;
  $('#req .steps').innerHTML = steps(cur).map(([k, t, x]) => `<div class="step ${k}"><b>${esc(t)}</b><p>${esc(x)}</p></div>`).join('');
}
edited = store.get('edited', {});

window.CDReq = {
  field, render, cur: () => cur, profil: () => profil, vol: () => ({ hauteur: defH(cur), secu: SECU, ...vol() }), setVol: v => setVol(v),
  openFor(id) { CD.showView('v-req'); cur = CD.missions().find(m => m.id === id) || cur; render(); $('#v-req').scrollTop = 0; },
  refresh(id) { if (cur && cur.id === id && $('#v-req').classList.contains('on') && !document.activeElement?.closest('#req')) render(); }
};
document.querySelector('.tabs [data-v="v-req"]').addEventListener('click', () => render());
})();
