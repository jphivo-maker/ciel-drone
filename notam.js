/* ---------- Traduction en clair des NOTAM copiés depuis SOFIA ---------- */
(function () {
  // Abréviations courantes → français
  const ABBR = {
    ACT: 'active', ACTIVATED: 'activée', ACFT: 'aéronefs', AD: 'aérodrome', ADJ: 'adjacent', AGL: 'au-dessus du sol', AMSL: 'au-dessus de la mer',
    APCH: 'approche', APP: 'approche', ARP: 'point de référence de l’aérodrome', ATC: 'contrôle aérien', AVBL: 'disponible', AVGAS: 'essence avion',
    BTN: 'entre', CLSD: 'fermé', CTN: 'attention', CTR: 'zone de contrôle', DLY: 'tous les jours', DUE: 'à cause de', EXC: 'sauf', EXER: 'exercice',
    FLT: 'vol', FLTS: 'vols', FREQ: 'fréquence', FT: 'ft', GND: 'sol', HEL: 'hélicoptère', HELI: 'hélicoptère', HGT: 'hauteur', HR: 'heures',
    INFO: 'information', INOP: 'hors service', LGT: 'éclairage', MIL: 'militaire', NM: 'NM (1,85 km)', OBST: 'obstacle', OPS: 'activités',
    PJE: 'parachutage', PSN: 'position', RAD: 'rayon', RWY: 'piste', SFC: 'sol', TEMPO: 'temporairement', TFC: 'trafic', TIL: 'jusqu’à',
    TWR: 'tour de contrôle', TWY: 'voie de circulation', UNL: 'illimité', 'U/S': 'hors service', WIP: 'travaux en cours', WI: 'dans', ZRT: 'zone réglementée temporaire',
    ZIT: 'zone interdite temporaire', ZDT: 'zone dangereuse temporaire', UAS: 'drones', UAV: 'drone', CRANE: 'grue', AEROBATIC: 'voltige', AEROBATICS: 'voltige',
    PARACHUTE: 'parachutage', GLIDER: 'planeurs', GLD: 'planeurs', BALLOON: 'ballon', LASER: 'laser', FIREWORKS: 'feux d’artifice', SR: 'lever du soleil', SS: 'coucher du soleil',
    MON: 'lundi', TUE: 'mardi', WED: 'mercredi', THU: 'jeudi', FRI: 'vendredi', SAT: 'samedi', SUN: 'dimanche', H24: '24 h sur 24', PERM: 'permanent'
  };
  const tr = t => t.replace(/\b[A-Z][A-Z0-9/]{1,11}\b/g, w => ABBR[w] ? `${w.toLowerCase() === ABBR[w] ? w : ABBR[w]}` : w);
  // Sujet du NOTAM d'après le code Q (2e et 3e lettres)
  const SUBJ = [
    [/^W[PB]/, 'Parachutage ou voltige', 'hi'], [/^WU/, 'Activité de drones', 'hi'], [/^W[EMLTAG]/, 'Activité dangereuse (exercice, tirs, laser, meeting…)', 'hi'], [/^W/, 'Avertissement', 'hi'],
    [/^R/, 'Zone restreinte, réglementée ou interdite', 'hi'], [/^O/, 'Obstacle', 'mid'], [/^G/, 'Perturbation GPS', 'mid'], [/^A/, 'Organisation de l’espace aérien', 'mid'],
    [/^F/, 'Équipements de l’aérodrome (carburant, services…)', 'lo'], [/^M/, 'Pistes et voies de circulation', 'lo'], [/^L/, 'Éclairage de l’aérodrome', 'lo'],
    [/^[INC]/, 'Radio et aides à la navigation des avions', 'lo'], [/^S/, 'Services de contrôle aérien', 'lo'], [/^P/, 'Procédures des avions', 'lo']
  ];
  const HOT = /\b(UAS|UAV|DRONE|TELEPILOT|PJE|PARACHUT|AEROBATIC|VOLTIGE|ZRT|ZIT|ZDT|MANIFESTATION|MEETING|SHOW|FIREWORK|LASER|EXER|RTBA|TIR|FIRING|CRANE|GRUE|HEL)\b/;
  const utc = (d, m, y, h, mi) => new Date(Date.UTC(+y, +m - 1, +d, +h, +mi));
  const fr = d => d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const lvl = n => n === 0 ? 'sol' : n >= 999 ? 'illimité' : `${n * 100} ft (≈ ${Math.round(n * 30.48)} m)`;

  function parse(txt) {
    const T = txt.replace(/\r/g, '');
    const idRe = /(?:^|\s)((?:[A-Z]{4}-)?[A-Z]\d{1,4}\/\d{2})(?=\s)/g, ids = [];
    let m; while ((m = idRe.exec(T))) ids.push({ id: m[1], at: m.index + m[0].indexOf(m[1]) });
    return ids.map((x, i) => {
      const b = T.slice(x.at + x.id.length, ids[i + 1]?.at ?? T.length);
      const n = { id: x.id };
      let d = b.match(/DU\s*:?\s*(\d{2})[ /.-](\d{2})[ /.-](\d{4})\s+(\d{2}):?(\d{2})/); if (d) n.from = utc(d[1], d[2], d[3], d[4], d[5]);
      d = b.match(/AU\s*:?\s*(\d{2})[ /.-](\d{2})[ /.-](\d{4})\s+(\d{2}):?(\d{2})/); if (d) n.to = utc(d[1], d[2], d[3], d[4], d[5]);
      d = b.match(/B\)\s*(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/); if (d && !n.from) n.from = utc(d[3], d[2], '20' + d[1], d[4], d[5]);
      d = b.match(/C\)\s*(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/); if (d && !n.to) n.to = utc(d[3], d[2], '20' + d[1], d[4], d[5]);
      if (/AU\s*:?\s*PERM|C\)\s*PERM/.test(b)) n.perm = true;
      d = b.match(/A\)\s*([A-Z]{4}(?:\s+[A-Z]{4})*)/); n.where = d?.[1];
      d = b.match(/Q\)\s*[A-Z]{4}\s*\/\s*Q([A-Z]{4})\s*\/[^/]*\/[^/]*\/[^/]*\/\s*(\d{3})\s*\/\s*(\d{3})\s*\/\s*(\d{2})(\d{2})([NS])(\d{3})(\d{2})([EW])(\d{3})/);
      if (d) { n.q = d[1]; n.lo = +d[2]; n.hi = +d[3]; n.lat = (+d[4] + d[5] / 60) * (d[6] === 'S' ? -1 : 1); n.lng = (+d[7] + d[8] / 60) * (d[9] === 'W' ? -1 : 1); n.rad = +d[10]; }
      d = b.match(/D\)\s*([^\n]+)/); n.sched = d?.[1].trim();
      // Texte E : lignes en majuscules qui suivent « E) » (on s'arrête aux intitulés de rubrique SOFIA)
      const e = b.split(/E\)\s*/)[1];
      if (e) { const L = []; for (const l of e.split('\n')) { const s = l.trim(); if (!s) { if (L.length) break; continue; } if (/^[FG]\)/.test(s) || (/[a-zé]/.test(s) && !/^[A-Z0-9 .,:;'’()/+-]+$/.test(s) && L.length)) break; L.push(s); } n.e = L.join(' ').trim(); }
      d = b.match(/F\)\s*([^\n]+?)\s*G\)\s*([^\n]+)/); if (d) n.fg = [d[1].trim(), d[2].trim()];
      return n;
    });
  }

  function judge(n, ctx) {
    const s = n.q ? SUBJ.find(([r]) => r.test(n.q.slice(0, 2))) : null;
    n.subj = s ? s[1] : 'Information';
    let k = s ? s[2] : 'mid';
    const why = [];
    if (HOT.test(n.e || '')) { k = 'hi'; }
    if (n.lat != null && ctx.center) {
      n.km = ctx.dist({ lat: n.lat, lng: n.lng }, ctx.center);
      const r = (n.rad || 0) * 1.852;
      if (n.rad && n.rad < 999 && n.km > r + 2) { k = 'lo'; why.push(`zone à ${ctx.fmtKm(n.km)} de ton point, hors de son rayon (${n.rad} NM ≈ ${Math.round(r)} km)`); }
    }
    if (n.lo != null && n.lo > 4 && k !== 'lo') { k = 'lo'; why.push(`ne commence qu’à ${lvl(n.lo)} : bien au-dessus d’un drone (120 m max)`); }
    if (ctx.when && n.from && (n.when = ctx.when) && (n.when < n.from || (!n.perm && n.to && n.when > n.to))) { if (k !== 'lo') why.push('pas actif à la date et l’heure de ton vol'); k = 'lo'; }
    if (!why.length) why.push(k === 'hi' ? 'activité qui partage l’espace des drones, près de ton point et à basse hauteur' : k === 'mid' ? 'à lire : peut gêner selon l’endroit exact' : 'concerne uniquement les avions ou l’aérodrome');
    n.k = k; n.why = why.join(' · ');
    return n;
  }

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function html(L) {
    if (!L.length) return '<p class="small">Aucun NOTAM reconnu. Copiez toute la page des résultats SOFIA (Cmd + A, Cmd + C), puis collez ici.</p>';
    const G = { hi: L.filter(n => n.k === 'hi'), mid: L.filter(n => n.k === 'mid'), lo: L.filter(n => n.k === 'lo') };
    const card = n => `<div class="nt ${n.k}"><div class="nt-h"><b>${esc(n.subj)}</b><small>${esc(n.id)}${n.where ? ' · ' + esc(n.where) : ''}${n.km != null ? ' · à ' + n.km.toFixed(0) + ' km' : ''}</small></div>
      ${n.e ? `<p class="nt-e">${esc(tr(n.e))}</p>` : ''}
      <p class="nt-m">🗓 ${n.from ? 'Du ' + esc(fr(n.from)) : ''}${n.perm ? ' · permanent' : n.to ? ' au ' + esc(fr(n.to)) : ''} <small>(heure française)</small>${n.sched ? `<br>⏱ Horaires : ${esc(tr(n.sched))} <small>(UTC)</small>` : ''}</p>
      ${n.lo != null ? `<p class="nt-m">↕ Du ${esc(lvl(n.lo))} à ${esc(lvl(n.hi))}${n.fg ? ` <small>(${esc(tr(n.fg[0]))} → ${esc(tr(n.fg[1]))})</small>` : ''}</p>` : ''}
      <p class="nt-v">👉 ${esc(n.why)}</p>${n.e ? `<details class="small"><summary>Texte d’origine</summary>${esc(n.e)}</details>` : ''}</div>`;
    return `<p class="nt-sum"><b>${L.length} NOTAM</b> : <span class="tag bad">${G.hi.length} te concernent</span> <span class="tag warn">${G.mid.length} à lire</span> <span class="tag">${G.lo.length} sans effet</span></p>
      ${G.hi.length ? `<h4>⚠️ Te concernent</h4>${G.hi.map(card).join('')}` : '<p class="nt-ok">✅ Aucun NOTAM ne vise directement un vol de drone à ton endroit et à ton créneau.</p>'}
      ${G.mid.length ? `<h4>À lire</h4>${G.mid.map(card).join('')}` : ''}
      ${G.lo.length ? `<details><summary>Sans effet pour ton drone (${G.lo.length})</summary>${G.lo.map(card).join('')}</details>` : ''}
      <p class="small">Traduction automatique, indicative : en cas de doute, le texte d’origine fait foi.</p>`;
  }
  window.CDNotam = { decode: (txt, ctx) => html(parse(txt).map(n => judge(n, ctx))), parse };
})();
