// 2A Travail – émargement sur le terrain (v29, migration 42 ; v31 : PDF demandé dès l'envoi d'une clôture faite sans réseau ;
//  v32 : liste préparée effacée du téléphone 48 h après la dernière demi-journée) :
//  · téléphone du formateur SANS RÉSEAU : préparation avec du réseau, file d'attente chaînée gardée sur le téléphone
//    (IndexedDB), envoi au retour du réseau par public.emg_synchroniser (au plus tard 48 h après la fin de la demi-journée) ;
//  · cas signalés pendant la demi-journée (motifs en liste fermée, aucun détail de santé) ;
//  · signature tardive (téléphone du formateur, jusqu'à la fin du dernier jour de la session) ;
//  · scan des feuilles papier (photo, 4 coins, PDF A4 fabriqué ici, empreinte SHA-256, fonction serveur « emargement-pdf »).
// Cahier des charges : doc Claude « Cahier des charges – Scan des feuilles papier et émargement sans réseau (2A Travail) ».
// Les empreintes de la file sont calculées par hl_noyau.js (même texte que emargement.canon_element côté serveur).
'use strict';
const TERRAIN = (() => {
  let sb, toast, esc, $, pad, rafraichir, donnees;
  const PERIODE = { matin: 'Matin', apres_midi: 'Après-midi' };
  const TYPES = { arrivee_tardive: 'Arrivée tardive', depart_anticipe: 'Départ anticipé', absence: 'Absence', signature_impossible: 'Signature électronique impossible' };
  const MOTIFS = { prevenu: 'Prévenu', non_prevenu: 'Non prévenu', raison_professionnelle: 'Raison professionnelle', autre: 'Autre' };
  const MOTIFS_SIG = { pas_de_telephone: 'Pas de téléphone', pas_de_reseau: 'Pas de réseau', batterie: 'Batterie', autre: 'Autre' };
  const MOTIFS_TARD = { oubli: 'Oubli', arrivee_apres_fermeture: 'Arrivée après la fermeture de la signature', probleme_technique: 'Problème technique' };

  // ---------- base locale (IndexedDB)
  let base = null;
  function ouvrirBase() {
    if (base) return base;
    base = new Promise((ok, ko) => {
      const r = indexedDB.open('2a-terrain', 1);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('kv'); d.createObjectStore('file', { keyPath: 'rang' }); d.createObjectStore('preps', { keyPath: 'sid' }); d.createObjectStore('scans', { keyPath: 'id' }); };
      r.onsuccess = () => ok(r.result); r.onerror = () => { base = null; ko(r.error); };
    });
    return base;
  }
  const req = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  const magasin = async (s, m) => (await ouvrirBase()).transaction(s, m).objectStore(s);
  const lire = async (s, k) => req((await magasin(s, 'readonly')).get(k));
  const tout = async s => req((await magasin(s, 'readonly')).getAll());
  const ecrire = async (s, v, k) => req((await magasin(s, 'readwrite')).put(v, k));
  const effacer = async (s, k) => req((await magasin(s, 'readwrite')).delete(k));

  // ---------- outils
  const msgErr = e => (e && (e.message || e.details)) || 'Action impossible pour le moment.';
  const reseau = e => navigator.onLine === false || /fetch|network|timeout|failed|load failed|abort/i.test((e && e.message) || '');
  const aujIso = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
  const hfr = t => String(t || '').replace(/^0/, '').replace(':', 'h');
  const jourLong = j => { const s = new Date(j + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }); return s.charAt(0).toUpperCase() + s.slice(1); };
  const quand = t => t ? new Date(t).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).replace(' ', ' à ') : '';
  async function rpc(nom, args) { const { data, error } = await sb.rpc(nom, args || {}); if (error) throw error; return data; }
  let verrou = Promise.resolve();
  const enSerie = fn => { const p = verrou.then(fn, fn); verrou = p.catch(() => {}); return p; };
  function b64(u) { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
  async function sha256Octets(u) { const b = await crypto.subtle.digest('SHA-256', u); return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join(''); }

  // identifiant du téléphone (tiré au hasard une fois ; le serveur n'en garde que l'empreinte)
  async function appareil() {
    let a = await lire('kv', 'appareil');
    if (!a) { const t = new Uint8Array(16); crypto.getRandomValues(t); a = 'tel-' + Array.from(t).map(x => x.toString(16).padStart(2, '0')).join(''); await ecrire('kv', a, 'appareil'); }
    return a;
  }

  // ---------- plein écran (même présentation que l'émargement)
  let plein = null;
  function fermer() { if (plein) { plein.remove(); plein = null; } }
  function ecran(html) { fermer(); plein = document.createElement('div'); plein.className = 'emg-plein'; plein.innerHTML = '<div class="in">' + html + '</div>'; document.body.appendChild(plein); return plein; }
  const q = s => plein && plein.querySelector(s);

  // ---------- préparation (avec du réseau)
  async function preparer(sid) {
    const r = await rpc('emg_preparer_hors_ligne', { p_session: sid });
    const ecart = Date.now() - Date.parse(r.heure_serveur);
    await ecrire('preps', Object.assign(r, { sid, ecart_ms: Math.round(ecart), prepare_le: new Date().toISOString() }));
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) {}
    await appareil();
    pastille();
    const n = (r.demi_journees || []).length;
    toast(n ? 'Prêt sans réseau : ' + n + ' demi-journée' + (n > 1 ? 's' : '') + ' gardée' + (n > 1 ? 's' : '') + ' sur ce téléphone' : 'Aucune demi-journée à venir pour vous dans cette session');
    return r;
  }
  async function prepDe(dj) { for (const p of await tout('preps')) { const d = (p.demi_journees || []).find(x => x.id === dj); if (d) return { p, d }; } return null; }
  async function peutHorsLigne(dj) { return !!(await prepDe(dj)); }

  // ---------- file d'attente chaînée
  function ajouter(sorte, dj, d, ecart) {
    return enSerie(async () => {
      const ap = await appareil();
      const ch = (await lire('kv', 'chaine')) || { rang: 0, derniere: await HL.genese(ap) };
      const e = { id: crypto.randomUUID(), rang: ch.rang + 1, prec: ch.derniere, sorte, dj, fait_le: new Date().toISOString(), ecart_ms: Math.round(ecart || 0), d };
      e.empreinte = await HL.empreinte(e);
      const db = await ouvrirBase();
      await new Promise((ok, ko) => {
        const t = db.transaction(['file', 'kv'], 'readwrite');
        t.objectStore('file').put(Object.assign({}, e, { etat: 'attente', cree_le: Date.now() }));
        t.objectStore('kv').put({ rang: e.rang, derniere: e.empreinte }, 'chaine');
        t.oncomplete = ok; t.onerror = () => ko(t.error); t.onabort = () => ko(t.error);
      });
      pastille();
      return e;
    });
  }
  async function enAttente() { return (await tout('file')).filter(x => x.etat === 'attente').length + (await tout('scans')).length; }

  let envoi = false, arret = null;
  async function synchroniser(silence) {
    if (envoi || navigator.onLine === false || !sb) return;
    envoi = true;
    try {
      const { data: s } = await sb.auth.getSession(); if (!s || !s.session) return;
      const file = (await tout('file')).filter(x => x.etat === 'attente').sort((a, b) => a.rang - b.rang);
      const djsPdf = new Set(); // v31 : demi-journées dont le PDF (clôture ou additif) est à produire tout de suite
      for (let i = 0; i < file.length; i += 40) {
        const lot = file.slice(i, i + 40).map(x => { const e = Object.assign({}, x); delete e.etat; delete e.message; delete e.cree_le; return e; });
        const r = await rpc('emg_synchroniser', { p_appareil: await appareil(), p_elements: lot });
        for (const x of (r.recus || [])) {
          const el = file.find(y => y.rang === x.rang); if (!el) continue;
          el.etat = x.etat; el.message = x.message || ''; await ecrire('file', el);
          if (x.etat !== 'deja' && (el.sorte === 'cloture' || x.etat === 'refuse')) djsPdf.add(el.dj);
          if (x.etat === 'refuse') toast('Non retenu : ' + (x.message || 'élément refusé'));
        }
        if (!r.ok) { arret = r.message || 'Envoi arrêté.'; avertir(arret); break; }
      }
      // v31 : comme pour une clôture en ligne, le PDF part dès la réception (sinon il attendait la tâche des 10 min)
      for (const dj of djsPdf) sb.functions.invoke('emargement-pdf', { body: { action: 'produire', demi_journee_id: dj } }).catch(() => {});
      for (const sc of await tout('scans')) { try { await envoyerScan(sc); await effacer('scans', sc.id); toast('Scan envoyé'); } catch (e) { if (!reseau(e)) { toast('Scan refusé : ' + msgErr(e)); await effacer('scans', sc.id); } break; } }
      // ménage : éléments reçus depuis plus de 3 jours
      for (const x of await tout('file')) if (x.etat !== 'attente' && Date.now() - (x.cree_le || 0) > 3 * 864e5) await effacer('file', x.rang);
      // v32 : liste préparée effacée 48 h après la dernière demi-journée (fin du délai d'envoi), une fois plus rien en attente
      const resteDj = new Set((await tout('file')).filter(x => x.etat === 'attente').map(x => x.dj));
      for (const p of await tout('preps')) {
        const djs = p.demi_journees || [];
        if (djs.length && djs.every(d => Date.parse(d.fin_hors_ligne) < Date.now() && !resteDj.has(d.id))) await effacer('preps', p.sid);
      }
      if (!silence && file.length) toast('Éléments faits sans réseau envoyés');
    } catch (e) { if (!silence && !reseau(e)) toast(msgErr(e)); }
    finally { envoi = false; pastille(); }
  }
  function avertir(t) { ecran('<h2>Envoi arrêté</h2><div class="panel">' + esc(t) + '</div><p class="muted">La feuille papier fait foi pour les demi-journées concernées. Prévenez Alexandre.</p><button class="primary emg-big" id="tOk">Fermer</button>'); q('#tOk').onclick = fermer; }

  // ---------- pastille (en attente d'envoi / émargement sans réseau)
  let chip = null;
  async function pastille() {
    if (typeof document === 'undefined') return;
    if (!chip) { chip = document.createElement('button'); chip.className = 'small'; chip.style.cssText = 'position:fixed;left:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:55;box-shadow:0 4px 14px rgba(0,0,0,.18)'; chip.hidden = true; document.body.appendChild(chip); }
    let n = 0, preps = [];
    try { n = await enAttente(); preps = await tout('preps'); } catch (e) {}
    const horsLigne = navigator.onLine === false && preps.length;
    chip.hidden = !(n || horsLigne);
    chip.textContent = horsLigne ? 'Émargement sans réseau' + (n ? ' · ' + n + ' en attente' : '') : n + ' élément' + (n > 1 ? 's' : '') + ' d\'émargement en attente d\'envoi';
    chip.onclick = () => horsLigne ? ecranHorsLigne() : synchroniser(false);
  }

  // ---------- état local d'une demi-journée (préparation + file)
  async function etatLocal(dj) {
    const x = await prepDe(dj); if (!x) return null;
    const file = (await tout('file')).filter(e => e.dj === dj && e.etat !== 'refuse').sort((a, b) => a.rang - b.rang);
    const signes = new Set(x.d.stagiaires.filter(s => s.signe).map(s => s.id));
    file.filter(e => e.sorte === 'signature').forEach(e => signes.add(e.d.stagiaire));
    const annules = new Set(file.filter(e => e.sorte === 'cas_annule').map(e => e.d.cas));
    const cas = file.filter(e => e.sorte === 'cas' && !annules.has(e.d.cas));
    const ouverte = x.d.etat === 'ouverte' || file.some(e => e.sorte === 'ouverture');
    const close = x.d.etat === 'cloturee' || x.d.etat === 'papier' || file.some(e => e.sorte === 'cloture');
    return { p: x.p, d: x.d, signes, cas, ouverte, close, attente: file.filter(e => e.etat === 'attente').length };
  }
  const maintenantCorrige = ecart => Date.now() - (ecart || 0);

  // ---------- écrans sans réseau
  async function ecranHorsLigne() {
    const preps = await tout('preps'), auj = aujIso();
    const lignes = [];
    for (const p of preps) for (const d of (p.demi_journees || []).filter(d => d.jour >= auj)) {
      const l = await etatLocal(d.id);
      lignes.push('<div class="emg-dj"><div><b>' + esc(jourLong(d.jour)) + ' · ' + PERIODE[d.periode] + '</b> <span class="muted small">' + hfr(d.debut) + '–' + hfr(d.fin) + '</span><br><span class="muted small">' + esc(p.session.intitule) + ' · ' + l.signes.size + ' signé(s) sur ' + d.stagiaires.length + (l.close ? ' · clôturée' : l.ouverte ? ' · ouverte' : '') + '</span></div><button data-hl="' + d.id + '"' + (d.jour === auj ? ' class="primary"' : '') + '>Ouvrir</button></div>');
    }
    const n = await enAttente();
    ecran('<div class="eyebrow">Émargement sans réseau · téléphone du formateur</div><h2>Mes demi-journées préparées</h2>' +
      '<div class="note">Les signatures se font sur ce téléphone. Elles partent dès le retour du réseau (au plus tard 48 h après la fin de la demi-journée, sinon la feuille papier fait foi). La feuille papier reste signée pendant les essais.</div>' +
      '<div class="panel">' + (lignes.join('') || '<p class="muted">Aucune demi-journée préparée. Avec du réseau : fiche formation → Émargement → « Préparer sans réseau ».</p>') + '</div>' +
      '<p class="muted small">' + n + ' élément(s) en attente d\'envoi.</p><button id="tSync">Envoyer maintenant</button><button class="primary emg-big" id="tFerme">Fermer</button>');
    q('#tFerme').onclick = fermer;
    q('#tSync').onclick = async () => { await synchroniser(false); ecranHorsLigne(); };
    plein.querySelectorAll('[data-hl]').forEach(b => b.onclick = () => ecranDj(b.dataset.hl));
  }

  async function ecranDj(dj) {
    const l = await etatLocal(dj); if (!l) { toast('Demi-journée non préparée sur ce téléphone.'); return; }
    const { p, d } = l, auj = aujIso();
    const finSig = Date.parse(d.fin_signature), finHL = Date.parse(d.fin_hors_ligne), now = maintenantCorrige(p.ecart_ms);
    const nonSignes = d.stagiaires.filter(s => !l.signes.has(s.id));
    let corps = '';
    if (l.close) corps = '<div class="panel"><b>Demi-journée clôturée sur ce téléphone.</b><p class="muted small">' + (l.attente ? l.attente + ' élément(s) attendent le réseau.' : 'Tout est envoyé.') + '</p></div>';
    else if (!l.ouverte) corps = d.jour === auj && now <= finSig
      ? '<button class="primary emg-big" id="tOuvrir">Ouvrir la demi-journée (sans réseau)</button>'
      : '<div class="note">L\'ouverture se fait le jour même, avant l\'heure de fin.</div>';
    else {
      corps = '<div class="panel"><h3>Pas encore signé (' + nonSignes.length + ')</h3><ul class="list" style="margin-top:6px">' +
        (nonSignes.map(s => '<li><div>' + esc(s.nom) + '</div><div class="row">' + (now <= finSig ? '<button class="small primary" data-sig="' + s.id + '">Faire signer</button>' : '') + '<button class="small" data-cas="' + s.id + '">Signaler</button></div></li>').join('') || '<li><div class="emg-ok">Tout le monde a signé.</div></li>') + '</ul>' +
        (now > finSig ? '<p class="note small">Signature fermée (30 min après l\'heure de fin) : une signature oubliée se fera en « signature tardive » quand le réseau sera revenu.</p>' : '') + '</div>' +
        '<div class="panel"><h3>Ont signé (' + l.signes.size + ')</h3><ul class="list">' + d.stagiaires.filter(s => l.signes.has(s.id)).map(s => '<li><div>' + esc(s.nom) + '</div><button class="small" data-cas="' + s.id + '">Signaler</button></li>').join('') + '</ul></div>' +
        '<div class="panel"><h3>Cas signalés (' + l.cas.length + ')</h3>' + (l.cas.map(c => '<p class="small">' + esc(nomDe(d, c.d.stagiaire)) + ' – ' + esc(TYPES[c.d.type]) + (c.d.heure ? ' ' + hfr(c.d.heure) : '') + ' (' + esc((MOTIFS[c.d.motif] || MOTIFS_SIG[c.d.motif] || '').toLowerCase()) + ') <button class="small" data-ann="' + c.d.cas + '">Annuler</button></p>').join('') || '<p class="muted small">Aucun.</p>') + '</div>' +
        '<button class="primary emg-big" id="tClore">Clôturer la demi-journée (sans réseau)</button>';
    }
    ecran('<div class="eyebrow">' + esc(p.session.code) + ' · sans réseau</div><h2>' + esc(jourLong(d.jour)) + ' · ' + PERIODE[d.periode] + '</h2>' +
      '<p class="muted">' + hfr(d.debut) + ' – ' + hfr(d.fin) + ' · ' + esc(p.session.intitule) + '</p>' +
      (Math.abs(p.ecart_ms) > 300000 ? '<div class="note">L\'heure de ce téléphone est décalée de ' + Math.round(p.ecart_ms / 60000) + ' min : elle sera signalée sur la feuille.</div>' : '') +
      corps + '<p class="muted small">À envoyer avant le ' + esc(quand(finHL)) + '. ' + l.attente + ' élément(s) en attente.</p><button id="tRet">← Retour</button>');
    q('#tRet').onclick = ecranHorsLigne;
    const on = (s, f) => { const b = q(s); if (b) b.onclick = () => f(b); };
    on('#tOuvrir', async () => { await ajouter('ouverture', dj, {}, p.ecart_ms); toast('Demi-journée ouverte sur ce téléphone'); ecranDj(dj); });
    on('#tClore', () => ecranClotureHL(l));
    plein.querySelectorAll('[data-sig]').forEach(b => b.onclick = () => ecranSignature({ dj, nom: nomDe(d, b.dataset.sig), stagiaire: b.dataset.sig, ecart: p.ecart_ms, finSig }));
    plein.querySelectorAll('[data-cas]').forEach(b => b.onclick = () => formCas({ dj, debut: d.debut, fin: d.fin, stagiaire: b.dataset.cas, nom: nomDe(d, b.dataset.cas), horsLigne: true, ecart: p.ecart_ms, retour: () => ecranDj(dj) }));
    plein.querySelectorAll('[data-ann]').forEach(b => b.onclick = async () => { if (!confirm('Annuler ce cas signalé ?')) return; await ajouter('cas_annule', dj, { cas: b.dataset.ann }, p.ecart_ms); ecranDj(dj); });
  }
  const nomDe = (d, id) => (d.stagiaires.find(s => s.id === id) || {}).nom || '?';

  function ecranSignature(o) {
    ecran('<div class="eyebrow">Téléphone du formateur · sans réseau</div><h2>' + esc(o.nom) + '</h2>' +
      '<p class="muted">Tendez le téléphone au stagiaire : il coche puis signe lui-même.</p>' +
      '<label class="row panel" style="align-items:flex-start;gap:12px;font-weight:700"><input type="checkbox" id="sOk" style="width:24px;height:24px"><span>Je suis ' + esc(o.nom) + ' et je suis présent(e) à cette demi-journée.</span></label>' +
      '<div class="emg-pad" id="sPad"></div><button id="sEff">Recommencer</button>' +
      '<button class="primary emg-big" id="sVal" disabled>Valider la signature</button><button id="sAnn">Annuler</button>');
    const ok = q('#sOk'), val = q('#sVal');
    const pd = pad(q('#sPad'), () => { val.disabled = !(ok.checked && pd.valide()); });
    ok.onchange = () => { val.disabled = !(ok.checked && pd.valide()); };
    q('#sEff').onclick = () => pd.effacer();
    q('#sAnn').onclick = () => ecranDj(o.dj);
    val.onclick = async () => {
      if (maintenantCorrige(o.ecart) > o.finSig) { toast('Signature fermée (30 min après l\'heure de fin).'); return; }
      val.disabled = true;
      try { await ajouter('signature', o.dj, { stagiaire: o.stagiaire, image: pd.image() }, o.ecart); toast('Signature de ' + o.nom + ' gardée sur le téléphone'); ecranDj(o.dj); }
      catch (e) { val.disabled = false; toast(msgErr(e)); }
    };
  }

  function ecranClotureHL(l) {
    const { p, d } = l, moi = p.prepare_par;
    ecran('<div class="eyebrow">Clôture sans réseau · ' + esc(jourLong(d.jour)) + ' · ' + PERIODE[d.periode] + '</div><h2>Vérifiez la feuille</h2>' +
      '<div class="panel"><ul class="list">' + d.stagiaires.map(s => '<li><div>' + esc(s.nom) + '</div>' + (l.signes.has(s.id) ? '<span class="emg-ok">présent(e)</span>' : '<span class="emg-abs">ABSENT(E)</span>') + '</li>').join('') + '</ul>' +
      '<p class="muted small" style="margin-top:8px">Les cas signalés (' + l.cas.length + ') s\'ajoutent aux observations de la feuille.</p></div>' +
      d.formateurs.map(f => '<div class="panel"><label class="row" style="font-weight:700;gap:10px"><input type="checkbox" data-fp="' + esc(f.cle) + '"' + (f.cle === moi ? ' checked disabled' : '') + ' style="width:22px;height:22px"> ' + esc(f.nom) + (f.cle === moi ? ' (moi, obligatoire)' : ' était présent(e) et signe') + '</label>' +
        '<div class="emg-pad" data-pad="' + esc(f.cle) + '" style="margin-top:10px"' + (f.cle === moi ? '' : ' hidden') + '></div></div>').join('') +
      '<div class="note">Après la clôture, plus aucune signature sur ce téléphone. La feuille part au retour du réseau, avec l\'heure du téléphone et l\'heure de réception.</div>' +
      '<button class="primary emg-big" id="cVal">Clôturer et signer</button><button id="cAnn">Annuler</button>');
    const pads = {};
    plein.querySelectorAll('[data-pad]').forEach(c => { pads[c.dataset.pad] = pad(c); });
    plein.querySelectorAll('[data-fp]').forEach(c => c.onchange = () => { q('[data-pad="' + c.dataset.fp + '"]').hidden = !c.checked; });
    q('#cAnn').onclick = () => ecranDj(d.id);
    q('#cVal').onclick = async () => {
      const sigs = [];
      for (const c of plein.querySelectorAll('[data-fp]')) {
        if (!c.checked) continue; const pd = pads[c.dataset.fp];
        if (!pd.valide()) { toast('Signature manquante ou trop courte.'); return; }
        sigs.push({ cle: c.dataset.fp, image: pd.image() });
      }
      if (!confirm('Clôturer cette demi-journée ? Plus aucune signature ne sera possible.')) return;
      await ajouter('cloture', d.id, { observations: [], signatures: sigs }, p.ecart_ms);
      toast('Clôturée sur le téléphone : elle part au retour du réseau'); ecranDj(d.id); synchroniser(true);
    };
  }

  // ---------- cas signalé (en ligne ou sans réseau)
  function formCas(o) {
    ecran('<div class="eyebrow">Signaler un cas</div><h2>' + esc(o.nom) + '</h2>' +
      '<label class="f">Cas<select id="kType">' + Object.entries(TYPES).map(([k, v]) => '<option value="' + k + '">' + v + '</option>').join('') + '</select></label>' +
      '<label class="f" id="kHeureL">Heure<input type="time" id="kHeure" min="' + o.debut + '" max="' + o.fin + '"></label>' +
      '<label class="f">Motif<select id="kMotif"></select></label>' +
      '<label class="f">Précision (facultatif, 120 caractères)<input id="kTxt" maxlength="120"></label>' +
      '<p class="note small">Aucun détail de santé ni de vie privée : ces informations restent 5 ans dans le dossier de la formation.</p>' +
      '<button class="primary emg-big" id="kVal">Enregistrer</button><button id="kAnn">Annuler</button>');
    const type = q('#kType'), motif = q('#kMotif'), hl = q('#kHeureL');
    const maj = () => { const m = type.value === 'signature_impossible' ? MOTIFS_SIG : MOTIFS; motif.innerHTML = Object.entries(m).map(([k, v]) => '<option value="' + k + '">' + v + '</option>').join(''); hl.hidden = !(type.value === 'arrivee_tardive' || type.value === 'depart_anticipe'); };
    type.onchange = maj; maj();
    q('#kAnn').onclick = () => { fermer(); o.retour(); };
    q('#kVal').onclick = async e => {
      const t = type.value, h = q('#kHeure').value, txt = q('#kTxt').value.trim() || null, avecH = t === 'arrivee_tardive' || t === 'depart_anticipe';
      if (avecH && (!/^\d{2}:\d{2}$/.test(h) || h <= o.debut.slice(0, 5) || h >= o.fin.slice(0, 5))) { toast('Heure entre ' + hfr(o.debut) + ' et ' + hfr(o.fin) + '.'); return; }
      e.target.disabled = true;
      try {
        if (o.horsLigne) await ajouter('cas', o.dj, { cas: crypto.randomUUID(), stagiaire: o.stagiaire, type: t, heure: avecH ? h : null, motif: motif.value, texte: txt }, o.ecart);
        else await rpc('emg_cas', { p_dj: o.dj, p_stagiaire: o.stagiaire, p_type: t, p_heure: avecH ? h : null, p_motif: motif.value, p_texte: txt });
        toast('Cas signalé'); fermer(); o.retour();
      } catch (er) { e.target.disabled = false; toast(msgErr(er)); }
    };
  }
  async function annulerCas(dj, cas) { await rpc('emg_cas_annuler', { p_dj: dj, p_cas: cas }); toast('Cas annulé'); }

  // ---------- signature tardive (en ligne)
  function ecranTardive(o) {
    ecran('<div class="eyebrow">Signature tardive · téléphone du formateur</div><h2>' + esc(o.nom) + '</h2>' +
      '<p class="muted">Seulement si le stagiaire était présent et qu\'il est là pour signer lui-même. La signature porte l\'heure réelle et la mention « tardive ».</p>' +
      '<label class="f">Motif<select id="tMotif">' + Object.entries(MOTIFS_TARD).map(([k, v]) => '<option value="' + k + '">' + v + '</option>').join('') + '</select></label>' +
      '<label class="row panel" style="align-items:flex-start;gap:12px;font-weight:700"><input type="checkbox" id="sOk" style="width:24px;height:24px"><span>Je suis ' + esc(o.nom) + ' et j\'étais présent(e) à cette demi-journée.</span></label>' +
      '<div class="emg-pad" id="sPad"></div><button id="sEff">Recommencer</button>' +
      '<button class="primary emg-big" id="sVal" disabled>Valider la signature tardive</button><button id="sAnn">Annuler</button>');
    const ok = q('#sOk'), val = q('#sVal');
    const pd = pad(q('#sPad'), () => { val.disabled = !(ok.checked && pd.valide()); });
    ok.onchange = () => { val.disabled = !(ok.checked && pd.valide()); };
    q('#sEff').onclick = () => pd.effacer();
    q('#sAnn').onclick = () => { fermer(); o.retour(); };
    val.onclick = async () => {
      val.disabled = true;
      try { const r = await rpc('emg_tardive', { p_dj: o.dj, p_stagiaire: o.stagiaire, p_image: pd.image(), p_consentement: true, p_motif: q('#tMotif').value }); toast('Signature tardive de ' + r.nom + ' enregistrée à ' + r.heure_paris); fermer(); o.retour(); }
      catch (e) { val.disabled = false; toast(msgErr(e)); }
    };
  }

  // ---------- scan des feuilles papier
  // Correspondance carré unité → quadrilatère (coins : haut gauche, haut droite, bas droite, bas gauche)
  function homographie(c) {
    const [x0, y0] = c[0], [x1, y1] = c[1], [x2, y2] = c[2], [x3, y3] = c[3];
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    let g = 0, h = 0;
    if (dx3 || dy3) { const den = dx1 * dy2 - dx2 * dy1; g = (dx3 * dy2 - dx2 * dy3) / den; h = (dx1 * dy3 - dx3 * dy1) / den; }
    const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
    return (u, v) => { const w = g * u + h * v + 1; return [(a * u + b * v + x0) / w, (d * u + e * v + y0) / w]; };
  }
  // Redresse la feuille, passe en niveaux de gris et renforce le contraste ; renvoie un JPEG
  async function redresser(img, coins) {
    const sw = img.width, sh = img.height, src = document.createElement('canvas'); src.width = sw; src.height = sh;
    const sx = src.getContext('2d'); sx.drawImage(img, 0, 0); const sd = sx.getImageData(0, 0, sw, sh).data;
    const larg = (Math.hypot(coins[1][0] - coins[0][0], coins[1][1] - coins[0][1]) + Math.hypot(coins[2][0] - coins[3][0], coins[2][1] - coins[3][1])) / 2;
    const haut = (Math.hypot(coins[3][0] - coins[0][0], coins[3][1] - coins[0][1]) + Math.hypot(coins[2][0] - coins[1][0], coins[2][1] - coins[1][1])) / 2;
    const paysage = larg > haut, W = paysage ? 2339 : 1654, H = paysage ? 1654 : 2339; // A4 à 200 dpi
    const T = homographie(coins), gris = new Uint8ClampedArray(W * H), hist = new Uint32Array(256);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const [u, v] = T((x + .5) / W, (y + .5) / H), px = Math.min(sw - 1, Math.max(0, u | 0)), py = Math.min(sh - 1, Math.max(0, v | 0)), i = (py * sw + px) * 4;
      const g = (sd[i] * 299 + sd[i + 1] * 587 + sd[i + 2] * 114) / 1000; gris[y * W + x] = g; hist[g | 0]++;
    }
    let bas = 0, hautN = 255, n = 0; const tot = W * H;
    for (let k = 0; k < 256; k++) { n += hist[k]; if (n > tot * .02) { bas = k; break; } }
    n = 0; for (let k = 255; k >= 0; k--) { n += hist[k]; if (n > tot * .10) { hautN = k; break; } }
    const ech = 255 / Math.max(30, hautN - bas);
    const dst = document.createElement('canvas'); dst.width = W; dst.height = H; const dx = dst.getContext('2d'), od = dx.createImageData(W, H);
    for (let i = 0; i < W * H; i++) { const v = Math.max(0, Math.min(255, (gris[i] - bas) * ech)); od.data[i * 4] = od.data[i * 4 + 1] = od.data[i * 4 + 2] = v; od.data[i * 4 + 3] = 255; }
    dx.putImageData(od, 0, 0);
    const blob = await new Promise(ok => dst.toBlob(ok, 'image/jpeg', 0.62));
    return { jpg: new Uint8Array(await blob.arrayBuffer()), w: W, h: H, paysage, apercu: dst.toDataURL('image/jpeg', 0.3) };
  }
  // PDF A4 fait maison : une image JPEG par page (aucune bibliothèque extérieure)
  function pdfDepuisJpeg(pages, titre) {
    const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
    const add = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, corps) => { offs[n] = len; add(n + ' 0 obj\n'); add(corps); add('\nendobj\n'); };
    const N = pages.length, kids = pages.map((_, i) => (3 + 3 * i) + ' 0 R').join(' ');
    add('%PDF-1.4\n%âãÏÓ\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [' + kids + '] /Count ' + N + ' >>');
    pages.forEach((pg, i) => {
      const np = 3 + 3 * i, nc = np + 1, ni = np + 2, PW = pg.paysage ? 841.89 : 595.28, PH = pg.paysage ? 595.28 : 841.89;
      obj(np, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PW + ' ' + PH + '] /Resources << /XObject << /Im0 ' + ni + ' 0 R >> >> /Contents ' + nc + ' 0 R >>');
      const s = 'q ' + PW + ' 0 0 ' + PH + ' 0 0 cm /Im0 Do Q';
      obj(nc, '<< /Length ' + s.length + ' >>\nstream\n' + s + '\nendstream');
      offs[ni] = len; add(ni + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + pg.w + ' /Height ' + pg.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + pg.jpg.length + ' >>\nstream\n');
      add(pg.jpg); add('\nendstream\nendobj\n');
    });
    const nInfo = 3 + 3 * N; offs[nInfo] = len;
    add(nInfo + ' 0 obj\n<< /Title (' + String(titre || '').replace(/[^\x20-\x7e]/g, '?').replace(/[()\\]/g, '') + ') /Producer (2A Travail) >>\nendobj\n');
    const x = len, n = nInfo + 1;
    let xr = 'xref\n0 ' + n + '\n0000000000 65535 f \n'; for (let i = 1; i < n; i++) xr += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
    add(xr + 'trailer\n<< /Size ' + n + ' /Root 1 0 R /Info ' + nInfo + ' 0 R >>\nstartxref\n' + x + '\n%%EOF\n');
    const out = new Uint8Array(len); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
  }
  async function envoyerScan(sc) {
    const { data, error } = await sb.functions.invoke('emargement-pdf', { body: { action: 'scan', session_id: sc.session_id, demi_journees: sc.djs, pages: sc.pages, sha256: sc.sha256, pdf: sc.pdf } });
    if (error) { let m = error.message; try { const j = await error.context.json(); m = j.erreur || m; } catch (e) {} throw new Error(m); }
    if (!data || !data.ok) throw new Error((data && data.erreur) || 'Scan refusé.');
    return data;
  }
  // Écran du scan : demi-journées couvertes, pages photographiées et recadrées, envoi
  function ecranScan(sess, retour) {
    const pages = [];
    const rendre = () => {
      ecran('<div class="eyebrow">' + esc(sess.code) + ' · scan d\'une feuille papier</div><h2>Scanner une feuille d\'émargement</h2>' +
        '<div class="note"><b>Feuilles d\'émargement uniquement.</b> La feuille d\'adresses de l\'évaluation à froid ne se scanne jamais : elle est détruite après saisie. La feuille papier reste l\'original : rangez-la dans le classeur.</div>' +
        '<div class="panel"><h3>Demi-journées sur cette feuille</h3>' + (sess.demi_journees || []).map(d => '<label class="row" style="gap:10px"><input type="checkbox" data-scdj="' + d.id + '"' + (d.coche ? ' checked' : '') + ' style="width:20px;height:20px"> ' + esc(jourLong(d.jour)) + ' · ' + PERIODE[d.periode] + '</label>').join('') + '</div>' +
        '<div class="panel"><h3>Pages (' + pages.length + ')</h3><div class="row" style="flex-wrap:wrap;gap:8px">' + pages.map((p, i) => '<div style="text-align:center"><img src="' + p.apercu + '" style="height:110px;border:1px solid var(--line)"><br><button class="small" data-suppr="' + i + '">Retirer</button></div>').join('') + '</div>' +
        '<label class="primary emg-big" style="display:flex;align-items:center;justify-content:center;margin-top:10px;cursor:pointer">' + (pages.length ? 'Ajouter une page' : 'Photographier la feuille') + '<input type="file" accept="image/*" capture="environment" id="scPhoto" hidden></label></div>' +
        '<button class="primary emg-big" id="scEnv"' + (pages.length ? '' : ' disabled') + '>Envoyer le scan (' + pages.length + ' page' + (pages.length > 1 ? 's' : '') + ')</button><button id="scAnn">Annuler</button>');
      plein.querySelectorAll('[data-scdj]').forEach(c => c.onchange = () => { const d = sess.demi_journees.find(x => x.id === c.dataset.scdj); if (d) d.coche = c.checked; });
      plein.querySelectorAll('[data-suppr]').forEach(b => b.onclick = () => { pages.splice(+b.dataset.suppr, 1); rendre(); });
      q('#scAnn').onclick = () => { fermer(); if (retour) retour(); };
      q('#scPhoto').onchange = async e => { const f = e.target.files && e.target.files[0]; if (!f) return; try { const img = await chargerImage(f); recadrer(img, async coins => { toast('Redressement…'); pages.push(await redresser(img, coins)); rendre(); }, rendre); } catch (er) { toast('Photo illisible.'); } };
      q('#scEnv').onclick = async ev => {
        const djs = (sess.demi_journees || []).filter(d => d.coche).map(d => d.id);
        if (!djs.length) { toast('Cochez la ou les demi-journées de la feuille.'); return; }
        ev.target.disabled = true;
        const pdf = pdfDepuisJpeg(pages, 'Emargement papier ' + sess.code), sha = await sha256Octets(pdf);
        const sc = { id: crypto.randomUUID(), session_id: sess.id, djs, pages: pages.length, sha256: sha, pdf: b64(pdf), cree_le: Date.now() };
        if (pdf.length > 9e6) { toast('Scan trop lourd : retirez une page.'); ev.target.disabled = false; return; }
        try { const r = await envoyerScan(sc); toast('Scan déposé (empreinte ' + r.sha256.slice(0, 12) + '…)'); fermer(); if (retour) retour(); }
        catch (er) {
          if (reseau(er)) { await ecrire('scans', sc); pastille(); toast('Pas de réseau : le scan part dès le retour du réseau'); fermer(); if (retour) retour(); }
          else { ev.target.disabled = false; toast(msgErr(er)); }
        }
      };
    };
    rendre();
  }
  async function chargerImage(f) {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(f));
    const max = 2400, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); return c;
  }
  // Placement des 4 coins à la main sur la photo
  function recadrer(img, valider, annuler) {
    ecran('<h2>Placez les 4 coins de la feuille</h2><p class="muted small">Faites glisser chaque point sur un coin de la feuille.</p>' +
      '<div style="position:relative;touch-action:none" id="rcZone"><canvas id="rcCv" style="width:100%;display:block"></canvas></div>' +
      '<button class="primary emg-big" id="rcOk">Valider la page</button><button id="rcAnn">Annuler</button>');
    const cv = q('#rcCv'), ctx = cv.getContext('2d'); cv.width = img.width; cv.height = img.height;
    const m = .05, coins = [[img.width * m, img.height * m], [img.width * (1 - m), img.height * m], [img.width * (1 - m), img.height * (1 - m)], [img.width * m, img.height * (1 - m)]];
    const dessin = () => {
      ctx.drawImage(img, 0, 0); ctx.strokeStyle = '#e5007e'; ctx.lineWidth = Math.max(3, img.width / 300);
      ctx.beginPath(); coins.forEach((c, i) => i ? ctx.lineTo(c[0], c[1]) : ctx.moveTo(c[0], c[1])); ctx.closePath(); ctx.stroke();
      const r = Math.max(14, img.width / 45); ctx.fillStyle = 'rgba(229,0,126,.85)'; coins.forEach(c => { ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, 7); ctx.fill(); });
    };
    dessin();
    let pris = -1;
    const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
    cv.addEventListener('pointerdown', e => { e.preventDefault(); const p = pos(e); let best = 1e18; coins.forEach((c, i) => { const d = (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2; if (d < best) { best = d; pris = i; } }); try { cv.setPointerCapture(e.pointerId); } catch (x) {} });
    cv.addEventListener('pointermove', e => { if (pris < 0) return; e.preventDefault(); const p = pos(e); coins[pris] = [Math.max(0, Math.min(cv.width, p[0])), Math.max(0, Math.min(cv.height, p[1]))]; dessin(); });
    ['pointerup', 'pointercancel'].forEach(t => cv.addEventListener(t, () => { pris = -1; }));
    q('#rcOk').onclick = e => { e.target.disabled = true; setTimeout(() => valider(coins.map(c => c.slice())), 30); };
    q('#rcAnn').onclick = annuler;
  }

  // ---------- démarrage
  function init(o) {
    sb = o.sb; toast = o.toast; esc = o.esc; $ = o.$; pad = o.pad; rafraichir = o.rafraichir; donnees = o.donnees;
    window.addEventListener('online', () => { pastille(); synchroniser(true); });
    window.addEventListener('offline', pastille);
    setInterval(() => { if (navigator.onLine !== false) synchroniser(true); }, 30000);
    pastille(); synchroniser(true);
  }
  return { init, preparer, peutHorsLigne, synchroniser, ecranHorsLigne, ecranDj, formCas, annulerCas, ecranTardive, ecranScan, enAttente, reseau,
           _essai: { homographie, pdfDepuisJpeg, ajouter, appareil, preparer, tout, regler: o => { sb = o.sb; toast = o.toast; } } };
})();
if (typeof module !== 'undefined') module.exports = TERRAIN;
