/* CielDrone — Cerfa n° 15476*04 : déclaration préalable au vol en zone peuplée (remplissage automatique du formulaire officiel) */
(() => {
'use strict';
const R = window.CDReq, CD = window.CD; if (!R || !CD) return;
const { esc, toast } = CD;
const $ = s => document.querySelector(s);

/* ---------- Champs propres au Cerfa ---------- */
const ON = ['Oui', 'Non'];
const PERSO = [
  ['civ', 'Civilité', 'select', ['Monsieur', 'Madame']], ['nomf', 'Nom'], ['prenom', 'Prénom'],
  ['naiss', 'Date et lieu de naissance'], ['profession', 'Fonction / profession'], ['siret', 'SIREN / SIRET (si sous-traitant)'],
  ['indep', 'Indépendant', 'select', ON], ['lieuSign', 'Ville de signature (« Fait à »)'],
  ['constructeur', 'Constructeur du drone'], ['modeleC', 'Modèle du drone'], ['typ', 'Type d’aéronef', 'select', ['Multirotors', 'Avion', 'Hélicoptère', 'Ballon captif']],
  ['signalnum', 'N° de signalement électronique (si applicable)']
];
const PILOTE2 = [['t2nom', 'Nom'], ['t2prenom', 'Prénom'], ['t2naiss', 'Date et lieu de naissance'], ['t2adresse', 'Adresse postale'],
  ['t2indep', 'Indépendant', 'select', ON], ['t2tel', 'Téléphone', 'tel'], ['t2mail', 'Courriel', 'email'], ['obsnom', 'Observateur : nom'], ['obsprenom', 'Observateur : prénom']];
const SITE = [
  ['agglo', 'En agglomération', 'select', ON], ['rassemb', 'À proximité d’un rassemblement de personnes', 'select', ON],
  ['lieu', 'Localisation précise de l’opération'], ['cp', 'Code postal'], ['localite', 'Localité'], ['adr', 'Adresse'],
  ['horsPublic', 'Vols exclusivement hors espace public', 'select', ON], ['descSite', 'Description du site', 'textarea'],
  ['vue', 'Vol en vue du télépilote', 'select', ON], ['eloign', 'Éloignement maximal (m)', 'number'],
  ['raisons', 'Raisons des horaires de survol', 'textarea'], ['prescr', 'Prescriptions des gestionnaires de sites (si connues)', 'textarea'],
  ['autres', 'Autres informations utiles', 'textarea'], ['motifPreavis', 'Motif si préavis de 10 jours impossible', 'textarea']
];

/* ---------- Préavis : 10 jours ouvrés pleins ---------- */
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
}
const key = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
function holidays(y) { // jours fériés français (métropole) : Map clé → nom
  const e = easter(y), add = n => new Date(y, e.getMonth(), e.getDate() + n);
  return new Map([[[0, 1], 'Jour de l’an'], [[4, 1], 'Fête du travail'], [[4, 8], 'Victoire 1945'], [[6, 14], 'Fête nationale'], [[7, 15], 'Assomption'], [[10, 1], 'Toussaint'], [[10, 11], 'Armistice'], [[11, 25], 'Noël']]
    .map(([[m, d], n]) => [key(new Date(y, m, d)), n]).concat([[1, 'Lundi de Pâques'], [39, 'Ascension'], [50, 'Lundi de Pentecôte']].map(([n, l]) => [key(add(n)), l])));
}
const ferie = d => holidays(d.getFullYear()).get(key(d)) || null;
const ouvre = d => d.getDay() !== 0 && d.getDay() !== 6 && !ferie(d); // jour ouvré : du lundi au vendredi, hors fériés
// Dernier jour pour déposer : 10 jours ouvrés pleins entre le dépôt et le vol (ni le jour du dépôt ni celui du vol ne comptent)
function deadline(flight) {
  const d = new Date(flight), counted = [], feries = [];
  d.setDate(d.getDate() - 1);
  while (counted.length < 10) { if (ouvre(d)) counted.push(new Date(d)); else if (ferie(d)) feries.push({ d: new Date(d), nom: ferie(d) }); d.setDate(d.getDate() - 1); }
  while (!ouvre(d)) { if (ferie(d)) feries.push({ d: new Date(d), nom: ferie(d) }); d.setDate(d.getDate() - 1); } // le dépôt se fait un jour ouvré
  return { dl: d, counted: counted.reverse(), feries: feries.reverse() };
}
const parseD = s => s ? new Date(s + 'T12:00') : null;
const fr = d => d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const cap = x => x.charAt(0).toUpperCase() + x.slice(1);
const court = d => d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const jjmm = s => s ? s.split('-').reverse().join('/') : '';
function preavis(v) {
  const f = parseD(v.d1); if (!f) return null;
  const { dl, counted, feries } = deadline(f), today = new Date(); today.setHours(12, 0, 0, 0);
  let ouv = 0; for (const d = new Date(today); d < dl; d.setDate(d.getDate() + 1)) if (ouvre(d)) ouv++;
  return { dl, counted, feries, flight: f, late: today > dl, days: Math.round((dl - today) / 864e5), ouv };
}
// Encadré « date limite de dépôt » en tête de l'onglet Demande
function delaiHtml(v) {
  const pv = preavis(v);
  const inp = `<label class="field dl-in"><span>Date du vol</span><input type="date" data-s="v" data-k="d1" value="${v.d1 || ''}"></label>`;
  if (!pv) return `<div class="dlbox warn">${inp}<p class="dl-big">Indiquez la date du vol</p><p class="small">L’application calcule la date limite pour déposer le dossier à la préfecture : 10 jours ouvrés pleins avant le vol (hors samedis, dimanches et jours fériés).</p></div>`;
  const cls = pv.late ? 'bad' : pv.ouv <= 5 ? 'warn' : 'ok';
  return `<div class="dlbox ${cls}">${inp}
    <p class="dl-lbl">${pv.late ? 'Délai dépassé' : 'Déposer le dossier à la préfecture au plus tard le'}</p>
    <p class="dl-big">${pv.late ? 'Trop tard pour le ' + court(pv.flight) : cap(fr(pv.dl))}</p>
    <p class="small">${pv.late ? `Il fallait déposer au plus tard le ${fr(pv.dl)}. Choisissez une autre date de vol, ou expliquez l’urgence dans le Cerfa (case « Impossibilité de respecter le préavis »).` : pv.days === 0 ? '<b>C’est aujourd’hui !</b>' : `Dans ${pv.days} jour${pv.days > 1 ? 's' : ''} (${pv.ouv} jour${pv.ouv > 1 ? 's' : ''} ouvré${pv.ouv > 1 ? 's' : ''}).`}</p>
    <details><summary>Détail du calcul</summary><p class="small">10 jours ouvrés pleins entre le dépôt et le vol du ${fr(pv.flight)}, sans compter ni le jour du dépôt ni le jour du vol : ${pv.counted.map(court).join(', ').replace(/\.$/, '')}.${pv.feries.length ? ` Jours fériés sautés : ${pv.feries.map(x => court(x.d) + ' (' + x.nom + ')').join(', ')}.` : ''} Samedis et dimanches ne comptent pas.</p></details>
  </div>`;
}
/* ---------- Valeurs par défaut ---------- */
function defaults(m, v, p) {
  const [n1, ...n2] = (p.nom || '').trim().split(/\s+/);
  const ad = m.aeroRef, agglo = /agglom/i.test((m.dgac?.remarks || []).join(' '));
  const parts = [];
  if (ad) parts.push(`Zone aérodrome ${ad.nom.replace(/^A[ée]rodrome (de |d')?/i, '')}${ad.icao ? ' (' + ad.icao + ')' : ''}`);
  if (m.H != null && m.refAlt != null) parts.push(`${m.H} m depuis alt. aérodrome ${m.refAlt} m, soit ${m.hmax} m/sol (plafond ${m.plaf} m / ${Math.round(m.plaf * 3.2808)} ft)`);
  if (agglo) parts.push('proximité agglomération');
  return {
    nomf: n2.length ? n2.join(' ') : n1 || '', prenom: n2.length ? n1 : '', civ: 'Monsieur', indep: 'Oui', typ: 'Multirotors',
    modeleC: p.modele || '', agglo: agglo ? 'Oui' : 'Non', rassemb: 'Non', horsPublic: 'Non', vue: 'Oui', eloign: '500',
    localite: m.place?.commune || '', autres: parts.join(' ; '), lieu: v.decol || ''
  };
}
const val = (o, d, k) => (o[k] != null && o[k] !== '' ? o[k] : d[k]) ?? '';

/* ---------- Interface ---------- */
function html(m, v, p) {
  const d = defaults(m, v, p), pv = preavis(v), F = R.field;
  const ph = (f, o, sc) => F(f, val(o, d, f[0]), sc);
  return `
  <h2 class="h2">Cerfa 15476*04 – préfecture</h2>
  <div class="step ${pv ? (pv.late ? 'bad' : pv.days <= 3 ? 'warn' : 'ok') : 'warn'}"><b>${pv ? (pv.late ? 'Préavis de 10 jours ouvrés dépassé' : `À envoyer au plus tard le ${fr(pv.dl)}`) : 'Indiquez la date du vol ci-dessus'}</b>
    <p>${pv ? (pv.late ? 'La case « Impossibilité de respecter le préavis » sera cochée : expliquez le motif ci-dessous.' : `Soit dans ${pv.days} jour${pv.days > 1 ? 's' : ''}. Le préavis compte 10 jours ouvrés pleins, hors samedis, dimanches et jours fériés, sans le jour d’envoi ni le premier jour de vol.`) : 'Le préavis minimal est de 10 jours ouvrés pleins avant le premier jour de vol.'}</p></div>
  <details class="blk"><summary>Identité pour le Cerfa <small>une seule fois</small></summary><div class="grid2">${PERSO.map(f => ph(f, p, 'p')).join('')}</div></details>
  <details class="blk"><summary>Deuxième télépilote / observateur <small>facultatif</small></summary><div class="grid2">${PILOTE2.map(f => ph(f, p, 'p')).join('')}</div></details>
  <details class="blk" open><summary>Site et description des vols</summary><div class="grid2">${SITE.map(f => ph(f, v, 'v')).join('')}</div></details>
  <div class="actions wrap"><button class="btn" id="c-gen">Générer le Cerfa rempli (PDF)</button></div>
  <p class="small">Le formulaire officiel est rempli avec vos informations et reste modifiable. Relisez-le, signez-le (Aperçu sur Mac ou Annoter sur iPhone), puis envoyez-le à la préfecture du département du vol avec vos pièces justificatives.</p>`;
}

/* ---------- Remplissage du PDF officiel ---------- */
let libP;
const loadLib = () => libP ||= new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js'; s.onload = () => ok(window.PDFLib); s.onerror = ko; document.head.appendChild(s); });
const clean = s => String(s ?? '').replace(/[≈~]/g, 'env. ').replace(/[→⇒]/g, '->').replace(/[^\n\x20-\x7E -ÿ’‘“”–—…œŒ€•]/g, '');

async function generate() {
  const btn = $('#c-gen'); btn.disabled = true; btn.textContent = 'Préparation…';
  try {
    const { PDFDocument, StandardFonts } = await loadLib();
    const bytes = await fetch('cerfa_15476-04.pdf').then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); });
    const pdf = await PDFDocument.load(bytes), form = pdf.getForm();
    const m = R.cur(), p = R.profil(), v = R.vol(), d = defaults(m, v, p), all = { ...d };
    for (const o of [v, p]) for (const k in o) if (o[k] != null && o[k] !== '') all[k] = o[k];
    const g = k => clean(all[k] ?? '');
    const miss = [];
    const T = (name, text) => { try { const f = form.getTextField(name), t = clean(text); f.setText(t); if (t.length > 70 && !f.isMultiline()) f.setFontSize(t.length > 110 ? 6 : 7.5); } catch { miss.push(name); } };
    const C = (name, on) => { try { const f = form.getCheckBox(name); on ? f.check() : f.uncheck(); } catch { miss.push(name); } };
    const Rd = (name, opt) => { try { const f = form.getRadioGroup(name); const o = typeof opt === 'number' ? f.getOptions()[opt] : opt; f.select(o); } catch { miss.push(name); } };
    const yes = k => g(k) === 'Oui';
    const nom = g('nomf'), prenom = g('prenom'), tel = clean(p.tel || ''), mail = clean(p.email || ''), adr = clean((p.adresse || '').replace(/\n+/g, ', '));

    // 1. Exploitant (personne physique) + contacts
    T('Nom', nom.toUpperCase()); T('Prénom', prenom); T('Date et lieu de naissance ville et pays', g('naiss'));
    T('Adresse postale', adr); T('Fonction Profession', g('profession')); T('Si soustraitant identifiant SIRENSIRET RCS RNE', g('siret'));
    T('Texte37', tel); T('Fixe  Portable Courriel', mail);
    if (p.societe) { T('Raison sociale ou dénomination', p.societe); T('Identifiant SIRENSIRET RCSRNE', g('siret')); }
    Rd('Groupe42', g('civ') === 'Madame' ? 'Choix1' : 'Choix2');
    T('Texte40', nom); T('Texte41', prenom); T('Texte47', g('naiss')); T('Texte46', g('profession')); T('Texte44', tel); T('Texte45', mail);
    C('idem cidessus', true);

    // 2. Télépilotes
    T('Télépilote 1Nom', nom); T('Télépilote 1Prénom', prenom); T('Télépilote 1Date et lieu de naissance ville et pays', g('naiss'));
    T('Télépilote 1Adresse postale', adr); T('Télépilote 1Indépendant OuiNon', g('indep').toLowerCase()); T('Télépilote 1Téléphone portable', tel); T('Télépilote 1Courriel', mail);
    if (p.t2nom) {
      T('Télépilote 2Nom', p.t2nom); T('Télépilote 2Prénom', p.t2prenom); T('Télépilote 2Date et lieu de naissance ville et pays', p.t2naiss);
      T('Télépilote 2Adresse postale', p.t2adresse); T('Télépilote 2Indépendant OuiNon', (p.t2indep || '').toLowerCase()); T('Télépilote 2Téléphone portable', p.t2tel); T('Télépilote 2Courriel', p.t2mail);
    }
    if (p.obsnom) { T('Accompagnant  ObservateurNom', p.obsnom); T('Accompagnant  ObservateurPrénom', p.obsprenom); }

    // 3. Régime des vols
    const cat = v.cat || 'Ouverte A1';
    C('Catégorie ouverte', /^Ouverte/.test(cat)); C('Souscatégorie A1', /A1/.test(cat)); C('Souscatégorie A2', /A2/.test(cat)); C('Souscatégorie A3', /A3/.test(cat));
    C('Scénario standard européen STS01 joindre une copie de laccusé de réception de déclaration dactivité émis par la DGAC', /STS-01/.test(cat));
    C('Autres cas voir notice joindre une copie le cas échéant de lautorisationLUC délivré par la DGAC  autorisationLUC n', /autorisation/.test(cat));

    // 4. Dates
    const [h1, n1] = (v.h1 || '').split(':'), [h2, n2] = (v.h2 || '').split(':'), d2 = v.d2 || v.d1;
    T('Texte53', jjmm(v.d1)); T('Texte54', h1 || ''); T('Texte55', n1 || ''); T('Texte56', jjmm(d2)); T('Texte57', h2 || ''); T('Texte58', n2 || '');
    T('Texte59', g('raisons')); T('Texte60', g('prescr'));
    const span = v.d1 && d2 ? (parseD(d2) - parseD(v.d1)) / 864e5 + 1 : 1;
    C('Durée supérieure à sept jours jours de début et de fin compris  joindre les justifications appropriées voir notice', span > 7);
    const pv = preavis(v); C('Impossibilité de respecter le préavis de 10 jours', !!pv?.late);
    if (pv?.late) T('Motifs du nonrespect du préavis de 10 jours ouvrables', g('motifPreavis'));

    // 5. Aéronef n° 1
    T('Texte61', g('constructeur')); T('Texte62', g('modeleC')); T('Texte63', g('typ'));
    T('Texte64', p.masse ? String(Math.round(p.masse) / 1000).replace('.', ',') : ''); T('Texte65', p.serie || '');
    Rd('Groupe43', p.classe === 'C5' ? 'Choix2' : 'Choix4'); Rd('Groupe44', 'Choix1');
    T('Texte114', (p.enreg || '').replace(/^UAS-/i, '')); T('Texte115', g('signalnum'));

    // 6. Site n° 1
    C('Site n 1', yes('agglo')); C('En agglomération', yes('rassemb'));
    T('Texte95', [v.objet, v.detail].filter(Boolean).join(' – ')); T('Texte96', v.client || ''); T('Texte97', g('lieu'));
    T('Code postalRow1', g('cp')); T('LocalitéRow1', g('localite')); T('AdresseRow1', g('adr'));
    C('Cocher la case si les vols auront lieu exclusivement en dehors de lespace public voir notice', yes('horsPublic'));
    const desc = [g('descSite'), yes('rassemb') && v.detail ? 'Rassemblement : ' + v.detail : ''].filter(Boolean).join(' – ');
    T('Tous ceux indiqués au  5', desc);
    Rd('5', 0); C('Dates', true);
    Rd('Groupe50', yes('vue') ? 'Choix2' : 'Choix1');
    T('Texte99', g('eloign')); T('Texte100', String(+v.hauteur || m.hmax || 120)); T('proximité des opérations', g('autres'));

    // 7. Engagements et signature
    ['atteste la sincérité des informations déclarées et je mengage à réaliser les vols dans les conditions décrites',
      'reconnais être informé que la présente déclaration ne signifie pas que le vol est règlementairement possible et quil',
      'Je reconnais être informé que la préfecture peut interdire le vol ou apporter des restrictions à tout moment',
      'mengage à respecter lensemble des dispositions réglementaires applicables pour les opérations prévues et en particulier',
      'atteste lexactitude des documents justificatifs fournis conformément au 7 de la notice N5205303',
      'déclare quune assurance couvrant les risques liés aux opérations prévues a été contractée'].forEach(n => C(n, true));
    T('Texte116', g('lieuSign')); T('Le  JJMMAAAA', new Date().toLocaleDateString('fr-FR'));
    T('Texte117', nom); T('Texte118', prenom); T('Texte119', p.societe ? g('profession') : '');

    form.updateFieldAppearances(await pdf.embedFont(StandardFonts.Helvetica));
    const out = await pdf.save();
    const name = `cerfa_15476_${(m.place?.commune || 'vol').normalize('NFD').replace(/[^\w-]+/g, '_')}_${v.d1 || 'date'}.pdf`;
    const file = new File([out], name, { type: 'application/pdf' });
    if (miss.length) console.warn('Champs Cerfa introuvables :', miss);
    window.__cerfaLast = { name, size: out.length, miss };
    if (navigator.canShare?.({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
      try { await navigator.share({ files: [file], title: 'Cerfa 15476' }); } catch {}
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    }
    toast('Cerfa rempli : relisez-le et signez-le');
  } catch (e) { console.error(e); toast('Impossible de générer le Cerfa (réseau ?)'); }
  btn.disabled = false; btn.textContent = 'Générer le Cerfa rempli (PDF)';
}

/* ---------- Adresse au point (IGN) ---------- */
async function fillAddress(m) {
  const v = R.vol(); if (v.cp || !m) return;
  try {
    const j = await fetch(`https://data.geopf.fr/geocodage/reverse?lat=${m.center[0]}&lon=${m.center[1]}&index=address&limit=1`).then(r => r.json());
    const f = j.features?.[0]?.properties; if (!f) return;
    const nv = R.vol(); if (nv.cp) return;
    nv.cp = f.postcode || ''; nv.localite = nv.localite || f.city || ''; nv.adr = nv.adr || [f.housenumber, f.street].filter(Boolean).join(' ') || f.name || '';
    R.setVol(nv); if (R.cur()?.id === m.id) R.render();
  } catch {}
}

window.CDCerfa = {
  html, preavis, fr, delaiHtml,
  bind() { const b = $('#c-gen'); if (b) b.onclick = generate; fillAddress(R.cur()); }
};
})();
