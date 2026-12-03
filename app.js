// 2A Travail : application de travail partagée (Antoine, Alexandre, Sybille).
// Données : Supabase (connexion obligatoire, règles d'accès côté base). Aucune donnée dans ce dépôt.
(function () {
'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const TODAY = new Date(); const today = iso(TODAY);
const fr = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '';
const rel = d => { if (!d) return ''; const t = new Date(today + 'T12:00'), x = new Date(String(d).slice(0, 10) + 'T12:00'), n = Math.round((x - t) / 864e5);
  if (isNaN(n)) return d; if (n === 0) return 'Aujourd’hui'; if (n === 1) return 'Demain'; if (n === -1) return 'Hier'; if (n < 0) return 'En retard de ' + (-n) + ' j';
  if (n < 7) { const s = x.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric' }); return s[0].toUpperCase() + s.slice(1); }
  return x.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }); };
const addDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const monday = (() => { const d = new Date(); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return iso(d); })();
let ls = {}; try { ls = JSON.parse(localStorage.getItem('phoning2a') || '{}'); } catch (e) {}
const save = () => { try { localStorage.setItem('phoning2a', JSON.stringify(ls)); } catch (e) {} };
let toastT; function toast(t) { const e = $('toast'); e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => e.hidden = true, 2600); }
function status(t) { const s = $('status'); s.textContent = t || ''; s.hidden = !t; }

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

const CFG = window.APP_CONFIG || {};
if (!window.supabase || !CFG.supabaseUrl || CFG.supabaseUrl === 'A_REMPLACER') {
  document.body.innerHTML = '<p style="padding:24px;font-family:sans-serif">Application pas encore configurée (adresse du projet Supabase manquante).</p>';
  return;
}
const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });

// ---------- connexion
let started = false, recovering = /type=(recovery|invite)/.test(location.hash);
function showLogin(msg) { $('appZone').hidden = true; $('loginZone').hidden = false; $('loginMsg').textContent = msg || ''; }
$('loginForm').addEventListener('submit', async e => {
  e.preventDefault(); $('loginMsg').textContent = 'Connexion…';
  const { error } = await sb.auth.signInWithPassword({ email: $('lEmail').value.trim(), password: $('lPass').value });
  if (error) $('loginMsg').textContent = 'Adresse ou mot de passe incorrect.';
});
$('forgot').addEventListener('click', async () => {
  const email = $('lEmail').value.trim();
  if (!email) { $('loginMsg').textContent = 'Saisissez d’abord votre adresse mail.'; return; }
  await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  $('loginMsg').textContent = 'Si cette adresse est autorisée, un mail pour choisir un nouveau mot de passe vient de partir.';
});
$('newPassForm').addEventListener('submit', async e => {
  e.preventDefault();
  const { error } = await sb.auth.updateUser({ password: $('nPass').value });
  if (error) { $('loginMsg').textContent = 'Mot de passe refusé : ' + error.message; return; }
  recovering = false; history.replaceState(null, '', location.pathname + '#accueil'); toast('Mot de passe enregistré'); boot();
});
$('logout').addEventListener('click', async () => { await sb.auth.signOut(); location.hash = ''; showLogin('Vous êtes déconnecté.'); });
sb.auth.onAuthStateChange((ev, session) => {
  if (ev === 'PASSWORD_RECOVERY') recovering = true;
  if (recovering && session) { $('appZone').hidden = true; $('loginZone').hidden = false; $('loginForm').hidden = true; $('newPassForm').hidden = false; return; }
  if (session && !started) boot();
  else if (!session) {
    started = false;
    // v30 : sans réseau, une connexion expirée ne peut pas être renouvelée (la session reste gardée sur le téléphone) :
    // on ouvre l'émargement sans réseau au lieu de l'écran de connexion ; tout repart quand le réseau revient.
    if (ev !== 'SIGNED_OUT' && (navigator.onLine === false || jetonGarde())) demarrageSansReseau(); else showLogin();
  }
});

// ---------- v30 : démarrage sans réseau (émargement sur le terrain)
// Sans réseau, les données de l'appli ne peuvent pas se charger : seul l'émargement préparé sur ce téléphone
// (terrain.js, IndexedDB) reste utilisable. Les éléments faits sans réseau partent tout seuls au retour du réseau.
let emgPret = false, sansReseau = false;
const emgOptions = () => ({ sb, toast, esc, $, apresChargement: () => { const v = curView(); if (v === 'accueil') renderMonJour(); if (v === 'formations' && !fOpen) renderFormations(); } });
function emgDemarrer() { // une seule fois (terrain.js pose ses écouteurs « online » et son envoi toutes les 30 s)
  if (typeof EMG === 'undefined') return;
  if (!emgPret) { emgPret = true; EMG.init(emgOptions()); } else EMG.majOnglet();
}
function jetonGarde() { try { return Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k)); } catch (e) { return false; } }
function demarrageSansReseau() {
  sansReseau = true;
  $('loginZone').hidden = true; $('appZone').hidden = false;
  emgDemarrer();
  const s = $('status'); s.hidden = false;
  s.innerHTML = '<b>Pas de réseau</b><br>Les données de l’appli ne peuvent pas se charger. L’émargement préparé sur ce téléphone reste utilisable.' +
    (typeof TERRAIN !== 'undefined' ? '<div class="row" style="margin-top:10px;gap:8px"><button class="primary" id="hlGo">Émargement sans réseau</button><button id="hlRe">Réessayer</button></div>' : '<div class="row" style="margin-top:10px"><button id="hlRe">Réessayer</button></div>');
  if ($('hlGo')) $('hlGo').onclick = () => TERRAIN.ecranHorsLigne();
  $('hlRe').onclick = () => location.reload();
}
// retour du réseau après un démarrage sans réseau : on recharge seulement si aucun écran d'émargement n'est ouvert
// (les éléments en attente partent d'abord, par terrain.js)
window.addEventListener('online', () => { if (sansReseau) setTimeout(() => { if (!document.querySelector('.emg-plein')) location.reload(); }, 4000); });
// connexion expirée et pas de réseau : le renouvellement réessaie sans fin et rien ne s'affiche ; au bout de 3 s, on ouvre l'émargement sans réseau
setTimeout(() => { if (!started && !sansReseau && $('appZone').hidden && $('loginZone').hidden && (navigator.onLine === false || jetonGarde())) demarrageSansReseau(); }, 3000);

// ---------- données
const C = {}; let ALL = [], A = {}, MEMBRES = {}, me = { email: '', prenom: '' }, CLI = [], INFOS = {};
let NUM = {}, NUM_OK = false, findMode = false;
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ---------- enregistrements fiables : si le réseau tombe en plein appel, la saisie est gardée sur l'appareil et renvoyée dès le retour
const isNet = e => !e || navigator.onLine === false || /fetch|network|timeout|failed|load failed|abort/i.test(e.message || '');
let flushing = false;
const pending = () => (ls.outbox || []).length;
function syncChip() { const s = $('sync'); if (!s) return; const n = pending() + (ls.pjq || []).length; s.hidden = !n; s.textContent = n + ' en attente d’envoi'; }
async function run(job) {
  const q = sb.from(job.table);
  const { error } = job.op === 'delete' ? await q.delete().eq(job.key, job.val) : await q.upsert(job.row);
  return error;
}
function enqueue(job) { ls.outbox = ls.outbox || []; ls.outbox.push(job); save(); syncChip(); }
async function send(job) {
  if (pending()) { enqueue(job); flush(); return { queued: true }; }
  let err = null; try { err = await run(job); } catch (e) { err = e; }
  if (!err) return { ok: true };
  if (isNet(err)) { enqueue(job); return { queued: true }; }
  return { error: err };
}
async function flush() {
  if (flushing || !pending()) return; flushing = true;
  try {
    while (pending()) {
      const job = ls.outbox[0]; let err = null; try { err = await run(job); } catch (e) { err = e; }
      if (err && isNet(err)) break;
      ls.outbox.shift(); save();
      if (err) toast('Un enregistrement en attente a été refusé par la base.');
    }
  } finally { flushing = false; syncChip(); }
}
addEventListener('online', flush); setInterval(flush, 20000);
const RES = {
  R: [['Joint – intéressé (RDV)', 'g'], ['Joint – à rappeler', 'w'], ['Message laissé', 'n'], ['Transmis au standard', 'n'], ['Pas intéressé', 'b'], ['Ne plus contacter', 'b'], ['Mauvais numéro', 'b'], ['Injoignable', 'n']],
  S: [['Adresse mail obtenue', 'g'], ['Joint – intéressé (RDV)', 'g'], ['Joint – à rappeler', 'w'], ['Message laissé', 'n'], ['Transmis au standard', 'n'], ['Pas intéressé', 'b'], ['Ne plus contacter', 'b'], ['Mauvais numéro', 'b'], ['Injoignable', 'n']] };
const NEEDDATE = ['Joint – intéressé (RDV)', 'Joint – à rappeler'];
const RETRY = ['Message laissé', 'Injoignable', 'Transmis au standard'];
function fromRow(r) { return { maj: r.maj || '', res: r.resultat, date: r.date_appel, pers: r.personne || '', note: r.note || '', suite: r.suite || '', rappel: r.rappel || '', mail: r.mail_obtenu || '', par: r.par || '', hist: r.hist || [] }; }
function toRow(id, a) { return { etab_id: id, resultat: a.res, date_appel: a.date, personne: a.pers, note: a.note, suite: a.suite || '', rappel: a.rappel || null, mail_obtenu: a.mail || '', par: a.par, hist: a.hist || [], maj: new Date().toISOString() }; }
async function fetchAll(table, order) {
  const out = []; let from = 0;
  for (;;) { const { data, error } = await sb.from(table).select('*').order(order).range(from, from + 999); if (error) throw error; out.push(...data); if (data.length < 1000) break; from += 1000; }
  return out;
}
const nom = p => (MEMBRES[(p || '').toLowerCase()] || p || 'Quelqu’un');
function done(c) { const a = A[c.id]; if (!a) return false; if (a.rappel && a.rappel <= today) return false; if (RETRY.includes(a.res) && a.date && a.date <= addDays(-7)) return false; return true; }
function toCall(c) { return c.tel && !done(c); }
function applyNum(c) { const n = NUM[c.id]; c.tel = (n && n.tel) ? n.tel : c.tel0; c.intr = !!(n && n.introuvable && !c.tel); }
async function loadNumeros() {
  try { const r = await fetchAll('etab_tel', 'etab_id'); NUM = {}; r.forEach(x => { NUM[x.etab_id] = x; }); NUM_OK = true; ALL.forEach(applyNum); }
  catch (e) { NUM_OK = false; } // table pas encore créée : le reste de l'appli fonctionne normalement
}
const searchUrl = c => 'https://www.google.com/search?q=' + encodeURIComponent(c.nom + ' ' + (c.ville || '') + ' ' + (NAMES[c.dep] || c.dep) + ' téléphone');
async function saveNum(c, tel, introuvable) {
  tel = (tel || '').trim();
  if (!NUM_OK) { toast('L’enregistrement des numéros n’est pas encore activé.'); return false; }
  if (!introuvable && !/^[0-9+().\s-]{8,}$/.test(tel)) { toast('Numéro incomplet : vérifiez-le.'); return false; }
  const row = { etab_id: c.id, tel: introuvable ? '' : tel, introuvable: !!introuvable, par: me.email, maj: new Date().toISOString() };
  const r = await send({ table: 'etab_tel', op: 'upsert', row });
  if (r.error) { toast('Enregistrement impossible pour le moment : réessayez dans un instant.'); return false; }
  NUM[c.id] = row; applyNum(c); toast(r.queued ? 'Hors connexion : numéro gardé, envoi dès le retour du réseau' : introuvable ? 'Noté : introuvable' : 'Numéro enregistré'); return true;
}

async function boot() {
  started = true; $('loginZone').hidden = true; $('appZone').hidden = false; status('Chargement des données…');
  try {
    const { data: { user } } = await sb.auth.getUser(); me.email = (user && user.email || '').toLowerCase();
    const [mem, etab, app, cli, inf] = await Promise.all([fetchAll('membres', 'email'), fetchAll('etablissements', 'id'), fetchAll('appels', 'etab_id'), fetchAll('clients', 'ordre'), fetchAll('infos', 'cle')]);
    if (!mem.length) { status(''); showLogin('Cette adresse n’est pas autorisée. Demandez à Alexandre de l’ajouter.'); await sb.auth.signOut(); return; }
    mem.forEach(m => MEMBRES[m.email.toLowerCase()] = m.prenom); me.prenom = MEMBRES[me.email] || '';
    etab.forEach(e => C[e.id] = { id: e.id, k: e.genre, reg: e.region || 'Non précisé', dep: e.dep || '', nom: e.nom, qui: e.interlocuteur || '', tel: e.tel || '', tel0: e.tel || '', intr: false, mail: e.email || '', env: e.date_mail || '', ech: !!e.mail_en_echec, type: e.type || '', gest: e.gestionnaire || '', ville: e.ville || '', asso: e.asso_contactee || '' });
    ALL = Object.values(C); A = {}; app.forEach(r => A[r.etab_id] = fromRow(r));
    CLI = cli; inf.forEach(i => INFOS[i.cle] = i.valeur);
    await loadNumeros(); await loadCampagne(); await loadTravail(); await loadDepenses(); await loadReglages(); syncChip(); flush();
    status(''); initViews();
    emgDemarrer(); // émargement (emargement.js) : fiche formation + page #emargement ; v30 : une seule mise en route, même après un démarrage sans réseau
    if (typeof BIL !== 'undefined') BIL.init({ sb, toast, esc, $ }); // bilans de formation (bilans.js) : sous-onglet « Bilans » de la fiche formation
    if (typeof CNV !== 'undefined') CNV.init({ sb, toast, esc, $ }); // convocations (convocations.js) : sous-onglet « Convocations » de la fiche formation
    if (typeof DER !== 'undefined') DER.init({ sb, toast, esc, $ }); // déroulé formateurs (deroule.js) : sous-onglet « Déroulé » de la fiche formation
    route();
    sb.channel('appels').on('postgres_changes', { event: '*', schema: 'public', table: 'appels' }, p => {
      if (p.eventType === 'DELETE') delete A[p.old.etab_id]; else A[p.new.etab_id] = fromRow(p.new);
      refreshCurrent();
    }).subscribe();
    watchTravail();
    if (NUM_OK) sb.channel('etab_tel').on('postgres_changes', { event: '*', schema: 'public', table: 'etab_tel' }, p => {
      const id = (p.eventType === 'DELETE' ? p.old : p.new).etab_id; if (p.eventType === 'DELETE') delete NUM[id]; else NUM[id] = p.new;
      if (C[id]) applyNum(C[id]); refreshCurrent();
    }).subscribe();
    if (CAMP_OK) sb.channel('campagne_appels').on('postgres_changes', { event: '*', schema: 'public', table: 'campagne_appels' }, p => {
      if (p.eventType === 'DELETE') delete KA[p.old.cible_id]; else KA[p.new.cible_id] = kFromRow(p.new);
      refreshCurrent();
    }).subscribe();
  } catch (e) {
    if (isNet(e)) { started = false; demarrageSansReseau(); } // v30 : sans réseau, l'émargement préparé reste accessible
    else status('Les données ne peuvent pas être chargées pour le moment. Vérifiez la connexion internet puis rechargez la page.');
  }
}

// ---------- vues
const VIEWS = ['accueil', 'seance', 'campagne', 'carte', 'bilan', 'clients', 'taches', 'formations', 'notes', 'emargement'];
const GROUP = { campagne: 'seance', carte: 'seance', bilan: 'seance' };
const curView = () => VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'accueil';
function route() {
  if (!ALL.length) return;
  const v = curView();
  document.querySelectorAll('[data-view]').forEach(s => s.hidden = s.dataset.view !== v);
  document.querySelectorAll('nav a').forEach(a => { if (a.dataset.v === (GROUP[v] || v)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  $('subnav').hidden = !(v === 'seance' || GROUP[v]);
  document.querySelectorAll('#subnav a').forEach(a => { if (a.dataset.v === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (v !== 'taches') tNew.clear();
  if (v === 'carte') drawMap(); if (v === 'accueil') renderMonJour(); if (v === 'bilan') renderBilan(); if (v === 'campagne') renderCampagne();
  if (v === 'taches') renderTaches(); if (v === 'clients') renderClients(); if (v === 'formations') renderFormations(); if (v === 'notes') renderNotes();
  if (typeof EMG !== 'undefined') { if (v === 'emargement') emgRoute(); else EMG.quitter(); } // émargement (emargement.js)
  updateBadge(); window.scrollTo(0, 0);
}
addEventListener('hashchange', () => { if (!recovering) route(); });
// #emargement (notification « pensez à clôturer », lien « Tous les émargements ») : ouvre la formation du jour si elle existe
async function emgRoute() {
  await EMG.charger();
  const f = FO.find(x => x.code_session && EMG.aujourdhui(x.code_session));
  if (f && curView() === 'emargement' && !sessionStorage.getItem('emg_liste')) { fOpen = f.id; fTab = 'emarg'; location.replace('#formations'); renderFormations(); fCardRender(); return; }
  sessionStorage.removeItem('emg_liste'); EMG.afficher();
}
function refreshCurrent() { const v = curView(); updateBadge(); if (v === 'accueil') renderMonJour(); if (v === 'bilan') renderBilan(); if (v === 'carte') drawMap(); if (v === 'seance' && !Q.length) { poolInfo(); nxInfo(); } if (v === 'campagne' && !kOpen) renderCampagne(); if (v === 'taches' && !tOpen) renderTaches(); if (v === 'clients' && cOpen === null) renderClients(); if (v === 'formations' && !fOpen) renderFormations(); if (v === 'notes') renderNotes(); }

// ---------- accueil
const sess = { n: 0 };
function allCalls() { // appels de la séance et de la campagne dans une même liste
  const out = [];
  Object.entries(A).forEach(([id, a]) => { const c = C[id]; if (c) out.push({ src: 'S', id, c, a, nom: c.nom, dep: c.dep }); });
  Object.entries(KA).forEach(([id, a]) => { const c = KC[id]; if (c) out.push({ src: 'K', id, c, a, nom: c.nom, dep: c.dep }); });
  return out;
}
const isMine = a => (a.par || '').toLowerCase() === me.email;
const mineToday = () => allCalls().filter(x => x.a.date === today && isMine(x.a)).length;
const depTxt = d => NAMES[d] ? d + ' – ' + NAMES[d] : d;
const openBtn = x => '<button ' + (x.src === 'K' ? 'data-kopen' : 'data-open') + '="' + esc(x.id) + '">Ouvrir la fiche</button>';
function renderBilan() {
  $('today').textContent = TODAY.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  $('hello').textContent = 'Bilan des appels';
  const calls = allCalls(), day = calls.filter(x => x.a.date === today), mine = day.filter(x => isMine(x.a));
  const goal = +(ls.goal || 150);
  $('goalSel').innerHTML = [...new Set([20, 50, 100, 150, 200, goal])].sort((x, y) => x - y).map(n => '<option>' + n + '</option>').join(''); $('goalSel').value = String(goal);
  $('goalTxt').textContent = mine.length + ' appel' + (mine.length > 1 ? 's' : '') + ' sur ' + goal + ' aujourd’hui' + (mine.length >= goal ? ' : objectif atteint, bravo.' : '') + (day.length > mine.length ? ' · toute l’équipe : ' + day.length : '');
  $('gaugeBar').style.width = Math.min(100, mine.length / goal * 100) + '%';
  const wk = calls.filter(x => x.a.date >= monday);
  const tot = calls.length, rdv = calls.filter(x => x.a.res === 'Joint – intéressé (RDV)').length, adr = calls.filter(x => x.a.res === 'Adresse mail obtenue' || x.a.mail).length;
  const reste = ALL.filter(toCall).length + (CAMP_OK ? KL.filter(c => kCible(c) && !kDone(c) && kTel(c)).length : 0);
  const stats = [['Appels cette semaine', wk.length], ['Rendez-vous obtenus', rdv], ['Adresses obtenues', adr], ['Restent à appeler', reste]];
  if (NUM_OK) stats.push(['Numéros à chercher', ALL.filter(c => !c.tel && !c.intr).length]);
  $('weekStats').innerHTML = stats.map(([l, v]) => '<div class="stat"><div class="big num">' + v + '</div><div class="muted small">' + l + '</div></div>').join('');
  const by = {}; wk.forEach(x => { const p = nom(x.a.par); by[p] = (by[p] || 0) + 1; });
  $('byPerson').innerHTML = Object.entries(by).sort((x, y) => y[1] - x[1]).map(([p, n]) => '<li><span>' + esc(p) + '</span><b class="num">' + n + '</b></li>').join('') || '<li class="muted">Aucun appel noté cette semaine.</li>';
  const rap = calls.filter(x => x.a.rappel && x.a.rappel <= addDays(7)).sort((x, y) => x.a.rappel.localeCompare(y.a.rappel));
  $('rapCount').textContent = rap.length ? rap.length + ' dans les 7 jours' : '';
  $('rappels').innerHTML = rap.slice(0, 30).map(x => { const a = x.a, cl = a.rappel < today ? 'late' : a.rappel === today ? 'soon' : '';
    return '<li><div><b>' + esc(x.nom) + '</b><div class="muted small">' + esc(x.src === 'K' ? 'Campagne · ' + depTxt(x.dep) : depLabel(x.c)) + (a.pers ? ' · ' + esc(a.pers) : '') + (a.suite ? ' · ' + esc(a.suite) : '') + '</div></div><span class="chip ' + cl + '">' + (a.rappel < today ? 'En retard · ' : '') + fr(a.rappel) + '</span>' + openBtn(x) + '</li>'; }).join('') || '<li class="muted">Rien à rappeler pour l’instant.</li>';
  $('jourCount').textContent = day.length ? day.length + ' appel' + (day.length > 1 ? 's' : '') : '';
  $('jour').innerHTML = day.sort((x, y) => (y.a.maj || '').localeCompare(x.a.maj || '')).slice(0, 40).map(x => '<li><div><b>' + esc(x.nom) + '</b><div class="muted small">' + esc(x.src === 'K' ? 'Campagne · ' : '') + esc(depTxt(x.dep)) + ' · ' + esc(x.a.res) + ' · ' + esc(nom(x.a.par)) + (x.a.note ? ' – ' + esc(x.a.note.slice(0, 80)) : '') + '</div></div>' + openBtn(x).replace('Ouvrir la fiche', 'Corriger') + '</li>').join('') || '<li class="muted">Aucun appel noté aujourd’hui.</li>';
  const P = [[10, '10 appels'], [50, '50 appels'], [100, '100 appels'], [250, '250 appels'], [500, '500 appels'], [1000, '1 000 appels']];
  const b = P.map(([n, l]) => [tot >= n, l, tot >= n ? 'Atteint' : 'Encore ' + (n - tot)]);
  b.push([rdv >= 1, 'Premier rendez-vous', rdv >= 1 ? 'Atteint' : 'À décrocher']); b.push([adr >= 10, '10 adresses obtenues', adr >= 10 ? 'Atteint' : 'Encore ' + Math.max(0, 10 - adr)]);
  $('badges').innerHTML = b.map(([on, l, s]) => '<div class="badge' + (on ? ' on' : '') + '"><b>' + l + '</b><span class="small">' + s + '</span></div>').join('');
  renderSearch();
}

// ---------- recherche d'une structure (quelqu'un rappelle, on veut retrouver la fiche)
function renderSearch() {
  const q = norm($('gSearch').value).trim().split(/\s+/).filter(Boolean), z = $('gRes');
  if (!q.length || q.join('').length < 2) { z.innerHTML = ''; return; }
  const hay = c => c.h || (c.h = norm(c.nom + ' ' + c.dep + ' ' + (NAMES[c.dep] || '') + ' ' + (c.ville || '') + ' ' + (c.reg || '') + ' ' + (c.mail || '')));
  const hits = [];
  ALL.forEach(c => { if (q.every(t => hay(c).includes(t))) hits.push({ src: 'S', id: c.id, c, nom: c.nom, dep: c.dep }); });
  if (CAMP_OK) KL.forEach(c => { if (q.every(t => hay(c).includes(t))) hits.push({ src: 'K', id: c.id, c, nom: c.nom, dep: c.dep }); });
  z.innerHTML = hits.slice(0, 15).map(x => { const a = x.src === 'K' ? KA[x.id] : A[x.id];
    const st = a ? fr(a.date) + ' : ' + a.res : x.src === 'S' && !x.c.tel ? 'Pas de numéro' : 'Jamais appelé';
    return '<li><div><b>' + esc(x.nom) + '</b><div class="muted small">' + esc(x.src === 'K' ? 'Campagne · ' : '') + esc(depLabel(x.c)) + ' · ' + esc(st) + '</div></div>' + openBtn(x).replace('Ouvrir la fiche', 'Fiche') + '</li>'; }).join('') + (hits.length > 15 ? '<li class="muted small">Et ' + (hits.length - 15) + ' autres : précisez la recherche.</li>' : '') || '<li class="muted">Aucune structure trouvée.</li>';
}

// ---------- export des appels (CSV pour Excel, séparateur point-virgule)
const csvCell = v => { v = String(v == null ? '' : v).replace(/\r?\n/g, ' '); return /[;"]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
function exportCsv() {
  const per = $('exPer').value, since = per === 'jour' ? today : per === 'semaine' ? monday : '';
  const rows = allCalls().filter(x => !since || x.a.date >= since).sort((x, y) => (y.a.date || '').localeCompare(x.a.date || '') || (y.a.maj || '').localeCompare(x.a.maj || ''));
  const head = ['Source', 'Identifiant', 'Structure', 'Région', 'Département', 'Date', 'Appelé par', 'Résultat', 'Personne jointe', 'Note', 'À rappeler le', 'Adresse mail obtenue', 'Numéro trouvé'];
  const line = x => [x.src === 'K' ? 'Campagne 2Avenir' : x.c.k === 'R' ? 'Relance après mail' : 'Sans adresse mail', x.id, x.nom, x.c.reg, x.dep, x.a.date, nom(x.a.par), x.a.res, x.a.pers, x.a.note, x.a.rappel, x.a.mail, x.src === 'K' ? x.a.tel : (NUM[x.id] && NUM[x.id].tel) || ''].map(csvCell).join(';');
  const blob = new Blob(['﻿' + [head.join(';')].concat(rows.map(line)).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = 'appels_2A_Travail_' + today + '.csv'; document.body.appendChild(l); l.click(); l.remove();
  setTimeout(() => URL.revokeObjectURL(l.href), 4000); toast(rows.length + ' appel' + (rows.length > 1 ? 's' : '') + ' exporté' + (rows.length > 1 ? 's' : ''));
}

// ---------- séance
let Q = [], qi = 0, undo = null, single = null;
function depLabel(c) { return (NAMES[c.dep] || c.dep) + (c.ville ? ' · ' + c.ville : ''); }
function fillDeps() { const r = $('selReg').value; const deps = [...new Set(ALL.filter(c => c.reg === r).map(c => c.dep))].sort();
  $('selDep').innerHTML = '<option value="">Tous</option>' + deps.map(d => '<option value="' + d + '">' + d + ' – ' + esc(NAMES[d] || '') + '</option>').join('');
  if (ls.dep && deps.includes(ls.dep)) $('selDep').value = ls.dep; poolInfo(); }
function pool() { const r = $('selReg').value, d = $('selDep').value, l = $('selList').value;
  const p = ALL.filter(c => c.reg === r && (!d || c.dep === d) && (l === 'N' ? !c.tel && !c.intr : l.includes(c.k) && toCall(c)));
  p.sort((a, b) => (a.k === b.k ? 0 : a.k === 'R' ? -1 : 1) || (b.env || '').localeCompare(a.env || '') || a.nom.localeCompare(b.nom, 'fr')); return p; }
function poolInfo() { const p = pool(); if ($('selList').value === 'N') { $('poolInfo').textContent = !NUM_OK ? 'L’enregistrement des numéros n’est pas encore activé (Alexandre doit lancer 05_ameliorations.sql dans Supabase).' : p.length ? p.length + ' établissement' + (p.length > 1 ? 's' : '') + ' sans numéro dans cette sélection : cherchez-le sur le web, puis notez-le.' : 'Plus aucun numéro à chercher dans cette sélection.'; return; } $('poolInfo').textContent = p.length ? p.length + ' établissement' + (p.length > 1 ? 's' : '') + ' à appeler dans cette sélection (les relances après mail passent en premier, les mails les plus récents d’abord).' : 'Personne à appeler dans cette sélection : choisissez une autre région ou une autre liste.'; }
function openSingle(id) { single = id; location.hash = 'seance'; setTimeout(renderCard, 0); }
function script(c) { const nm = me.prenom ? me.prenom + (me.prenom === 'Antoine' ? ' Gadiou' : me.prenom === 'Alexandre' ? ' Bigot' : me.prenom === 'Sybille' ? ' Deterpigny' : '') : 'Antoine Gadiou';
  const fin = '<p class="muted small">Aucun prix, aucun nom d’employeur, aucune situation réelle.</p>';
  if (c.k === 'R') return '<p>« Bonjour, ' + esc(nm) + ', de 2A Formation, organisme de formation du travail social certifié Qualiopi. ' + (c.env ? 'Je vous ai envoyé le ' + fr(c.env) + ' un mail ' : 'Je vous ai envoyé un mail ') + (c.qui ? 'à l’attention de ' + esc(c.qui) + ' ' : '') + 'au sujet de nos formations en intra pour les équipes. Pourriez-vous me passer la personne qui s’occupe du plan de formation ? »</p><p>Avec la bonne personne : « Nous sommes éducateurs spécialisés et nous construisons chaque formation avec l’équipe, à partir de ses besoins. Puis-je vous renvoyer notre catalogue et convenir d’un court échange ? »</p>' + fin;
  return '<p>« Bonjour, ' + esc(nm) + ', de 2A Formation, organisme de formation du travail social certifié Qualiopi. Nous proposons des formations en intra pour les équipes éducatives et je souhaiterais en adresser la présentation à la direction' + (c.type ? ' de votre ' + esc(c.type.toLowerCase()) : '') + '. À quelle adresse mail puis-je l’envoyer ? »</p><p>Si on vous la donne : notez-la (bien épelée) dans le champ prévu. Alexandre préparera le mail.</p>' + fin; }
function renderCard() { const z = $('cardZone'); const id = single || Q[qi]; if (findMode && !single) return renderFind();
  if (!id) { z.innerHTML = Q.length ? '<div class="card"><h2>' + (nxMode ? 'Plus personne à appeler' : 'Séance terminée') + '</h2><p>' + mineToday() + ' appel' + (mineToday() > 1 ? 's' : '') + ' noté' + (mineToday() > 1 ? 's' : '') + ' aujourd’hui. Merci !</p><div class="row"><a class="btn primary" href="#accueil">Revenir à l’accueil</a><button id="again">Nouvelle sélection</button></div></div>' : ''; const ag = $('again'); if (ag && nxMode) { ag.onclick = nxStop; } else if (ag) ag.onclick = () => { Q = []; renderCard(); poolInfo(); }; return; }
  const c = C[id]; const a = A[id] || {}; const L = RES[c.k];
  z.innerHTML = '<div class="card">' +
    '<div class="row" style="justify-content:space-between"><span class="kind">' + (c.k === 'R' ? 'Relance après mail' : 'Sans adresse mail') + '</span><span class="muted small num">' + (single ? 'Fiche ouverte depuis l’accueil' : 'Appel ' + (qi + 1) + ' sur ' + Q.length) + '</span></div>' +
    '<div><h2>' + esc(c.nom) + '</h2><div class="muted">' + esc(depLabel(c)) + (c.k === 'S' && c.gest ? ' · ' + esc(c.gest) : '') + '</div>' + (nxMode && !single && nxSet().dep ? '<span class="chip" style="margin-top:6px;display:inline-block">' + (c.dep === nxSet().dep ? 'Dans votre département' : '≈ ' + km(nxSet().dep, c.dep) + ' km') + '</span>' : '') + (nxMode && (ls.passes || {})[c.id] ? ' <span class="chip soon">Déjà passé une fois</span>' : '') + '</div>' +
    (c.qui ? '<div><span class="eyebrow">Mail adressé à</span><div>' + esc(c.qui) + '</div></div>' : '') +
    (c.ech ? '<div class="note small">L’adresse mail de cet établissement est en échec : demandez la bonne adresse pendant l’appel.</div>' : '') +
    (a.res ? '<div class="note small"><b>Appels précédents</b><br>' + fr(a.date) + ' : <b>' + esc(a.res) + '</b> (' + esc(nom(a.par)) + ')' + (a.pers ? ' · ' + esc(a.pers) : '') + (a.note ? ' – ' + esc(a.note) : '') + (a.hist || []).map(h => '<br>' + fr(h.date) + ' : ' + esc(h.res) + (h.note ? ' – ' + esc(h.note) : '')).join('') + '</div>' : '') +
    (c.tel ? '<div class="row"><span class="tel num" id="telTxt">' + esc(c.tel) + '</span></div>' +
    '<div class="row"><a class="btn call" href="tel:' + esc(c.tel.replace(/\s/g, '')) + '">Appeler</a><button id="cp">Copier le numéro</button></div>' : '<div class="note small">Pas de numéro pour cet établissement : cherchez-le (lien ci-dessous), notez-le, puis appelez.</div>') +
    '<details class="script"' + (mineToday() < 3 ? ' open' : '') + '><summary><b>Ce que je dis</b></summary>' + script(c) + '</details>' +
    '<div><div class="eyebrow" style="margin-bottom:8px">Résultat de l’appel</div><div class="res" id="resBtns">' + L.map(([r, t], i) => '<button class="' + t + '" data-r="' + esc(r) + '"><span class="kb">' + (i + 1) + '</span>' + esc(r) + '</button>').join('') + '</div></div>' +
    '<div class="row" id="more">' +
      '<label class="f">Personne jointe<input id="fPers" autocomplete="off" placeholder="Nom, fonction"></label>' +
      '<label class="f" id="wDate" hidden>Date de rappel ou de rendez-vous<input type="date" id="fDate"></label>' +
      (c.k === 'S' ? '<label class="f" id="wMail" hidden>Adresse mail obtenue<input id="fMail" type="email" autocomplete="off"></label>' : '') +
      '<label class="f" style="flex-basis:100%">Mes notes pendant l’appel<textarea id="fNote" rows="4" placeholder="Qui j’ai eu, ce qui a été dit, la suite à donner…"></textarea></label>' +
    '</div>' + numBlock(c) +
    '<div class="row" style="justify-content:space-between"><div class="row">' + (undo ? '<button id="undo">Annuler le dernier</button>' : '') + '</div><div class="row">' + (single ? '<a class="btn" href="#accueil">Fermer</a>' : '<button id="skip">Passer</button>') + '<button class="primary" id="ok" disabled>Enregistrer et suivant</button></div></div>' +
    '</div>';
  if (!single) window.scrollTo({ top: 0 });
  if (document.activeElement && !z.contains(document.activeElement) && /^(BUTTON|A)$/.test(document.activeElement.tagName)) document.activeElement.blur();
  let pick = null;
  try { const dn = (ls.drafts || {})[id]; if (dn) $('fNote').value = dn; } catch (e) {}
  $('fNote').addEventListener('input', () => { ls.drafts = ls.drafts || {}; ls.drafts[id] = $('fNote').value; save(); });
  if ($('cp')) $('cp').onclick = async () => { try { await navigator.clipboard.writeText(c.tel); toast('Numéro copié'); } catch (e) { const r = document.createRange(); r.selectNodeContents($('telTxt')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); toast('Numéro sélectionné : copiez-le'); } };
  $('resBtns').onclick = e => { const b = e.target.closest('button'); if (!b) return; pick = b.dataset.r;
    $('resBtns').querySelectorAll('button').forEach(x => x.classList.toggle('sel', x === b));
    const nd = NEEDDATE.includes(pick); $('wDate').hidden = !nd; if (nd && !$('fDate').value) $('fDate').value = addDays(pick === 'Joint – à rappeler' ? 7 : 3);
    if ($('wMail')) $('wMail').hidden = pick !== 'Adresse mail obtenue'; $('ok').disabled = false; };
  const ns = $('nSave'); if (ns) ns.onclick = async () => { if (await saveNum(c, $('nTel').value, false)) renderCard(); };
  const sk = $('skip'); if (sk) sk.onclick = () => { if (nxMode) { ls.passes = ls.passes || {}; ls.passes[id] = Date.now(); save(); Q.push(Q.splice(qi, 1)[0]); if (Q.length === 1) toast('C’est le dernier établissement de la liste'); } else qi++; renderCard(); };
  const un = $('undo'); if (un) un.onclick = doUndo;
  $('ok').onclick = () => record(c, pick);
}
function numBlock(c) {
  if (!NUM_OK) return c.tel ? '' : '<p class="muted small">L’enregistrement des numéros n’est pas encore activé (Alexandre doit lancer 05_ameliorations.sql dans Supabase).</p>';
  return '<details class="script"' + (c.tel ? '' : ' open') + '><summary><b>' + (c.tel ? 'Corriger le numéro' : 'Ajouter le numéro') + '</b></summary><div class="row" style="margin-top:8px;align-items:flex-end"><label class="f">Numéro<input id="nTel" type="tel" autocomplete="off" value="' + esc(c.tel) + '"></label><button id="nSave">Enregistrer le numéro</button><a class="btn" target="_blank" rel="noopener" href="' + esc(searchUrl(c)) + '">Chercher sur le web</a></div></details>';
}

// ---------- appel suivant : un seul bouton, le plus proche d'abord
let nxMode = false;
const km = (a, b) => { const A = CEN[a], B = CEN[b]; if (!A || !B) return 9999; const R = 6371, r = Math.PI / 180, dLa = (B[1] - A[1]) * r, dLo = (B[0] - A[0]) * r; const h = Math.sin(dLa / 2) ** 2 + Math.cos(A[1] * r) * Math.cos(B[1] * r) * Math.sin(dLo / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(h))); };
const nxSet = () => ({ dep: ls.nxDep || '', ordre: ls.nxOrdre || 'proche', list: ls.nxList || 'RS' });
function nxPool() {
  const s = nxSet(), pas = ls.passes || {};
  const p = ALL.filter(c => s.list.includes(c.k) && toCall(c));
  const d = {}; p.forEach(c => { if (!(c.dep in d)) d[c.dep] = s.dep ? km(s.dep, c.dep) : 0; });
  return p.sort((a, b) => (pas[a.id] || 0) - (pas[b.id] || 0) ||
    (s.ordre === 'ancien' ? (a.env || '9').localeCompare(b.env || '9') || d[a.dep] - d[b.dep] : d[a.dep] - d[b.dep] || (a.env || '9').localeCompare(b.env || '9')) ||
    (a.ville || '').localeCompare(b.ville || '', 'fr') || a.nom.localeCompare(b.nom, 'fr'));
}
function nxInfo() {
  const s = nxSet(), n = ALL.filter(c => s.list.includes(c.k) && toCall(c)).length, pas = Object.keys(ls.passes || {}).filter(id => C[id] && toCall(C[id])).length;
  $('nxN').textContent = n; $('nxS').textContent = 'à appeler' + (s.dep ? ' · en partant du ' + depTxt(s.dep) : '') + (pas ? ' · ' + pas + ' passé' + (pas > 1 ? 's' : '') + ' (en fin de liste)' : '');
  if (!s.dep) $('nxS').textContent += ' · choisissez votre département dans les réglages';
}
function nxFillSettings() {
  const deps = [...new Set(ALL.map(c => c.dep))].filter(Boolean).sort();
  $('nxDep').innerHTML = '<option value="">—</option>' + deps.map(d => '<option value="' + d + '">' + esc(depTxt(d)) + '</option>').join('');
  const s = nxSet(); $('nxDep').value = s.dep; $('nxOrdre').value = s.ordre; $('nxList').value = s.list;
}
function nxStart() { findMode = false; single = null; nxMode = true; Q = nxPool().map(c => c.id); qi = 0; $('nxPanel').hidden = true; $('nxBar').hidden = false; $('setupD').hidden = true; renderCard(); }
function nxStop() { nxMode = false; Q = []; qi = 0; $('cardZone').innerHTML = ''; $('nxPanel').hidden = false; $('nxBar').hidden = true; $('setupD').hidden = false; nxInfo(); }

// ---------- touche ludique : série de jours, célébrations
function streak() {
  const days = new Set();
  allCalls().forEach(x => { if (isMine(x.a)) days.add(x.a.date); (x.a.hist || []).forEach(h => { if ((h.par || '').toLowerCase() === me.email) days.add(h.date); }); });
  const d = new Date(today + 'T12:00'); if (!days.has(today)) d.setDate(d.getDate() - 1);
  let n = 0; for (;;) { const s = d.toISOString().slice(0, 10); if (d.getDay() === 0 || d.getDay() === 6) { if (days.has(s)) n++; d.setDate(d.getDate() - 1); continue; } if (!days.has(s)) break; n++; d.setDate(d.getDate() - 1); if (n > 365) break; }
  return n;
}
function celebrate(title, sub) {
  const o = document.createElement('div'); o.className = 'party'; o.setAttribute('role', 'status');
  const colors = ['#e08a1e', '#0f6b5c', '#ffd59a', '#1f8a4c', '#3fbfa6'];
  o.innerHTML = '<div class="party-card"><b>' + esc(title) + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</div>' +
    (matchMedia('(prefers-reduced-motion: reduce)').matches ? '' : Array.from({ length: 26 }, (_, i) => '<i style="--x:' + (Math.cos(i / 26 * 6.283) * (90 + (i % 3) * 40)).toFixed(0) + 'px;--y:' + (Math.sin(i / 26 * 6.283) * (70 + (i % 4) * 30) - 40).toFixed(0) + 'px;--r:' + (i * 47 % 360) + 'deg;background:' + colors[i % 5] + '"></i>').join(''));
  document.body.appendChild(o); o.addEventListener('click', () => o.remove()); setTimeout(() => o.remove(), 2400);
}
function cheer(res) {
  const n = mineToday(), goal = +(ls.goal || 150);
  setTimeout(() => {
    if (res === 'Joint – intéressé (RDV)') celebrate('Rendez-vous décroché !', 'Bravo, c’est noté dans la fiche.');
    else if (n === goal) celebrate('Objectif du jour atteint !', n + ' appels aujourd’hui.');
    else if (n && n % 10 === 0) toast('Déjà ' + n + ' appels aujourd’hui, belle série');
  }, 700);
}
function renderFind() { const z = $('cardZone'); const id = Q[qi];
  if (!id) { z.innerHTML = Q.length ? '<div class="card"><h2>Liste terminée</h2><p>Plus aucun numéro à chercher dans cette sélection.</p><div class="row"><a class="btn primary" href="#accueil">Revenir à l’accueil</a><button id="again">Nouvelle sélection</button></div></div>' : ''; const ag = $('again'); if (ag && nxMode) { ag.onclick = nxStop; } else if (ag) ag.onclick = () => { Q = []; findMode = false; renderCard(); poolInfo(); }; return; }
  const c = C[id];
  z.innerHTML = '<div class="card"><div class="row" style="justify-content:space-between"><span class="kind">Numéro à chercher</span><span class="muted small num">' + (qi + 1) + ' sur ' + Q.length + '</span></div>' +
    '<div><h2>' + esc(c.nom) + '</h2><div class="muted">' + esc(depLabel(c)) + '</div></div>' +
    (c.qui ? '<div><span class="eyebrow">Mail adressé à</span><div>' + esc(c.qui) + '</div></div>' : '') +
    (c.mail ? '<div><span class="eyebrow">Adresse mail connue</span><div>' + esc(c.mail) + '</div></div>' : '') +
    '<div class="row"><a class="btn call" target="_blank" rel="noopener" href="' + esc(searchUrl(c)) + '">Chercher sur le web</a></div>' +
    '<label class="f">Numéro trouvé<input id="nTel" type="tel" autocomplete="off" placeholder="05 61 00 00 00"></label>' +
    '<div class="row" style="justify-content:space-between"><button id="nNone">Introuvable</button><div class="row"><button id="nSkip">Passer</button><button class="primary" id="nSave">Enregistrer et suivant</button></div></div></div>';
  $('nSave').onclick = async () => { if (await saveNum(c, $('nTel').value, false)) { qi++; renderFind(); } };
  $('nNone').onclick = async () => { if (await saveNum(c, '', true)) { qi++; renderFind(); } };
  $('nSkip').onclick = () => { qi++; renderFind(); };
}
async function record(c, res) { if (!res) return; const prev = A[c.id] ? JSON.parse(JSON.stringify(A[c.id])) : null;
  const hist = (prev && prev.res ? [{ res: prev.res, date: prev.date || '', par: prev.par || '', note: prev.note || '', pers: prev.pers || '' }].concat(prev.hist || []) : []).slice(0, 10);
  const body = { res, date: today, par: me.email, maj: new Date().toISOString(), pers: $('fPers').value.trim(), note: $('fNote').value.trim(), suite: '', rappel: NEEDDATE.includes(res) ? ($('fDate').value || '') : '', mail: $('fMail') ? $('fMail').value.trim() : '', hist };
  $('ok').disabled = true;
  const r = await send({ table: 'appels', op: 'upsert', row: toRow(c.id, body) });
  if (r.error) { toast('Enregistrement impossible pour le moment : réessayez dans un instant.'); $('ok').disabled = false; return; }
  A[c.id] = body; sess.n++; cheer(body.res); if (ls.passes && ls.passes[c.id]) { delete ls.passes[c.id]; save(); } undo = { id: c.id, prev }; toast(r.queued ? 'Hors connexion : appel gardé, envoi dès le retour du réseau' : 'Appel enregistré');
  if (ls.drafts && ls.drafts[c.id]) { delete ls.drafts[c.id]; save(); }
  if (single) { single = null; location.hash = 'accueil'; return; }
  qi++; renderCard(); }
async function doUndo() { if (!undo) return; const u = undo; undo = null;
  const r = await send(u.prev ? { table: 'appels', op: 'upsert', row: toRow(u.id, u.prev) } : { table: 'appels', op: 'delete', key: 'etab_id', val: u.id });
  if (r.error) { toast('Annulation impossible pour le moment.'); return; }
  if (u.prev) A[u.id] = u.prev; else delete A[u.id]; sess.n = Math.max(0, sess.n - 1);
  if (!single) { const k = Q.indexOf(u.id); if (k >= 0) qi = k; } toast('Dernier appel annulé'); renderCard(); }

// ---------- carte
const NAMES = {}; let mapDrawn = false, selDep = null, GEO = '';
const K = Math.cos(46.6 * Math.PI / 180), M = { x0: -5.3, x1: 9.7, y0: 41.25, y1: 51.2 }, S = Math.min(760 / ((M.x1 - M.x0) * K), 960 / (M.y1 - M.y0));
const pm = (lon, lat) => [20 + (lon - M.x0) * K * S, 20 + (M.y1 - lat) * S];
const DOM = { '971': { n: 'Guadeloupe', b: [-61.85, 15.8, -61.0, 16.55] }, '972': { n: 'Martinique', b: [-61.25, 14.38, -60.8, 14.9] }, '973': { n: 'Guyane', b: [-54.7, 2.1, -51.6, 5.8] }, '974': { n: 'La Réunion', b: [55.2, -21.4, 55.85, -20.85] }, '976': { n: 'Mayotte', b: [45.0, -13.02, 45.32, -12.62] } };
const IN = [['971', 800, 40], ['972', 800, 215], ['973', 800, 390], ['974', 800, 565], ['976', 800, 740]], BOX = 170;
IN.forEach(([c, x, y]) => { const o = DOM[c], b = o.b, kk = Math.cos(((b[1] + b[3]) / 2) * Math.PI / 180), w = (b[2] - b[0]) * kk, h = b[3] - b[1], s = (BOX - 30) / Math.max(w, h); o.f = (lon, lat) => [x + 15 + (BOX - 30 - w * s) / 2 + (lon - b[0]) * kk * s, y + 22 + (BOX - 30 - h * s) / 2 + (b[3] - lat) * s]; });
const IDF = ['75', '77', '78', '91', '92', '93', '94', '95'], IB = { x: 20, y: 600, w: 215, h: 215, b: [1.42, 48.1, 3.57, 49.25] };
(function () { const b = IB.b, kk = Math.cos(48.7 * Math.PI / 180), w = (b[2] - b[0]) * kk, h = b[3] - b[1], s = (IB.w - 20) / Math.max(w, h); IB.f = (lon, lat) => [IB.x + 10 + (IB.w - 20 - w * s) / 2 + (lon - b[0]) * kk * s, IB.y + 24 + (IB.h - 30 - h * s) / 2 + (b[3] - lat) * s]; })();
const proj = (d, lon, lat) => DOM[d] ? DOM[d].f(lon, lat) : pm(lon, lat);
const NS = 'http://www.w3.org/2000/svg', el = (t, a) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
const GP = {}, GP2 = {}, CEN = {};
function parseGeo(g) { g.split('\n').forEach(line => { if (!line) return; const [c, n, m, r] = line.split('|'); NAMES[c] = n; const mult = +m; let d = '', d2 = ''; const zi = IDF.includes(c);
  let sx = 0, sy = 0, sn = 0;
  r.split(';').forEach(ring => { let X = 0, Y = 0; ring.split(' ').forEach((pr, i) => { const [a, b] = pr.split(',').map(Number); X += a; Y += b; sx += X / mult; sy += Y / mult; sn++; const [px, py] = proj(c, X / mult, Y / mult); d += (i ? 'L' : 'M') + px.toFixed(1) + ',' + py.toFixed(1); if (zi) { const [qx, qy] = IB.f(X / mult, Y / mult); d2 += (i ? 'L' : 'M') + qx.toFixed(1) + ',' + qy.toFixed(1); } }); d += 'Z'; if (zi) d2 += 'Z'; });
  GP[c] = d; if (zi) GP2[c] = d2; if (sn) CEN[c] = [sx / sn, sy / sn]; }); }
const geoReady = fetch('departements.txt').then(r => r.text()).then(t => { GEO = t; parseGeo(t); }).catch(() => {});
const STEPS = ['var(--land-0)', 'color-mix(in srgb, var(--accent) 25%, var(--land))', 'color-mix(in srgb, var(--accent) 50%, var(--land))', 'color-mix(in srgb, var(--accent) 75%, var(--land))', 'var(--accent)'];
['l1', 'l2', 'l3', 'l4'].forEach((id, i) => $(id).style.background = STEPS[i + 1]);
function depStats() { const s = {}; ALL.forEach(c => { const o = s[c.dep] || (s[c.dep] = { n: 0, a: 0, t: 0 }); o.n++; if (A[c.id]) o.a++; if (toCall(c)) o.t++; }); return s; }
async function drawMap() { await geoReady; const st = depStats(); const gd = $('deps');
  if (!mapDrawn && GEO) { mapDrawn = true; const gi = $('insets');
    IN.forEach(([c, x, y]) => { gi.appendChild(el('rect', { x, y, width: BOX, height: BOX, rx: 6, class: 'inset-frame' })); const t = el('text', { x: x + 10, y: y + 16, class: 'inset-lbl' }); t.textContent = DOM[c].n; gi.appendChild(t); });
    gi.appendChild(el('rect', { x: IB.x, y: IB.y, width: IB.w, height: IB.h, rx: 6, class: 'inset-frame' })); const t = el('text', { x: IB.x + 10, y: IB.y + 16, class: 'inset-lbl' }); t.textContent = 'Île-de-France'; gi.appendChild(t);
    Object.keys(GP).forEach(c => gd.appendChild(el('path', { d: GP[c], class: 'dep' + ((c === '11' || c === '31') ? ' excl' : ''), 'data-c': c, tabindex: 0, role: 'button', 'aria-label': NAMES[c] })));
    Object.keys(GP2).forEach(c => gd.appendChild(el('path', { d: GP2[c], class: 'dep', 'data-c': c, 'aria-hidden': 'true' })));
    gd.addEventListener('click', e => { const p = e.target.closest('.dep'); if (p && !p.classList.contains('excl')) depPanel(p.dataset.c); });
    gd.addEventListener('keydown', e => { if (e.key === 'Enter') { const p = e.target.closest('.dep'); if (p) depPanel(p.dataset.c); } }); }
  gd.querySelectorAll('.dep').forEach(p => { const o = st[p.dataset.c]; const r = o && o.n ? o.a / o.n : 0; p.style.fill = !o ? 'var(--land)' : STEPS[r === 0 ? 0 : r < .25 ? 1 : r < .5 ? 2 : r < .75 ? 3 : 4]; p.classList.toggle('sel', p.dataset.c === selDep); });
  depPanel(selDep); }
function depPanel(c) { selDep = c; const st = depStats(); const P = $('depPanel');
  $('deps').querySelectorAll('.dep').forEach(p => p.classList.toggle('sel', p.dataset.c === c));
  if (!c) { const tot = ALL.length, a = ALL.filter(x => A[x.id]).length;
    const top = Object.entries(st).filter(([d, o]) => o.t).sort((x, y) => y[1].t - x[1].t).slice(0, 8);
    P.innerHTML = '<h2>France entière</h2><p class="big num" style="margin:12px 0 4px">' + a + ' <span class="muted" style="font-size:18px">/ ' + tot + '</span></p><p class="muted small">établissements déjà appelés</p><div class="gauge"><i style="width:' + (tot ? a / tot * 100 : 0) + '%"></i></div><h3 style="margin-top:18px">Là où il reste le plus d’appels</h3><ul class="list small">' + top.map(([d, o]) => '<li><span>' + d + ' – ' + esc(NAMES[d] || '') + '</span><b class="num">' + o.t + '</b></li>').join('') + '</ul>'; return; }
  const o = st[c] || { n: 0, a: 0, t: 0 }; const list = ALL.filter(x => x.dep === c);
  P.innerHTML = '<div class="eyebrow">' + c + '</div><h2>' + esc(NAMES[c] || c) + '</h2><p class="muted small" style="margin:8px 0">' + o.a + ' appelé' + (o.a > 1 ? 's' : '') + ' sur ' + o.n + ' · ' + o.t + ' à appeler</p><div class="gauge"><i style="width:' + (o.n ? o.a / o.n * 100 : 0) + '%"></i></div>' +
    '<div class="row" style="margin:14px 0"><button class="primary" id="depGo"' + (o.t ? '' : ' disabled') + '>Lancer une séance ici</button><button id="depAll">Toute la France</button></div>' +
    '<ul class="list small">' + list.sort((x, y) => (A[x.id] ? 1 : 0) - (A[y.id] ? 1 : 0) || x.nom.localeCompare(y.nom, 'fr')).slice(0, 80).map(x => '<li><div><b>' + esc(x.nom) + '</b><div class="muted">' + (x.k === 'R' ? 'Relance après mail' : 'Sans mail') + (A[x.id] ? ' · ' + esc(A[x.id].res) : '') + '</div></div>' + (x.tel ? '<button data-open="' + x.id + '">Fiche</button>' : '<span class="chip">Pas de numéro</span>') + '</li>').join('') + '</ul>' + (list.length > 80 ? '<p class="muted small">Et ' + (list.length - 80) + ' autres : lancez une séance pour les voir un par un.</p>' : '');
  $('depAll').onclick = () => depPanel(null);
  $('depGo').onclick = () => { const any = ALL.find(x => x.dep === c); $('selReg').value = any.reg; ls.reg = any.reg; fillDeps(); $('selDep').value = c; ls.dep = c; $('selList').value = 'RS'; findMode = false; save(); poolInfo(); location.hash = 'seance'; single = null; Q = pool().map(x => x.id); qi = 0; setTimeout(renderCard, 0); }; }

// ---------- campagne (mail 2Avenir) : d'abord les adresses en échec, puis les structures sans réponse au mail
let CAMP_OK = false, KL = [], KC = {}, KA = {}, kOpen = null, kQueue = [], kUndo = null;
const KRES = [['Adresse mail obtenue', 'g'], ['Mail bien reçu', 'g'], ['Joint – intéressé (RDV)', 'g'], ['Joint – à rappeler', 'w'], ['Message laissé', 'n'], ['Transmis au standard', 'n'], ['Pas intéressé', 'b'], ['Ne plus contacter', 'b'], ['Mauvais numéro', 'b'], ['Injoignable', 'n']];
const KWAIT = 7; // jours après l'envoi du mail avant d'appeler une structure qui n'a pas répondu
function kFromRow(r) { return { maj: r.maj || '', res: r.resultat, date: r.date_appel, pers: r.personne || '', note: r.note || '', rappel: r.rappel || '', mail: r.mail_obtenu || '', tel: r.tel_trouve || '', par: r.par || '', hist: r.hist || [] }; }
function kToRow(id, a) { return { cible_id: id, resultat: a.res, date_appel: a.date, personne: a.pers, note: a.note, rappel: a.rappel || null, mail_obtenu: a.mail || '', tel_trouve: a.tel || '', par: a.par, hist: a.hist || [], maj: new Date().toISOString() }; }
async function loadCampagne() {
  try { const [c, a] = await Promise.all([fetchAll('campagne_cibles', 'id'), fetchAll('campagne_appels', 'cible_id')]);
    KL = c.map(r => ({ id: r.id, etab: r.etab_id || '', reg: r.region || 'Non précisé', dep: r.dep || '', sect: r.secteur || '', nom: r.nom, mail: r.email || '', tel: r.tel || '', st: r.statut, env: r.date_envoi || '' }));
    KL.forEach(c => KC[c.id] = c); KA = {}; a.forEach(r => KA[r.cible_id] = kFromRow(r)); CAMP_OK = true;
  } catch (e) { CAMP_OK = false; } // tables pas encore créées : le reste de l'appli fonctionne normalement
}
const kTel = c => (KA[c.id] && KA[c.id].tel) || c.tel;
const kSansRep = c => c.st === 'envoye' && c.env && c.env <= addDays(-KWAIT);
const kCible = c => c.st === 'echec' || kSansRep(c);
function kDone(c) { const a = KA[c.id]; if (!a) return false; if (a.rappel) return a.rappel > today; if (RETRY.includes(a.res)) return a.date > addDays(-7); return true; }
function kKind(c) { return c.st === 'echec' ? 'Adresse en échec' : c.st === 'envoye' ? (kSansRep(c) ? 'Sans réponse au mail' : 'Mail envoyé le ' + fr(c.env)) : c.st === 'repondu' ? 'A répondu' : 'Mail pas encore envoyé'; }
function kPool() { const l = $('kList').value, r = $('kReg').value, s = $('kSearch').value.trim().toLowerCase();
  const p = KL.filter(c => (!r || c.reg === r) && (!s || (c.nom + ' ' + c.dep + ' ' + c.mail).toLowerCase().includes(s)) && (
    l === 'todo' ? kCible(c) && !kDone(c) : l === 'echec' ? c.st === 'echec' : l === 'sansrep' ? kSansRep(c) : l === 'rappel' ? KA[c.id] && KA[c.id].rappel : l === 'faits' ? !!KA[c.id] : true));
  p.sort((a, b) => (a.st === 'echec' ? 0 : 1) - (b.st === 'echec' ? 0 : 1) || (kTel(a) ? 0 : 1) - (kTel(b) ? 0 : 1) || a.reg.localeCompare(b.reg, 'fr') || a.dep.localeCompare(b.dep) || a.nom.localeCompare(b.nom, 'fr'));
  return p; }
function renderCampagne() {
  if (!CAMP_OK) { $('kMissing').hidden = false; $('kMain').hidden = true; return; }
  $('kMissing').hidden = true; $('kMain').hidden = !!kOpen; $('kCard').hidden = !kOpen; if (kOpen) return;
  if (INFOS.campagne_titre) $('kTitle').textContent = INFOS.campagne_titre;
  const ech = KL.filter(c => c.st === 'echec'), sr = KL.filter(kSansRep), vals = Object.values(KA);
  $('kStats').innerHTML = [['Adresses en échec à appeler', ech.filter(c => !kDone(c)).length], ['Sans réponse à appeler', sr.filter(c => !kDone(c)).length], ['Appels notés', vals.length], ['Adresses recueillies', vals.filter(a => a.mail).length]].map(([l, v]) => '<div class="stat"><div class="big num">' + v + '</div><div class="muted small">' + l + '</div></div>').join('');
  const env = KL.filter(c => c.st === 'envoye' && !kSansRep(c)).length;
  $('kInfo').textContent = env ? env + ' structure' + (env > 1 ? 's' : '') + ' ont reçu le mail il y a moins de ' + KWAIT + ' jours : elles apparaîtront ici si elles ne répondent pas.' : '';
  const p = kPool(), max = 150;
  $('kCount').textContent = p.length + ' structure' + (p.length > 1 ? 's' : '');
  $('kRows').innerHTML = p.slice(0, max).map(c => { const a = KA[c.id]; const t = kTel(c);
    return '<li><div><b>' + esc(c.nom) + '</b><div class="muted">' + esc((NAMES[c.dep] ? c.dep + ' – ' + NAMES[c.dep] : c.dep) + (c.sect ? ' · ' + c.sect : '')) + '</div><div class="small"><span class="chip' + (c.st === 'echec' ? ' late' : '') + '">' + esc(kKind(c)) + '</span>' + (a ? ' <span class="muted">' + fr(a.date) + ' : ' + esc(a.res) + (a.rappel ? ' · rappel le ' + fr(a.rappel) : '') + '</span>' : '') + '</div></div>' +
      (t ? '' : '<span class="chip">Pas de numéro</span>') + '<button data-kopen="' + c.id + '">Fiche</button></li>'; }).join('') || '<li class="muted">Aucune structure dans cette sélection.</li>';
  $('kMore').textContent = p.length > max ? 'Et ' + (p.length - max) + ' autres : affinez avec la région ou la recherche.' : '';
  $('kUndo').hidden = !kUndo; }
function kScript(c) { const nm = me.prenom ? me.prenom + (me.prenom === 'Antoine' ? ' Gadiou' : me.prenom === 'Alexandre' ? ' Bigot' : me.prenom === 'Sybille' ? ' Deterpigny' : '') : 'Antoine Gadiou';
  const deb = '« Bonjour, ' + esc(nm) + ', de 2A Formation, organisme de formation du travail social certifié Qualiopi. ';
  const fin = '<p class="muted small">Aucun prix, aucun chiffre de temps gagné, aucune situation réelle. Si on vous donne une adresse, notez-la bien épelée.</p>';
  if (c.st === 'echec') return '<p>' + deb + 'Nous avons voulu adresser à la direction un mail de présentation de 2Avenir, le logiciel de 2A Formation, mais il n’a pas pu être remis à l’adresse que nous avions. À quelle adresse puis-je l’envoyer ? »</p>' + fin;
  return '<p>' + deb + (c.env ? 'Je vous ai envoyé le ' + fr(c.env) + ' ' : 'Je vous ai envoyé ') + 'un mail pour vous présenter 2Avenir, le logiciel de 2A Formation. Je voulais m’assurer qu’il vous était bien parvenu. Pourriez-vous me passer la personne de la direction qui pourrait être concernée ? »</p>' + fin; }
function kOpenCard(id, queue) { kOpen = id; if (queue) kQueue = queue; location.hash = 'campagne'; renderCampagne(); kCardRender(); window.scrollTo(0, 0); }
function kCardRender() { const c = KC[kOpen]; if (!c) { kOpen = null; renderCampagne(); return; }
  const a = KA[c.id] || {}, t = kTel(c), main = c.etab && A[c.etab]; const pos = kQueue.indexOf(c.id);
  $('kCard').innerHTML = '<div class="card">' +
    '<div class="row" style="justify-content:space-between"><span class="kind">' + esc(kKind(c)) + '</span><span class="muted small num">' + (pos >= 0 ? 'Structure ' + (pos + 1) + ' sur ' + kQueue.length : '') + '</span></div>' +
    '<div><h2>' + esc(c.nom) + '</h2><div class="muted">' + esc((NAMES[c.dep] || c.dep) + (c.sect ? ' · ' + c.sect : '')) + '</div></div>' +
    (c.mail ? '<div><span class="eyebrow">' + (c.st === 'echec' ? 'Adresse en échec' : 'Adresse du mail') + '</span><div>' + esc(c.mail) + '</div></div>' : '') +
    (a.res ? '<div class="note small"><b>Appels de la campagne</b><br>' + fr(a.date) + ' : <b>' + esc(a.res) + '</b> (' + esc(nom(a.par)) + ')' + (a.pers ? ' · ' + esc(a.pers) : '') + (a.mail ? ' · adresse : ' + esc(a.mail) : '') + (a.note ? ' – ' + esc(a.note) : '') + (a.hist || []).map(h => '<br>' + fr(h.date) + ' : ' + esc(h.res) + (h.note ? ' – ' + esc(h.note) : '')).join('') + '</div>' : '') +
    (main ? '<div class="note small"><b>Déjà appelée pour la prospection</b><br>' + fr(main.date) + ' : ' + esc(main.res) + (main.note ? ' – ' + esc(main.note) : '') + '</div>' : '') +
    (t ? '<div class="row"><span class="tel num" id="kTelTxt">' + esc(t) + '</span></div><div class="row"><a class="btn call" href="tel:' + esc(t.replace(/\s/g, '')) + '">Appeler</a><button id="kCp">Copier le numéro</button></div>'
       : '<div class="note small">Pas de numéro connu : cherchez-le sur le site de la structure, puis notez-le ci-dessous.</div>') +
    '<details class="script" open><summary><b>Ce que je dis</b></summary>' + kScript(c) + '</details>' +
    '<div><div class="eyebrow" style="margin-bottom:8px">Résultat de l’appel</div><div class="res" id="kRes">' + KRES.map(([r, s], i) => '<button class="' + s + '" data-r="' + esc(r) + '"><span class="kb">' + (i + 1) + '</span>' + esc(r) + '</button>').join('') + '</div></div>' +
    '<div class="row">' +
      '<label class="f">Personne jointe<input id="kPers" autocomplete="off" placeholder="Nom, fonction"></label>' +
      '<label class="f">Nouvelle adresse mail recueillie<input id="kMail" type="email" autocomplete="off" placeholder="prenom.nom@structure.fr"></label>' +
      (t ? '' : '<label class="f">Numéro trouvé<input id="kTelIn" type="tel" autocomplete="off"></label>') +
      '<label class="f">À rappeler le<input type="date" id="kDate"></label>' +
      '<label class="f" style="flex-basis:100%">Mes notes pendant l’appel<textarea id="kNote" rows="4" placeholder="Qui j’ai eu, ce qui a été dit, la suite à donner…"></textarea></label>' +
    '</div>' +
    '<div class="row" style="justify-content:flex-end"><button id="kClose">Revenir à la liste</button>' + (pos >= 0 && pos < kQueue.length - 1 ? '<button id="kSkip">Passer</button>' : '') + '<button class="primary" id="kOk" disabled>Enregistrer</button></div></div>';
  let pick = null;
  try { const dn = (ls.kdrafts || {})[c.id]; if (dn) $('kNote').value = dn; } catch (e) {}
  $('kNote').addEventListener('input', () => { ls.kdrafts = ls.kdrafts || {}; ls.kdrafts[c.id] = $('kNote').value; save(); });
  const cp = $('kCp'); if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText(t); toast('Numéro copié'); } catch (e) { toast('Copie impossible : sélectionnez le numéro'); } };
  $('kRes').onclick = e => { const b = e.target.closest('button'); if (!b) return; pick = b.dataset.r;
    $('kRes').querySelectorAll('button').forEach(x => x.classList.toggle('sel', x === b));
    if (NEEDDATE.includes(pick) && !$('kDate').value) $('kDate').value = addDays(pick === 'Joint – à rappeler' ? 7 : 3);
    $('kOk').disabled = false; };
  $('kClose').onclick = () => { kOpen = null; renderCampagne(); };
  const sk = $('kSkip'); if (sk) sk.onclick = () => kOpenCard(kQueue[pos + 1]);
  $('kOk').onclick = () => kRecord(c, pick); }
async function kRecord(c, res) { if (!res) return; const prev = KA[c.id] ? JSON.parse(JSON.stringify(KA[c.id])) : null;
  const mail = $('kMail').value.trim(); if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { toast('L’adresse mail semble incomplète : vérifiez-la.'); return; }
  const hist = (prev && prev.res ? [{ res: prev.res, date: prev.date || '', par: prev.par || '', note: prev.note || '', pers: prev.pers || '' }].concat(prev.hist || []) : []).slice(0, 10);
  const body = { res, date: today, par: me.email, maj: new Date().toISOString(), pers: $('kPers').value.trim(), note: $('kNote').value.trim(), rappel: $('kDate').value || '', mail: mail || (prev && prev.mail) || '', tel: ($('kTelIn') ? $('kTelIn').value.trim() : '') || (prev && prev.tel) || '', hist };
  $('kOk').disabled = true;
  const r = await send({ table: 'campagne_appels', op: 'upsert', row: kToRow(c.id, body) });
  if (r.error) { toast('Enregistrement impossible pour le moment : réessayez dans un instant.'); $('kOk').disabled = false; return; }
  KA[c.id] = body; cheer(body.res); kUndo = { id: c.id, prev }; toast(r.queued ? 'Hors connexion : appel gardé, envoi dès le retour du réseau' : 'Appel enregistré'); sess.n++;
  if (ls.kdrafts && ls.kdrafts[c.id]) { delete ls.kdrafts[c.id]; save(); }
  const pos = kQueue.indexOf(c.id);
  if (pos >= 0 && pos < kQueue.length - 1) kOpenCard(kQueue[pos + 1]); else { kOpen = null; renderCampagne(); } }
async function kDoUndo() { if (!kUndo) return; const u = kUndo; kUndo = null;
  const r = await send(u.prev ? { table: 'campagne_appels', op: 'upsert', row: kToRow(u.id, u.prev) } : { table: 'campagne_appels', op: 'delete', key: 'cible_id', val: u.id });
  if (r.error) { toast('Annulation impossible pour le moment.'); return; }
  if (u.prev) KA[u.id] = u.prev; else delete KA[u.id]; sess.n = Math.max(0, sess.n - 1); toast('Dernier appel annulé'); renderCampagne(); }

// ---------- travail à deux : demandes (tâches), clients modifiables, formations, notes (script SQL 06)
let TA = [], FO = [], FI = [], NO = [], TRAVAIL_OK = false, CLI_EDIT = false, taLoaded = false;
let tOpen = null, cOpen = null, fOpen = null, nArm = null, prefill = null, tNew = new Set(), tType = 'Devis';
const uid = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const nowIso = () => new Date().toISOString();
const dateOnly = s => /^\d{4}-\d{2}-\d{2}/.test(s || '') ? String(s).slice(0, 10) : '';
const isMe = p => !!me.prenom && norm(p).includes(norm(me.prenom));
const fdt = d => { const x = new Date(d); return isNaN(x) ? '' : x.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' à ' + x.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); };
const MISS = '<h2>Pas encore activé</h2><p class="muted">Alexandre doit lancer une fois le script 06_travail.sql dans Supabase (SQL Editor). Rien d’autre ne change d’ici là.</p>';
const TYPES = ['Devis', 'Formation', 'Autre'];

function notifyNew(old, neu) {
  if (taLoaded) {
    const prev = {}; old.forEach(t => prev[t.id] = t);
    neu.forEach(t => { const p = prev[t.id]; let msg = '';
      if (t.pour === me.prenom && t.de && t.de !== me.prenom && t.de !== 'Test' && !t.vu && !p) msg = 'Nouvelle demande de ' + t.de + ' : ' + t.titre;
      else if (t.de === me.prenom && t.fait && t.fait_par !== me.prenom && p && !p.fait) msg = t.fait_par + ' a terminé : ' + t.titre;
      if (msg) { toast(msg); try { if (window.Notification && Notification.permission === 'granted' && document.hidden) new Notification('2A Travail', { body: msg }); } catch (e) {} } });
  }
  taLoaded = true;
}
async function loadTravail() {
  try {
    const [t, f, fi, n] = await Promise.all([fetchAll('taches', 'cree_le'), fetchAll('formations', 'cree_le'), fetchAll('formation_items', 'ordre'), fetchAll('notes', 'cree_le')]);
    notifyNew(TA, t); TA = t; FO = f; FI = fi; NO = n; TRAVAIL_OK = true;
  } catch (e) { TRAVAIL_OK = false; }
  try { const r = await sb.from('clients').select('maj').limit(1); CLI_EDIT = !r.error; } catch (e) { CLI_EDIT = false; }
}
let rlT;
function watchTravail() { ['taches', 'formations', 'formation_items', 'notes', 'clients', 'formation_depenses', 'reglages'].forEach(t => sb.channel('w_' + t).on('postgres_changes', { event: '*', schema: 'public', table: t }, () => { clearTimeout(rlT); rlT = setTimeout(reloadTravail, 500); }).subscribe()); }
async function reloadTravail() { try { await loadTravail(); await loadDepenses(); await loadReglages(); CLI = await fetchAll('clients', 'ordre'); } catch (e) {} refreshCurrent(); depLive(); }

const incoming = () => TA.filter(t => !t.fait && t.pour === me.prenom);
const unseen = () => TA.filter(t => (t.pour === me.prenom && t.de && t.de !== me.prenom && !t.vu) || (t.de === me.prenom && t.fait && t.fait_par !== me.prenom && t.retour_vu === false));
function updateBadge() { const b = $('tBadge'); if (!b) return; const n = TRAVAIL_OK ? unseen().length : 0; b.hidden = !n; b.textContent = n; }
function dueChip(d) { if (!d) return ''; const cl = d < today ? 'late' : d === today ? 'soon' : ''; return '<span class="chip ' + cl + '">' + rel(d) + '</span>'; }
function seg(id, items, cur) { $(id).innerHTML = items.map(([v, l, n]) => '<button data-f="' + v + '" aria-pressed="' + (v === cur) + '">' + esc(l) + (n != null ? ' <span class="num">' + n + '</span>' : '') + '</button>').join(''); }
const pourOptions = sel => Object.values(MEMBRES).map(p => '<option value="' + esc(p) + '"' + (p === sel ? ' selected' : '') + '>' + esc(p === me.prenom ? p + ' (moi)' : p) + '</option>').join('');
async function persist(job, onFail) { const r = await send(job); if (r.error) { toast('Enregistrement impossible pour le moment : réessayez.'); if (onFail) onFail(); return false; } if (r.queued) toast('Hors connexion : gardé, envoi dès le retour du réseau'); return true; }

// ----- demandes (tâches)
function fillTForm() {
  const s = $('tPour'); if (!s.options.length || s.dataset.me !== me.prenom) { const def = Object.values(MEMBRES).find(p => p !== me.prenom) || me.prenom; s.innerHTML = pourOptions(def); s.dataset.me = me.prenom; }
  const cl = [...new Set(CLI.map(r => r.structure).concat(FO.map(f => f.client)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  $('tClients').innerHTML = cl.map(c => '<option value="' + esc(c) + '">').join('');
  document.querySelectorAll('#tType button').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === tType));
  $('tClientLbl').firstChild.textContent = tType === 'Autre' ? 'Structure (si elle est concernée)' : 'Structure concernée';
  $('tDetailLbl').firstChild.textContent = tType === 'Autre' ? 'Ce qu’il y a à faire' : 'Précisions (facultatif)';
}
function taskRow(t) {
  const sent = t.de && t.de !== t.pour;
  return '<li><button class="chk' + (t.fait ? ' on' : '') + '" data-tdone="' + esc(t.id) + '" aria-label="' + (t.fait ? 'Remettre à faire' : 'Marquer comme fait') + '">' + (t.fait ? '✓' : '') + '</button><div><b' + (t.fait ? ' style="text-decoration:line-through;opacity:.6"' : '') + '>' + esc(t.titre) + '</b>' +
    '<div class="muted small">' + (sent ? 'De ' + esc(t.de) + ' pour ' + esc(t.pour) : 'Pour ' + esc(t.pour)) + (t.detail ? ' · ' + esc(t.detail.slice(0, 120)) : '') + (t.fait && t.fait_par ? ' · fait par ' + esc(t.fait_par) + (t.fait_le ? ' le ' + fr(t.fait_le.slice(0, 10)) : '') : '') + '</div></div>' +
    (tNew.has(t.id) ? '<span class="chip ok">Nouveau</span>' : '') + (t.fait ? '' : dueChip(dateOnly(t.echeance))) + '<button data-topen="' + esc(t.id) + '">Modifier</button></li>';
}
function renderTaches() {
  $('tMissing').hidden = TRAVAIL_OK; $('tMain').hidden = !TRAVAIL_OK || !!tOpen; $('tCard').hidden = !tOpen;
  if (!TRAVAIL_OK) return; if (tOpen) return;
  unseen().forEach(t => { tNew.add(t.id); if (t.pour === me.prenom) t.vu = true; else t.retour_vu = true; persist({ table: 'taches', op: 'upsert', row: { ...t } }); });
  updateBadge(); fillTForm();
  if (prefill) { tType = prefill.type || tType; fillTForm(); $('tClient').value = prefill.client || ''; prefill = null; setTimeout(() => $('tDetail').focus(), 50); }
  const f = ls.tf || 'mes', mine = incoming(), env = TA.filter(t => !t.fait && t.de === me.prenom && t.pour !== me.prenom), done = TA.filter(t => t.fait && (t.de === me.prenom || t.pour === me.prenom));
  seg('tSeg', [['mes', 'À faire pour moi', mine.length], ['env', 'Envoyées', env.length], ['faites', 'Faites', done.length]], f);
  let list = f === 'mes' ? mine : f === 'env' ? env : done;
  list = list.slice().sort(f === 'faites' ? (a, b) => (b.fait_le || '').localeCompare(a.fait_le || '') : (a, b) => (dateOnly(a.echeance) || '9999').localeCompare(dateOnly(b.echeance) || '9999') || (a.cree_le || '').localeCompare(b.cree_le || ''));
  $('tList').innerHTML = list.slice(0, 100).map(taskRow).join('') || '<li class="muted">' + (f === 'faites' ? 'Rien de terminé pour l’instant.' : f === 'env' ? 'Aucune demande en attente.' : 'Rien à faire : bravo.') + '</li>';
  pushRefresh();
}
async function addTask() {
  const client = $('tClient').value.trim(), detail = $('tDetail').value.trim();
  if (tType === 'Autre' ? !detail : !client) { toast(tType === 'Autre' ? 'Dites en quelques mots ce qu’il y a à faire.' : 'Indiquez la structure concernée.'); return; }
  const pour = $('tPour').value || me.prenom;
  const row = { id: uid(), titre: tType === 'Autre' ? detail.slice(0, 80) : tType + ' – ' + client, type: tType, client, detail: tType === 'Autre' ? '' : detail, de: me.prenom, pour, echeance: $('tDate').value || null, fait: false, fait_le: null, fait_par: '', vu: pour === me.prenom, retour_vu: true, cree_le: nowIso(), maj: nowIso() };
  TA.push(row); $('tClient').value = ''; $('tDetail').value = ''; $('tDate').value = ''; renderTaches();
  if (await persist({ table: 'taches', op: 'upsert', row: { ...row } }, () => { TA = TA.filter(x => x.id !== row.id); renderTaches(); })) toast(pour === me.prenom ? 'Tâche ajoutée' : 'Demande envoyée à ' + pour);
}
async function toggleTask(id) {
  const t = TA.find(x => x.id === id); if (!t) return;
  t.fait = !t.fait; t.fait_le = t.fait ? nowIso() : null; t.fait_par = t.fait ? me.prenom : ''; t.retour_vu = !(t.fait && t.de && t.de !== me.prenom); t.maj = nowIso(); refreshCurrent();
  await persist({ table: 'taches', op: 'upsert', row: { ...t } }, () => { t.fait = !t.fait; refreshCurrent(); });
}
function tCardRender() {
  const t = TA.find(x => x.id === tOpen); if (!t) { tOpen = null; renderTaches(); return; }
  let arm = false;
  $('tCard').innerHTML = '<div class="card"><h2>Modifier</h2>' +
    '<label class="f">Intitulé<input id="e_titre" value="' + esc(t.titre) + '"></label>' +
    '<div class="row"><label class="f">Type<select id="e_type">' + TYPES.map(x => '<option' + (x === t.type ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></label><label class="f">Structure<input id="e_client" list="tClients" value="' + esc(t.client || '') + '"></label></div>' +
    '<label class="f">Précisions<textarea id="e_detail" rows="4">' + esc(t.detail || '') + '</textarea></label>' +
    '<div class="row"><label class="f">Pour<select id="e_pour">' + pourOptions(t.pour) + '</select></label><label class="f">Pour quand<input type="date" id="e_date" value="' + esc(dateOnly(t.echeance)) + '"></label></div>' +
    '<div class="row" style="justify-content:space-between"><button id="e_del">Supprimer</button><div class="row"><button id="e_close">Fermer</button><button class="primary" id="e_save">Enregistrer</button></div></div></div>';
  $('e_close').onclick = () => { tOpen = null; renderTaches(); };
  $('e_del').onclick = async () => { if (!arm) { arm = true; $('e_del').textContent = 'Confirmer la suppression'; return; } TA = TA.filter(x => x.id !== t.id); tOpen = null; renderTaches(); await persist({ table: 'taches', op: 'delete', key: 'id', val: t.id }); };
  $('e_save').onclick = async () => { const pour = $('e_pour').value; Object.assign(t, { titre: $('e_titre').value.trim() || t.titre, type: $('e_type').value, client: $('e_client').value.trim(), detail: $('e_detail').value.trim(), pour, echeance: $('e_date').value || null, vu: pour === t.de || pour === me.prenom ? true : (pour === t.pour ? t.vu : false), maj: nowIso() }); tOpen = null; renderTaches(); if (await persist({ table: 'taches', op: 'upsert', row: { ...t } })) toast('Enregistré'); };
}

// ----- clients et devis (modifiables)
const ARCH = 'Archivés';
const rubriques = () => { const o = []; CLI.slice().sort((a, b) => a.ordre - b.ordre).forEach(r => { if (!o.includes(r.rubrique) && r.rubrique !== ARCH) o.push(r.rubrique); }); o.push(ARCH); return o; };
const ordreFor = rub => rub === ARCH ? 900 + CLI.filter(r => r.rubrique === ARCH).length : (() => { const s = CLI.filter(r => r.rubrique === rub); return s.length ? Math.max(...s.map(x => x.ordre)) + 1 : Math.max(0, ...CLI.filter(r => r.rubrique !== ARCH).map(x => x.ordre)) + 100; })();
function cItem(r) {
  const q = dateOnly(r.quand);
  return '<li class="cli"><div><b class="cli-n">' + esc(r.structure) + '</b>' + (r.prochaine_action ? '<div class="pa"><span class="pa-q">' + esc(r.qui || 'À faire') + '</span>' + esc(r.prochaine_action) + '</div>' : '') + (r.ou_on_en_est ? '<div class="small muted" style="white-space:pre-wrap">' + esc(r.ou_on_en_est) + '</div>' : '') +
    (+r.montant || r.periode ? '<div class="small" style="margin-top:2px">' + (+r.montant ? '<b class="num">' + eur0(+r.montant) + '</b>' : '') + (+r.montant && r.periode ? ' · ' : '') + (r.periode ? 'souhaité en ' + esc(moisLib(r.periode)) : '') + '</div>' : '') +
    '<div class="muted small">' + esc(r.contact || '') + (r.maj_par ? ' · mis à jour par ' + esc(r.maj_par) + (r.maj ? ', ' + rel(String(r.maj).slice(0, 10)).toLowerCase() : '') : '') + '</div></div>' +
    (q ? dueChip(q) : r.quand ? '<span class="chip">' + esc(r.quand) + '</span>' : '') + (TRAVAIL_OK ? '<button data-treq="' + esc(r.structure) + '">Demande</button>' : '') + (CLI_EDIT ? '<button data-copen="' + r.id + '">Modifier</button>' : '') + '</li>';
}
function renderClients() {
  $('cMain').hidden = cOpen !== null; $('cCard').hidden = cOpen === null; if (cOpen !== null) return;
  $('cliDate').textContent = INFOS.clients_maj ? 'Repris du suivi du ' + fr(INFOS.clients_maj) : '';
  $('cAdd').hidden = !CLI_EDIT; $('cNote').hidden = CLI_EDIT;
  const f = ls.cf || 'mes', act = CLI.filter(r => r.rubrique !== ARCH), mine = act.filter(r => isMe(r.qui)), arch = CLI.filter(r => r.rubrique === ARCH);
  seg('cSeg', [['mes', 'Mes actions', mine.length], ['tous', 'Tous les clients', act.length], ['arch', 'Archivés', arch.length]], f);
  const rows = f === 'mes' ? mine : f === 'arch' ? arch : act;
  let res = []; try { res = JSON.parse(INFOS.resume || '[]'); } catch (e) {}
  $('cResumeD').hidden = f !== 'tous' || !res.length; $('resume').innerHTML = '<ul class="list">' + res.map(r => '<li>' + esc(r) + '</li>').join('') + '</ul>';
  const secs = []; rows.slice().sort((a, b) => a.ordre - b.ordre).forEach(r => { let s = secs.find(x => x.t === r.rubrique); if (!s) secs.push(s = { t: r.rubrique, rows: [] }); s.rows.push(r); });
  $('cliSecs').innerHTML = secs.map(s => '<div class="panel"><h2>' + esc(s.t) + '</h2><ul class="list">' + s.rows.map(cItem).join('') + '</ul></div>').join('') || '<div class="panel muted">' + (f === 'mes' ? 'Aucune action pour vous en ce moment.' : 'Rien ici.') + '</div>';
}
function cCardRender() {
  const isNew = cOpen === 'new';
  const r = isNew ? { rubrique: rubriques()[0], structure: '', ou_on_en_est: '', prochaine_action: '', qui: me.prenom || '', quand: '', contact: '' } : CLI.find(x => x.id === cOpen);
  if (!r) { cOpen = null; renderClients(); return; }
  const q = dateOnly(r.quand);
  $('cCard').innerHTML = '<div class="card"><h2>' + (isNew ? 'Nouvelle structure' : 'Modifier') + '</h2>' +
    '<label class="f">Structure<input id="c_str" value="' + esc(r.structure) + '"></label>' +
    '<label class="f">Rubrique<select id="c_rub">' + rubriques().map(x => '<option' + (x === r.rubrique ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></label>' +
    '<label class="f">Où on en est<textarea id="c_ou" rows="3">' + esc(r.ou_on_en_est) + '</textarea></label>' +
    '<label class="f">Prochaine action<textarea id="c_pa" rows="3">' + esc(r.prochaine_action) + '</textarea></label>' +
    '<div class="row"><label class="f">Qui<input id="c_qui" list="c_quiL" value="' + esc(r.qui) + '"><datalist id="c_quiL">' + Object.values(MEMBRES).map(p => '<option value="' + esc(p) + '">').join('') + '<option value="Alexandre → Antoine"></datalist></label>' +
    '<label class="f">Quand (date)<input type="date" id="c_date" value="' + esc(q) + '"></label><label class="f">ou texte libre<input id="c_txt" value="' + esc(q ? '' : r.quand) + '"></label></div>' +
    '<label class="f">Contact<textarea id="c_ct" rows="2">' + esc(r.contact) + '</textarea></label>' +
    '<div class="row"><label class="f">Montant du devis (€)<input id="c_mt" inputmode="decimal" autocomplete="off" placeholder="ex. 4500" value="' + (+r.montant ? esc(String(+r.montant).replace('.', ',')) : '') + '"></label><label class="f">Période souhaitée<input type="month" id="c_per" value="' + esc(r.periode || '') + '"></label></div>' +
    '<div class="row" style="justify-content:flex-end">' + (isNew || !TRAVAIL_OK ? '' : '<button id="c_form">Créer la formation</button>') + '<button id="c_close">Fermer</button><button class="primary" id="c_save">Enregistrer</button></div></div>';
  $('c_close').onclick = () => { cOpen = null; renderClients(); };
  if ($('c_form')) $('c_form').onclick = () => fNewDialog(r.structure);
  $('c_save').onclick = async () => {
    const row = { rubrique: $('c_rub').value, structure: $('c_str').value.trim(), ou_on_en_est: $('c_ou').value.trim(), prochaine_action: $('c_pa').value.trim(), qui: $('c_qui').value.trim(), quand: $('c_date').value || $('c_txt').value.trim(), contact: $('c_ct').value.trim(), montant: (v => v > 0 ? Math.round(v * 100) / 100 : null)(num($('c_mt').value)), periode: /^\d{4}-\d{2}$/.test($('c_per').value) ? $('c_per').value : null, maj: nowIso(), maj_par: me.prenom };
    if (!row.structure) { toast('Indiquez le nom de la structure.'); return; }
    $('c_save').disabled = true;
    if (isNew) { row.ordre = ordreFor(row.rubrique); const { data, error } = await sb.from('clients').insert(row).select().single(); if (error || !data) { toast('Enregistrement impossible pour le moment : réessayez.'); $('c_save').disabled = false; return; } CLI.push(data); }
    else { row.id = r.id; row.ordre = row.rubrique === r.rubrique ? r.ordre : ordreFor(row.rubrique); const old = { ...r }; Object.assign(r, row); if (!await persist({ table: 'clients', op: 'upsert', row: { ...r } }, () => Object.assign(r, old))) { $('c_save').disabled = false; return; } }
    cOpen = null; renderClients(); toast('Enregistré');
  };
}
function dlCsv(name, lines) { const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }); const l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = name; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(l.href), 4000); }
function exportClients() { dlCsv('clients_2A_Travail_' + today + '.csv', [['Rubrique', 'Structure', 'Où on en est', 'Prochaine action', 'Qui', 'Quand', 'Contact', 'Montant du devis', 'Période souhaitée', 'Mis à jour par', 'Mis à jour le'].join(';')].concat(CLI.slice().sort((a, b) => a.ordre - b.ordre).map(r => [r.rubrique, r.structure, r.ou_on_en_est, r.prochaine_action, r.qui, r.quand, r.contact, +r.montant ? String(+r.montant).replace('.', ',') : '', r.periode || '', r.maj_par, r.maj ? String(r.maj).slice(0, 10) : ''].map(csvCell).join(';')))); toast('Clients exportés'); }

// ----- formations
const FSTAT = ['À préparer', 'Dates fixées', 'En cours', 'Terminée', 'Annulée'];
const FTEMPLATE = [
  ['avant', 'Analyse du besoin faite'],
  ['avant', 'Devis signé et programme réellement envoyé retrouvés'],
  ['avant', 'Convention signée reçue, programme joint, CGV'],
  ['avant', 'Dates, lieu, horaires et nombre de participants confirmés'],
  ['avant', 'Liste des participants et positionnements reçus'],
  ['avant', 'Documents de session préparés (convocations, règlement intérieur, programme, émargements de secours)'],
  ['avant', 'Documents contrôlés par Antoine ou Alexandre (intitulé, dates, horaires, lieu, prix, objectifs)'],
  ['avant', 'Documents envoyés au client (convocations, programme, règlement intérieur)'],
  ['pendant', 'Émargements de toutes les demi-journées clôturés'],
  ['pendant', 'Évaluation des acquis faite'],
  ['pendant', 'Évaluation à chaud recueillie'],
  ['apres', 'Certificats de réalisation envoyés'],
  ['apres', 'Facture émise'],
  ['apres', 'Fiche de synthèse envoyée au client (sous 8 jours après la session)'],
  ['apres', 'Copie des émargements envoyée (seulement si l’établissement ou l’OPCO la demande)'],
  ['apres', 'Attestation de fin de formation (seulement si la convention la prévoit)'],
  ['apres', 'Évaluation à froid envoyée vers J+90 (stagiaires et établissement)']
];
const FBLOCS = { avant: 'Avant la formation', pendant: 'Pendant la formation', apres: 'Après la formation', '': 'Autres étapes' };
const fOk = i => !!(i.fait || i.sans_objet);
const fItems = id => FI.filter(i => i.formation_id === id).sort((a, b) => a.ordre - b.ordre);
const fDates = f => f.dates_txt || (f.date_debut ? fr(f.date_debut) + (f.date_fin && f.date_fin !== f.date_debut ? ' au ' + fr(f.date_fin) : '') : 'Dates à fixer');
const fActive = f => f.statut !== 'Terminée' && f.statut !== 'Annulée';
const fSort = (a, b) => (a.date_debut || '9999').localeCompare(b.date_debut || '9999') || (a.cree_le || '').localeCompare(b.cree_le || '');
const fNext = f => fItems(f.id).find(i => !fOk(i));
const LGT = [['hotel', 'Hôtel'], ['location', 'Location (Airbnb, gîte…)'], ['proches', 'Chez des amis ou la famille (gratuit)']];
const lgList = f => Array.isArray(f.logements) ? f.logements : [];
const lgAfaire = f => lgList(f).filter(x => x.type !== 'proches' && x.statut !== 'Réservé');
function lgSync(f) { if (f.logement_statut === 'Pas besoin') return; if (lgList(f).length) f.logement_statut = lgAfaire(f).length ? 'À réserver' : 'Réservé'; }
function lgChip(f) {
  const s = f.logement_statut, L = lgList(f); if (s === 'Pas besoin') return '';
  if (L.length) { const n = lgAfaire(f).length; if (!n) return '<span class="chip ok">' + (L.every(x => x.type === 'proches') ? 'Hébergés chez des proches' : 'Logement réservé') + '</span>';
    return '<span class="chip late">' + (L.length === 1 ? 'Logement à réserver' : n + ' logement' + (n > 1 ? 's' : '') + ' sur ' + L.length + ' à réserver') + '</span>'; }
  return s === 'Réservé' ? '<span class="chip ok">Logement réservé</span>' : s === 'À réserver' ? '<span class="chip late">Logement à réserver</span>' : '';
}
let lgArm = null;
function lgItemHtml(x, i) {
  const pro = x.type === 'proches';
  return '<div class="lgi" data-lgi="' + i + '"><div class="row" style="justify-content:space-between;align-items:center"><b>Logement ' + (i + 1) + '</b>' + (pro ? '<span class="chip ok">Gratuit</span>' : x.statut === 'Réservé' ? '<span class="chip ok">Réservé</span>' : '<span class="chip late">À réserver</span>') + '</div>' +
    '<div class="row"><label class="f">Arrivée<input type="date" data-k="du" value="' + esc(x.du || '') + '"></label><label class="f">Départ<input type="date" data-k="au" value="' + esc(x.au || '') + '"></label></div>' +
    '<label class="f">Type<select data-k="type">' + LGT.map(([v, l]) => '<option value="' + v + '"' + (x.type === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>' +
    '<label class="f">' + (pro ? 'Chez qui' : 'Lieu ou nom') + '<input data-k="lieu" value="' + esc(x.lieu || '') + '" placeholder="' + (pro ? 'Prénom, ville' : 'Hôtel ou gîte, adresse') + '"></label>' +
    (pro ? '<p class="small muted" style="margin:0">Rien à réserver ni à payer : ce logement compte comme réglé.</p>' :
      '<div class="row seg lgst"><button type="button" data-lgst="À réserver" aria-pressed="' + (x.statut !== 'Réservé') + '">À réserver</button><button type="button" data-lgst="Réservé" aria-pressed="' + (x.statut === 'Réservé') + '">✓ Réservé</button></div>' +
      '<div class="row"><label class="f">Prix indicatif (€)<input data-k="prix" inputmode="decimal" value="' + (+x.prix ? esc(String(+x.prix).replace('.', ',')) : '') + '"></label><label class="f">Réservé par<select data-k="par"><option value="">—</option>' + pourOptions(x.par) + '</select></label></div>') +
    '<label class="f">Infos (n° de réservation, contact, code d’accès…)<textarea data-k="infos" rows="2">' + esc(x.infos || '') + '</textarea></label>' +
    '<div class="row" style="justify-content:flex-end"><button type="button" class="small" data-lgdel="' + i + '">' + (lgArm === i ? 'Confirmer la suppression' : 'Supprimer ce logement') + '</button></div></div>';
}
function lgListHtml(f) {
  if (f.logement_statut === 'Pas besoin') return '<p class="muted small" style="margin:0">Pas de logement pour cette formation.</p>';
  const L = lgList(f);
  return L.map(lgItemHtml).join('') + (!L.length && f.logement_infos ? '<p class="small" style="margin:0;white-space:pre-wrap"><b>Ancienne saisie :</b> ' + esc(f.logement_infos) + '</p>' : '') +
    '<button type="button" id="f_lgadd">+ Ajouter un logement</button><p class="small muted" style="margin:0">Une ligne par séjour. Le prix payé se note dans Dépenses, avec le justificatif.</p>';
}

// ---------- dépenses de chaque formation (justificatifs dans le stockage privé « justificatifs »)
let DE = [], DEP_OK = false, fTab = 'infos', depArm = null, soldeArm = null;
const DCAT = ['Logement', 'Transport', 'Repas', 'Kilomètres', 'Matériel', 'Autre'];
const fSolde = f => !!(f && f.solde_le && f.solde_snap);
const eur = n => (Math.round((+n || 0) * 100) / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
async function loadDepenses() { try { DE = await fetchAll('formation_depenses', 'cree_le'); DEP_OK = true; } catch (e) { DEP_OK = false; } }
const REC = 'Covoiturage';
const fDeps = id => DE.filter(d => d.formation_id === id && d.categorie !== REC);
const fRecs = id => DE.filter(d => d.formation_id === id && d.categorie === REC);
const fRecTotal = id => fRecs(id).reduce((s, d) => s + (+d.montant || 0), 0);
const fTotal = id => fDeps(id).reduce((s, d) => s + (+d.montant || 0), 0);
function fTabsHtml(f) {
  const it = fItems(f.id), d = it.filter(fOk).length, n = fDeps(f.id).length;
  const T = [['infos', 'Infos', ''], ['etapes', 'Étapes', d + '/' + it.length], ['emarg', 'Émargement', typeof EMG !== 'undefined' && EMG.aujourdhui(f.code_session) ? 'aujourd’hui' : ''], ['deroule', 'Déroulé', ''], ['bilans', 'Bilans', ''], ['convoc', 'Convocations', ''], ['logement', 'Logement', f.logement_statut === 'Réservé' ? '✓' : ''], ['depenses', 'Dépenses', n ? eur(fTotal(f.id)).replace(/\s?€/, ' €') : '']];
  return '<div class="row seg ftabs" id="f_tabs">' + T.map(([k, l, x]) => '<button type="button" data-ft-go="' + k + '" aria-pressed="' + (fTab === k) + '">' + l + (x ? ' <span class="num">' + esc(x) + '</span>' : '') + '</button>').join('') + '</div>';
}
function fTabShow() {
  document.querySelectorAll('#fCard [data-ft]').forEach(s => s.hidden = s.dataset.ft !== fTab);
  document.querySelectorAll('#f_tabs [data-ft-go]').forEach(b => b.setAttribute('aria-pressed', b.dataset.ftGo === fTab));
}
function fTabsRefresh(f) { const t = $('f_tabs'); if (t) { t.outerHTML = fTabsHtml(f); fTabShow(); } const lg = $('f_lgd'); if (lg) lg.innerHTML = lgDepHtml(f); gainRefresh(f); }
async function shrink(file) { // photo de téléphone → JPEG 1800 px max, plus rapide à envoyer
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 600000) return file;
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', .82)); return b && b.size < file.size ? new File([b], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch (e) { return file; }
}
async function uploadJustif(d, file) {
  if (!file) return true;
  const f2 = await shrink(file), safe = f2.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').slice(-60);
  const path = d.formation_id + '/' + d.id + '-' + safe, old = d.justif_path && d.justif_path !== path ? d.justif_path : '';
  if (navigator.onLine !== false) {
    toast('Envoi du justificatif…');
    let error = null; try { ({ error } = await sb.storage.from('justificatifs').upload(path, f2, { upsert: true, contentType: f2.type || 'application/octet-stream' })); } catch (e) { error = e; }
    if (!error) { if (old) sb.storage.from('justificatifs').remove([old]); d.justif_path = path; d.justif_nom = file.name; return true; }
    if (!isNet(error)) { toast('Le justificatif n’a pas pu être envoyé : réessayez.'); return false; }
  }
  if (!await pjQueue(d, f2, path, old)) return false;
  d.justif_path = path; d.justif_nom = file.name; toast('Hors connexion : photo gardée, envoi dès le retour du réseau'); return true;
}
async function openJustif(path) {
  const w = window.open('', '_blank');
  if ((ls.pjq || []).includes(path)) { let rec = null; try { rec = await pjGet(path); } catch (e) {} if (rec) { const u = URL.createObjectURL(rec.blob); if (w) w.location = u; else location.href = u; return; } }
  const { data, error } = await sb.storage.from('justificatifs').createSignedUrl(path, 600);
  if (error || !data) { if (w) w.close(); toast('Justificatif introuvable.'); return; }
  if (w) w.location = data.signedUrl; else location.href = data.signedUrl;
}
function depListHtml(f) {
  const L = fDeps(f.id).slice().sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.cree_le || '').localeCompare(a.cree_le || ''));
  const tot = fTotal(f.id), by = {}; L.forEach(d => { by[d.paye_par || '—'] = (by[d.paye_par || '—'] || 0) + (+d.montant || 0); });
  const sans = L.filter(d => !d.justif_path).length, cat = {}; L.forEach(d => { cat[d.categorie] = (cat[d.categorie] || 0) + (+d.montant || 0); });
  return '<div class="dep-tot"><div><span>Total des dépenses</span><b class="num">' + eur(tot) + '</b></div>' +
    (L.length ? '<div class="small">' + Object.entries(by).map(([p, v]) => 'Payé par ' + esc(p) + ' : <b>' + eur(v) + '</b>').join(' · ') + '</div><div class="small muted">' + DCAT.filter(c => cat[c]).map(c => esc(c) + ' ' + eur(cat[c])).join(' · ') + '</div>' : '') +
    (sans ? '<div class="small"><span class="chip late">' + sans + ' sans justificatif</span></div>' : '') + '</div>' +
    '<ul class="list" id="depList">' + (L.map(d => '<li><div><div class="row" style="gap:8px;align-items:center"><span class="chip">' + esc(d.categorie) + '</span><b>' + esc(d.libelle || d.categorie) + '</b></div>' +
      '<div class="muted small">' + esc(rel(d.date)) + ' · payé par ' + esc(d.paye_par || '—') + '</div>' +
      '<div class="row" style="gap:8px;margin-top:6px">' + (d.justif_path ? '<button class="small" data-jopen="' + esc(d.justif_path) + '">Voir le justificatif</button>' : '<label class="btn small jadd">Ajouter le justificatif<input type="file" accept="image/*,application/pdf" data-jadd="' + esc(d.id) + '" hidden></label>') +
      '<button class="small" data-ddel="' + esc(d.id) + '">' + (depArm === d.id ? 'Confirmer la suppression' : 'Supprimer') + '</button></div></div>' +
      '<b class="num dep-m">' + eur(d.montant) + '</b></li>').join('') || '<li class="muted">Aucune dépense notée pour cette formation.</li>') + '</ul>';
}
function renderDepenses(f) {
  const z = $('f_dep'); if (!z) return;
  if (!DEP_OK) { z.innerHTML = '<p class="muted">Pas encore activé : Alexandre doit lancer une fois le script 09 dans Supabase.</p>'; return; }
  z.innerHTML = '<div id="gainZone">' + gainHtml(f) + '</div><form id="depAdd" class="dep-form"><h3>Ajouter une dépense</h3>' +
    '<div class="row seg" id="depCat">' + DCAT.map((c, i) => '<button type="button" data-c="' + c + '" aria-pressed="' + (i === 0) + '">' + c + '</button>').join('') + '</div>' +
    '<div class="row" style="align-items:flex-end"><label class="f" style="flex:2 1 180px">Quoi<input id="depLib" autocomplete="off" placeholder="ex. Hôtel 2 nuits, péage, repas du midi"></label><label class="f" style="flex:1 1 110px">Montant (€)<input id="depMt" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00"></label></div>' +
    '<div class="row" id="kmRow" hidden style="align-items:flex-end"><label class="f">Kilomètres<input id="depKm" type="text" inputmode="decimal" autocomplete="off" placeholder="ex. 250"></label><label class="f">Taux (€ / km)<input id="depTaux" type="text" inputmode="decimal" autocomplete="off" value="' + esc(ls.kmtaux || '0,50') + '"></label><span class="small muted" style="flex:1 1 100%">Le montant se calcule tout seul. Choisissez dans « Payé par » celui dont on prend la voiture : il récupère ce montant, comme s’il l’avait avancé.</span></div>' +
    '<div class="row" style="align-items:flex-end"><label class="f">Date<input id="depDate" type="date" value="' + today + '"></label><label class="f">Payé par<select id="depPar">' + pourOptions(me.prenom) + '<option value="2A Formation">2A Formation (carte pro)</option></select></label></div>' +
    '<label class="f">Justificatif (photo ou PDF)<input id="depFile" type="file" accept="image/*,application/pdf"></label>' +
    '<div class="row" style="justify-content:flex-end"><button class="primary" type="submit" id="depOk">Ajouter la dépense</button></div></form>' +
    '<div id="depZone">' + depListHtml(f) + '</div>' +
    '<div class="rec"><div class="row" style="justify-content:space-between;align-items:baseline"><h3>Recettes covoiturage</h3><span class="muted small">font baisser les frais de déplacement</span></div>' +
    '<form id="recAdd"><div class="row" style="align-items:flex-end"><label class="f" style="flex:1 1 100px">Montant (€)<input id="recMt" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00"></label>' +
    '<label class="f" style="flex:1 1 120px">Encaissé par<select id="recPar">' + ASSOC.map(p => '<option' + (p === me.prenom ? ' selected' : '') + '>' + p + '</option>').join('') + '</select></label>' +
    '<label class="f" style="flex:1 1 130px">Date<input id="recDate" type="date" value="' + today + '"></label></div>' +
    '<div class="row" style="align-items:flex-end"><label class="f" style="flex:2 1 180px">Trajet (facultatif)<input id="recLib" autocomplete="off" placeholder="ex. aller, 2 passagers"></label>' +
    '<button class="primary" type="submit" id="recOk">Ajouter</button></div></form>' +
    '<div id="recZone">' + recListHtml(f) + '</div></div>';
  z.classList.toggle('is-solde', fSolde(f));
  z.onchange = e => { if (/^g_/.test(e.target.id || '')) gainSave(f, e.target.id, e.target.value); };
  z.onclick = e => { const b = e.target.closest('#g_solde, #g_rouvrir'); if (b) soldeClick(f, b.id === 'g_solde' ? 's' : 'o'); };
  let cat = DCAT[0];
  $('depCat').onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; cat = b.dataset.c; $('depCat').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); $('kmRow').hidden = cat !== 'Kilomètres'; if (cat === 'Kilomètres') kmCalc(); };
  $('depAdd').oninput = e => { if (e.target.id === 'depKm' || e.target.id === 'depTaux') kmCalc(); };
  $('depAdd').onsubmit = async e => {
    e.preventDefault(); const mt = parseFloat(String($('depMt').value).replace(/\s/g, '').replace(',', '.').replace(/[^0-9.]/g, ''));
    if (!(mt > 0)) { toast('Indiquez le montant.'); return; }
    $('depOk').disabled = true;
    let lib = $('depLib').value.trim();
    if (cat === 'Kilomètres') { const km = num($('depKm').value), tx = $('depTaux').value.trim(); lib = (lib || 'Trajet') + (km ? ' — ' + pct(km) + ' km × ' + tx + ' €/km' : ''); ls.kmtaux = tx; try { localStorage.setItem('phoning2a', JSON.stringify(ls)); } catch (e2) {} }
    const d = { id: uid(), formation_id: f.id, date: $('depDate').value || today, categorie: cat, libelle: lib, montant: Math.round(mt * 100) / 100, paye_par: $('depPar').value, justif_path: '', justif_nom: '', cree_par: me.prenom, cree_le: nowIso() };
    const file = $('depFile').files[0]; await uploadJustif(d, file);
    DE.push(d); const ok = await persist({ table: 'formation_depenses', op: 'upsert', row: { ...d } }, () => { DE = DE.filter(x => x.id !== d.id); });
    $('depOk').disabled = false; if (!ok) return;
    toast('Dépense ajoutée' + (file && d.justif_path ? ' avec son justificatif' : '')); $('depLib').value = ''; $('depMt').value = ''; $('depFile').value = ''; $('depKm').value = '';
    $('depZone').innerHTML = depListHtml(f); fTabsRefresh(f);
  };
  $('depZone').onclick = async e => {
    const o = e.target.closest('[data-jopen]'), x = e.target.closest('[data-ddel]');
    if (o) openJustif(o.dataset.jopen);
    if (x) { const id = x.dataset.ddel; if (depArm !== id) { depArm = id; $('depZone').innerHTML = depListHtml(f); return; } depArm = null; const d = DE.find(y => y.id === id); DE = DE.filter(y => y.id !== id); $('depZone').innerHTML = depListHtml(f); fTabsRefresh(f); if (d && d.justif_path) sb.storage.from('justificatifs').remove([d.justif_path]); await persist({ table: 'formation_depenses', op: 'delete', key: 'id', val: id }); }
  };
  $('recAdd').onsubmit = async e => {
    e.preventDefault(); const mt = parseFloat(String($('recMt').value).replace(/\s/g, '').replace(',', '.').replace(/[^0-9.]/g, ''));
    if (!(mt > 0)) { toast('Indiquez le montant encaissé.'); return; }
    $('recOk').disabled = true;
    const d = { id: uid(), formation_id: f.id, date: $('recDate').value || today, categorie: REC, libelle: $('recLib').value.trim(), montant: Math.round(mt * 100) / 100, paye_par: $('recPar').value, justif_path: '', justif_nom: '', cree_par: me.prenom, cree_le: nowIso() };
    DE.push(d); const ok = await persist({ table: 'formation_depenses', op: 'upsert', row: { ...d } }, () => { DE = DE.filter(x => x.id !== d.id); });
    $('recOk').disabled = false; if (!ok) return;
    toast('Covoiturage ajouté : ' + eur(d.montant) + ' encaissés par ' + d.paye_par); $('recMt').value = ''; $('recLib').value = '';
    $('recZone').innerHTML = recListHtml(f); fTabsRefresh(f);
  };
  $('recZone').onclick = async e => {
    const x = e.target.closest('[data-rdel]'); if (!x) return; const id = x.dataset.rdel;
    if (depArm !== id) { depArm = id; $('recZone').innerHTML = recListHtml(f); return; }
    depArm = null; DE = DE.filter(y => y.id !== id); $('recZone').innerHTML = recListHtml(f); fTabsRefresh(f); await persist({ table: 'formation_depenses', op: 'delete', key: 'id', val: id });
  };
  $('depZone').onchange = async e => {
    const inp = e.target.closest('[data-jadd]'); if (!inp || !inp.files[0]) return; const d = DE.find(y => y.id === inp.dataset.jadd); if (!d) return;
    if (await uploadJustif(d, inp.files[0]) && await persist({ table: 'formation_depenses', op: 'upsert', row: { ...d } })) { toast('Justificatif ajouté'); $('depZone').innerHTML = depListHtml(f); }
  };
}
function depLive() { // mise à jour en direct de la liste quand l'autre ajoute une dépense
  if (!fOpen) return; const f = FO.find(x => x.id === fOpen); if (!f) return;
  const z = $('depZone'); if (z) z.innerHTML = depListHtml(f); const r = $('recZone'); if (r) r.innerHTML = recListHtml(f); fTabsRefresh(f);
  const lg = $('f_lgd'); if (lg) lg.innerHTML = lgDepHtml(f);
}
function lgDepHtml(f) { const L = fDeps(f.id).filter(d => d.categorie === 'Logement'), t = L.reduce((s, d) => s + (+d.montant || 0), 0); return '<div class="row" style="justify-content:space-between;align-items:center;gap:10px"><span>' + (L.length ? 'Dépenses de logement : <b>' + eur(t) + '</b>' : 'Aucune dépense de logement notée') + '</span><button class="small" type="button" data-ft-go="depenses">' + (L.length ? 'Voir les dépenses' : 'Ajouter la dépense') + '</button></div>'; }

// ---------- calculateur : ce que l'on gagne (tarif − charges − dépenses, puis partage à deux + frais avancés)
const ASSOC = ['Alexandre', 'Antoine'];
const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.').replace(/[^0-9.-]/g, '')); return isNaN(n) ? null : n; };
const pct = n => String(Math.round(n * 100) / 100).replace('.', ',');
function gainCalc(f) {
  if (fSolde(f)) { const sn = f.solde_snap; return { ...sn, gens: (sn.gens || []).map(x => ({ ...x })), fige: true }; }
  const prix = +f.prix || 0, taux = f.taux_charges == null ? 28 : +f.taux_charges, part = f.part_alexandre == null ? 50 : +f.part_alexandre;
  const ch = prix * taux / 100, dep = fTotal(f.id), rec = fRecTotal(f.id), reste = prix - ch - dep + rec;
  const encaisse = p => fRecs(f.id).filter(d => d.paye_par === p).reduce((s, d) => s + (+d.montant || 0), 0);
  const avance = p => fDeps(f.id).filter(d => d.paye_par === p).reduce((s, d) => s + (+d.montant || 0), 0);
  return { prix, taux, part, ch, dep, rec, reste, gens: [['Alexandre', part], ['Antoine', 100 - part]].map(([p, pc]) => ({ p, pc, s: reste * pc / 100, a: avance(p), e: encaisse(p) })), pro: avance('2A Formation') };
}
function gainHtml(f) {
  const g = gainCalc(f), w = x => g.prix ? Math.max(0, Math.min(100, x / g.prix * 100)).toFixed(1) : 0;
  return '<div class="gain"><div class="row" style="justify-content:space-between;align-items:baseline"><h3>Ce que l’on gagne</h3><span class="muted small">se met à jour à chaque dépense</span></div>' +
    '<div class="row gain-in"><label class="f">Tarif (€)<input id="g_prix"' + (g.fige ? ' disabled' : '') + ' inputmode="decimal" autocomplete="off" value="' + (g.prix ? pct(g.prix) : '') + '" placeholder="ex. 4500"></label>' +
    '<label class="f">Charges (%)<input id="g_taux"' + (g.fige ? ' disabled' : '') + ' inputmode="decimal" autocomplete="off" value="' + pct(g.taux) + '"></label>' +
    '<label class="f">Part Alexandre (%)<input id="g_part"' + (g.fige ? ' disabled' : '') + ' inputmode="decimal" autocomplete="off" value="' + pct(g.part) + '"></label></div>' +
    (!g.prix ? '<p class="muted small">Indiquez le tarif de la formation pour voir le calcul.</p>' :
    '<div class="gbar" aria-hidden="true"><i class="c" style="width:' + w(g.ch) + '%"></i><i class="d" style="width:' + w(g.dep) + '%"></i><i class="r" style="width:' + w(Math.max(0, g.reste)) + '%"></i></div>' +
    '<dl class="gain-calc"><dt>Tarif</dt><dd class="num">' + eur(g.prix) + '</dd><dt><span class="dot c"></span>Charges (' + pct(g.taux) + ' %)</dt><dd class="num">− ' + eur(g.ch) + '</dd><dt><span class="dot d"></span>Dépenses</dt><dd class="num">− ' + eur(g.dep) + '</dd>' + (g.rec ? '<dt><span class="dot v"></span>Covoiturage</dt><dd class="num">+ ' + eur(g.rec) + '</dd>' : '') +
    '<dt class="tot"><span class="dot r"></span>Reste à partager</dt><dd class="tot num' + (g.reste < 0 ? ' neg' : '') + '">' + eur(g.reste) + '</dd></dl>' +
    '<div class="gain-p">' + g.gens.map(x => '<div class="gp"><span class="small">' + esc(x.p) + ' touche</span><b class="num">' + eur(x.s + x.a - x.e) + '</b><span class="small muted">' + eur(x.s) + ' de part (' + pct(x.pc) + ' %)' + (x.a ? ' + ' + eur(x.a) + ' de frais avancés' : '') + (x.e ? ' − ' + eur(x.e) + ' de covoiturage déjà encaissé' : '') + '</span></div>').join('') + '</div>' +
    (g.pro ? '<p class="small muted" style="margin:0">' + eur(g.pro) + ' payés avec la carte pro 2A : déjà déduits, remboursés à personne.</p>' : '') +
    (g.fige ? '<div class="solde-b"><b>✓ Formation soldée le ' + esc(fr(f.solde_le)) + (f.solde_par ? ' par ' + esc(f.solde_par) : '') + '</b><span class="small">Montants reçus : ' + g.gens.map(x => esc(x.p) + ' ' + eur(x.s + x.a - x.e)).join(' · ') + '. Le calcul est figé.</span><button type="button" id="g_rouvrir">' + (soldeArm === 'o' ? 'Confirmer : rouvrir le calcul' : 'Rouvrir le calcul') + '</button></div>' : '<div class="row" style="justify-content:flex-end"><button type="button" id="g_solde">' + (soldeArm === 's' ? 'Confirmer : figer et noter les montants reçus' : 'Marquer la formation comme soldée') + '</button></div>')) + '</div>';
}
function gainRefresh(f) { const z = $('gainZone'); if (z) z.innerHTML = gainHtml(f); }
async function gainSave(f, id, v) {
  const n = num(v); if (id === 'g_prix') f.prix = n && n > 0 ? n : null;
  if (id === 'g_taux') f.taux_charges = n == null ? 28 : Math.max(0, Math.min(100, n));
  if (id === 'g_part') f.part_alexandre = n == null ? 50 : Math.max(0, Math.min(100, n));
  f.maj = nowIso(); gainRefresh(f); await persist({ table: 'formations', op: 'upsert', row: { ...f } });
}

function recListHtml(f) {
  const L = fRecs(f.id).slice().sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.cree_le || '').localeCompare(a.cree_le || ''));
  if (!L.length) return '<p class="muted small" style="margin:0">Aucune recette de covoiturage notée.</p>';
  const by = {}; L.forEach(d => { by[d.paye_par] = (by[d.paye_par] || 0) + (+d.montant || 0); });
  return '<div class="small" style="margin-bottom:6px">Total <b>' + eur(fRecTotal(f.id)) + '</b> — ' + Object.entries(by).map(([p, v]) => esc(p) + ' a encaissé ' + eur(v)).join(', ') + '</div>' +
    '<ul class="list">' + L.map(d => '<li><div style="flex:1 1 140px"><b>' + esc(d.libelle || 'Covoiturage') + '</b><div class="muted small">' + esc(rel(d.date)) + ' · encaissé par ' + esc(d.paye_par) + '</div><div class="row" style="margin-top:6px"><button class="small" data-rdel="' + esc(d.id) + '">' + (depArm === d.id ? 'Confirmer la suppression' : 'Supprimer') + '</button></div></div><b class="num dep-m">+ ' + eur(d.montant) + '</b></li>').join('') + '</ul>';
}

function kmCalc() { const km = num($('depKm').value), tx = num($('depTaux').value); $('depMt').value = km > 0 && tx > 0 ? (Math.round(km * tx * 100) / 100).toFixed(2).replace('.', ',') : ''; }
async function soldeClick(f, mode) {
  if (soldeArm !== mode) { soldeArm = mode; gainRefresh(f); return; }
  soldeArm = null;
  if (mode === 's') {
    const g = gainCalc(f); if (!g.prix) { toast('Indiquez d’abord le tarif.'); gainRefresh(f); return; }
    const snap = { prix: g.prix, taux: g.taux, part: g.part, ch: g.ch, dep: g.dep, rec: g.rec, reste: g.reste, pro: g.pro, gens: g.gens.map(x => ({ p: x.p, pc: x.pc, s: x.s, a: x.a, e: x.e })) };
    const old = { solde_le: f.solde_le, solde_par: f.solde_par, solde_snap: f.solde_snap };
    Object.assign(f, { solde_le: today, solde_par: me.prenom || '', solde_snap: snap, maj: nowIso() });
    renderDepenses(f); fTabsRefresh(f);
    if (await persist({ table: 'formations', op: 'upsert', row: { ...f } }, () => { Object.assign(f, old); renderDepenses(f); fTabsRefresh(f); })) toast('Formation soldée');
  } else {
    const old = { solde_le: f.solde_le, solde_par: f.solde_par, solde_snap: f.solde_snap };
    Object.assign(f, { solde_le: null, solde_par: null, solde_snap: null, maj: nowIso() });
    renderDepenses(f); fTabsRefresh(f);
    if (await persist({ table: 'formations', op: 'upsert', row: { ...f } }, () => { Object.assign(f, old); renderDepenses(f); fTabsRefresh(f); })) toast('Calcul rouvert');
  }
}

// ===== v13 : rappels d'étapes, création depuis un client, bilan de l'année
const RAPPELS = [
  ['convocations', 15, /^Documents de session préparés/i, 'préparer les documents de session (convocations, émargements)'],
  ['controle', 7, /^Documents contrôlés/i, 'faire contrôler les documents avant envoi au client'],
  ['envoi', 5, /^Documents envoyés au client/i, 'envoyer les documents au client']
];
const daysTo = d => Math.round((new Date(d + 'T12:00:00') - new Date(today + 'T12:00:00')) / 864e5);
function fRappels(f) {
  if (!f || !fActive(f) || !dateOnly(f.date_debut)) return [];
  const j = daysTo(dateOnly(f.date_debut)); if (j < 0) return [];
  return RAPPELS.filter(([k, s, re]) => j <= s && fItems(f.id).some(i => re.test(i.libelle) && !fOk(i))).map(r => ({ f, j, txt: r[3] }));
}
function remLine(f) {
  const R = fRappels(f); if (!R.length) return '';
  return '<div class="rem small"><b>À faire (dans ' + R[0].j + ' j) :</b> ' + R.map(r => esc(r.txt)).join(' · ') + '</div>';
}
function remItems() {
  const out = payItems().concat(devisItems());
  FO.slice().sort(fSort).forEach(f => fRappels(f).forEach(r => out.push('<li><div><b>' + esc(f.client || f.intitule) + ' · dans ' + r.j + ' j</b><div class="small">À faire : ' + esc(r.txt) + '</div></div><button data-fopen="' + esc(f.id) + '">Ouvrir</button></li>')));
  return out;
}

// ----- création d'une formation depuis une fiche client (devis signé)
function fNewDialog(structure) {
  const old = $('fNewDlg'); if (old) old.remove();
  const dlg = document.createElement('dialog'); dlg.id = 'fNewDlg'; dlg.className = 'fnew';
  dlg.innerHTML = '<form id="fNewF" class="card" style="display:flex;flex-direction:column;gap:10px"><h2>Créer la formation</h2><p class="muted small" style="margin:0">Pour <b>' + esc(structure) + '</b>. Reprenez les infos du devis signé : tout reste modifiable ensuite.</p>' +
    '<label class="f">Intitulé<input id="fn_int" required autocomplete="off" placeholder="ex. Travailler avec les familles"></label>' +
    '<div class="row"><label class="f">Premier jour<input type="date" id="fn_d1"></label><label class="f">Dernier jour<input type="date" id="fn_d2"></label></div>' +
    '<div class="row"><label class="f">Tarif du devis (€)<input id="fn_prix" inputmode="decimal" autocomplete="off" placeholder="ex. 4500"></label><label class="f">Lieu<input id="fn_lieu" autocomplete="off"></label></div>' +
    '<div class="row" style="justify-content:flex-end"><button type="button" id="fn_x">Annuler</button><button class="primary" type="submit" id="fn_ok">Créer la formation</button></div></form>';
  document.body.appendChild(dlg); dlg.showModal();
  $('fn_x').onclick = () => dlg.close();
  dlg.addEventListener('close', () => dlg.remove());
  $('fNewF').onsubmit = async e => {
    e.preventDefault(); const p = num($('fn_prix').value);
    const o = { client: structure, intitule: $('fn_int').value.trim(), d1: $('fn_d1').value || null, d2: $('fn_d2').value || null, prix: p && p > 0 ? p : null, lieu: $('fn_lieu').value.trim() };
    if (!o.intitule) { toast('Indiquez l’intitulé.'); return; }
    dlg.close(); cOpen = null; fTab = 'infos'; await fCreate(o);
  };
}

// ----- bilan de l'année
let bilanAn = null, bilanOpen = false;
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const eur0 = v => Math.round(v).toLocaleString('fr-FR') + ' €';
const fAn = f => +String(f.date_debut || '').slice(0, 4);
function bilanRows(an) {
  return FO.filter(f => f.statut !== 'Annulée' && fAn(f) === an).sort(fSort).map(f => ({ f, g: +f.prix || fSolde(f) ? gainCalc(f) : null, m: +String(f.date_debut).slice(5, 7) }));
}
function bilanSum(rows) {
  const t = { n: rows.length, ca: 0, ch: 0, dep: 0, rec: 0, reste: 0, A: 0, An: 0, sans: 0, soldees: 0 };
  rows.forEach(r => { if (!r.g || !r.g.prix) { t.sans++; return; } const g = r.g; t.ca += g.prix; t.ch += g.ch; t.dep += g.dep; t.rec += g.rec || 0; t.reste += g.reste; if (fSolde(r.f)) t.soldees++;
    g.gens.forEach(x => { const v = x.s + x.a - (x.e || 0); if (x.p === 'Alexandre') t.A += v; else t.An += v; }); });
  return t;
}
function bilanHtml() {
  if (!TRAVAIL_OK || !DEP_OK) return '';
  const ans = [...new Set(FO.filter(f => f.statut !== 'Annulée' && f.date_debut).map(fAn))].sort(); if (!ans.length) return '';
  if (!bilanAn || !ans.includes(bilanAn)) bilanAn = ans.includes(+today.slice(0, 4)) ? +today.slice(0, 4) : ans[ans.length - 1];
  const rows = bilanRows(bilanAn), T = bilanSum(rows);
  const byM = {}; rows.forEach(r => (byM[r.m] = byM[r.m] || []).push(r));
  const months = Object.keys(byM).map(Number).sort((a, b) => a - b);
  const line = (lab, v, cl) => '<dt' + (cl ? ' class="' + cl + '"' : '') + '>' + lab + '</dt><dd class="num' + (cl ? ' ' + cl : '') + '">' + v + '</dd>';
  return '<details class="panel" id="bilanD"' + (bilanOpen ? ' open' : '') + '><summary><b>Bilan de l’année</b> <span class="muted small">' + bilanAn + ' · ' + eur(T.reste) + ' à partager</span></summary>' +
    '<div style="display:flex;flex-direction:column;gap:12px;margin-top:12px">' +
    '<div class="row" style="justify-content:space-between;align-items:flex-end"><label class="f" style="flex:0 1 120px">Année<select id="bilanAn">' + ans.map(a => '<option' + (a === bilanAn ? ' selected' : '') + '>' + a + '</option>').join('') + '</select></label><button type="button" data-bilancsv>Exporter en CSV</button></div>' +
    '<dl class="gain-calc">' + line('Chiffre d’affaires', eur(T.ca)) + line('<span class="dot c"></span>Charges', '− ' + eur(T.ch)) + line('<span class="dot d"></span>Dépenses', '− ' + eur(T.dep)) + (T.rec ? line('<span class="dot v"></span>Covoiturage', '+ ' + eur(T.rec)) : '') + line('<span class="dot r"></span>Reste à partager', eur(T.reste), 'tot') + '</dl>' +
    '<div class="gain-p"><div class="gp"><span class="small">Alexandre</span><b class="num">' + eur(T.A) + '</b></div><div class="gp"><span class="small">Antoine</span><b class="num">' + eur(T.An) + '</b></div></div>' +
    '<p class="small muted" style="margin:0">' + T.n + ' formation' + (T.n > 1 ? 's' : '') + ' · ' + T.soldees + ' soldée' + (T.soldees > 1 ? 's' : '') + (T.sans ? ' · ' + T.sans + ' sans tarif (non comptée' + (T.sans > 1 ? 's' : '') + ')' : '') + '</p>' +
    '<table class="bilan-t"><thead><tr><th>Mois</th><th>CA</th><th>Reste</th><th>Alex.</th><th>Antoine</th></tr></thead><tbody>' + months.map(m => {
      const s = bilanSum(byM[m]); return '<tr><td>' + MOIS[m - 1].slice(0, 4) + (MOIS[m - 1].length > 4 ? '.' : '') + ' <span class="muted">(' + s.n + ')</span></td><td class="num">' + eur0(s.ca) + '</td><td class="num">' + eur0(s.reste) + '</td><td class="num">' + eur0(s.A) + '</td><td class="num">' + eur0(s.An) + '</td></tr>'; }).join('') + '</tbody></table>' +
    objectifHtml(T, rows) + funnelHtml(bilanAn) + '<p class="small muted" style="margin:0">Montants à recevoir par chacun : part du reste + frais avancés − covoiturage déjà encaissé. Les formations soldées utilisent le calcul figé.</p></div></details>';
}
function exportBilan() {
  const rows = bilanRows(bilanAn);
  dlCsv('bilan_' + bilanAn + '_2A_Travail.csv', [['Formation', 'Client', 'Premier jour', 'Tarif', 'Charges', 'Dépenses', 'Covoiturage', 'Reste à partager', 'Alexandre', 'Antoine', 'Soldée le'].join(';')].concat(rows.map(r => {
    const g = r.g; const part = p => g ? (g.gens.filter(x => x.p === p).reduce((s, x) => s + x.s + x.a - (x.e || 0), 0)) : '';
    const n2 = v => v === '' ? '' : (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
    return [r.f.intitule, r.f.client, r.f.date_debut, g ? n2(g.prix) : '', g ? n2(g.ch) : '', g ? n2(g.dep) : '', g ? n2(g.rec || 0) : '', g ? n2(g.reste) : '', n2(part('Alexandre')), n2(part('Antoine')), r.f.solde_le || ''].map(csvCell).join(';'); }))); toast('Bilan exporté');
}
document.addEventListener('toggle', e => { if (e.target && e.target.id === 'bilanD') bilanOpen = e.target.open; }, true);
document.addEventListener('change', e => { if (e.target && e.target.id === 'bilanAn') { bilanAn = +e.target.value; bilanOpen = true; renderFormations(); } });
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-bilancsv]')) exportBilan(); });

// ===== v14 : paiement, liens, retours, agenda (.ics), objectif, parcours commercial, photos hors connexion
let RG = {};
async function loadReglages() { try { const r = await fetchAll('reglages', 'cle'); RG = {}; r.forEach(x => RG[x.cle] = x.valeur); } catch (e) { RG = RG || {}; } }
const OBJ_KEY = 'objectif_annuel_par_personne';
const objectif = () => { const v = +RG[OBJ_KEY]; return v > 0 ? v : 48000; };

// ----- facture / paiement
const payState = f => f.paye_le ? 'paye' : f.facture_le ? 'attente' : 'afaire';
const joursDepuis = d => -daysTo(d);
function payLine(f) {
  if (!f || f.statut === 'Annulée' || !+f.prix) return '';
  const s = payState(f);
  if (s === 'paye') return '<div class="small" style="margin-top:6px"><span class="chip ok">Payée le ' + esc(fdate(f.paye_le)) + '</span></div>';
  if (s === 'attente') { const j = joursDepuis(dateOnly(f.facture_le)); return '<div class="small" style="margin-top:6px"><span class="chip ' + (j >= 30 ? 'late' : 'soon') + '">Facture envoyée le ' + esc(fdate(f.facture_le)) + ' · en attente depuis ' + j + ' j</span></div>'; }
  return '';
}
function fdate(d) { const s = dateOnly(d); return s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : ''; }
function payItems() {
  const out = [];
  FO.forEach(f => { if (f.statut === 'Annulée' || payState(f) !== 'attente') return; const j = joursDepuis(dateOnly(f.facture_le)); if (j < 30) return;
    out.push('<li><div><b>' + esc(f.client || f.intitule) + ' · facture non payée</b><div class="small">Envoyée il y a ' + j + ' jours : relancer le client pour le paiement</div></div><button data-fopen="' + esc(f.id) + '">Ouvrir</button></li>'); });
  return out;
}
function devisItems() {
  const out = [];
  CLI.forEach(r => { if (!/^Devis envoyés/i.test(r.rubrique || '') || !/^\d{4}-\d{2}-\d{2}$/.test(r.quand || '') || r.quand > today || !isMe(r.qui)) return;
    out.push('<li><div><b>' + esc(r.structure) + ' · devis à relancer</b><div class="small">' + esc(r.prochaine_action || 'Relancer le devis') + ' · prévu ' + esc(rel(r.quand)) + '</div></div></li>'); });
  return out;
}

// ----- bloc « Suivi » dans l'onglet Infos : facturation, liens utiles, retours
const liensOf = f => Array.isArray(f.liens) ? f.liens : [];
function lienUrl(u) { u = String(u || '').trim(); if (!u) return ''; if (!/^https?:\/\//i.test(u)) u = 'https://' + u; try { const x = new URL(u); return /^https?:$/.test(x.protocol) && x.hostname.includes('.') ? x.href : ''; } catch (e) { return ''; } }
function liensHtml(f) {
  const L = liensOf(f);
  return (L.map((l, i) => '<li><div style="min-width:0"><a href="' + esc(l.u) + '" target="_blank" rel="noopener noreferrer"><b>' + esc(l.t || l.u) + '</b></a></div><button type="button" class="small" data-ldel="' + i + '">Retirer</button></li>').join('')) || '<li class="muted">Aucun lien pour le moment.</li>';
}

function scanLien(f) { const L = liensOf(f); return L.find(l => /onedrive|dossier/i.test(l.t || '')) || L.find(l => /1drv\.ms|onedrive\.live|sharepoint\.com/i.test(l.u || '')) || null; }
function scanHtml(f) {
  const l = scanLien(f);
  return l
    ? '<div class="scanbar"><a class="btn primary" href="' + esc(l.u) + '" target="_blank" rel="noopener noreferrer" id="f_scan_go">📷 Scanner / ouvrir le dossier OneDrive</a><div class="muted small">Dans OneDrive : <b>+ → Scanner</b>, tout photographier, enregistrer en <b>PDF</b> dans <b>2_Emargements</b> ou <b>7_Evaluations</b>, puis cocher « Émargements et évaluations récupérés ».</div></div>'
    : '<div class="scanbar"><button type="button" id="f_scan_add">📷 Scanner : ajouter le dossier OneDrive</button><div class="muted small">Collez une fois le lien du dossier de la session (OneDrive → Partager → Copier le lien). Le bouton Scanner apparaîtra ici.</div></div>';
}
function scanRefresh(f) { const e = $('f_scan'); if (e) e.innerHTML = scanHtml(f); }
function fSuiviHtml(f) {
  return '<div class="suivi"><h3>Facturation</h3><div class="row"><label class="f">Facture envoyée le<input type="date" id="f_fact" value="' + esc(dateOnly(f.facture_le)) + '"></label><label class="f">Payée le<input type="date" id="f_paye" value="' + esc(dateOnly(f.paye_le)) + '"></label></div><div id="f_payl">' + payLine(f) + '</div>' +
    '<h3>Liens utiles</h3><ul class="list" id="f_liens">' + liensHtml(f) + '</ul>' +
    '<div class="row"><label class="f" style="flex:1 1 120px">Nom du lien<input id="f_lt" autocomplete="off" placeholder="ex. Dossier OneDrive"></label><label class="f" style="flex:2 1 180px">Adresse<input id="f_lu" inputmode="url" autocomplete="off" placeholder="https://…"></label><button type="button" id="f_ladd">Ajouter</button></div>' +
    '<h3>Retours après la session</h3><label class="f">Ce qui a bien marché, ce qu’il faut changer<textarea id="f_ret" rows="4" placeholder="Retours des stagiaires, du client, idées pour la prochaine fois">' + esc(f.retours || '') + '</textarea></label>' +
    '<div class="row" style="justify-content:space-between"><button type="button" id="f_ics">Ajouter à mon agenda</button><button type="button" id="f_dup">Dupliquer cette formation</button><span class="muted small" id="f_retm"></span></div></div>';
}
function fSuiviInit(f) {
  const save = async msg => { f.maj = nowIso(); if (await persist({ table: 'formations', op: 'upsert', row: { ...f } }) && msg) toast(msg); };
  const dates = async () => { f.facture_le = $('f_fact').value || null; f.paye_le = $('f_paye').value || null; $('f_payl').innerHTML = payLine(f); await save('Facturation enregistrée'); };
  $('f_fact').onchange = dates; $('f_paye').onchange = dates;
  $('f_ladd').onclick = async () => {
    const u = lienUrl($('f_lu').value); if (!u) { toast('Adresse du lien non valide.'); return; }
    f.liens = liensOf(f).concat([{ t: $('f_lt').value.trim() || new URL(u).hostname, u }]); $('f_liens').innerHTML = liensHtml(f); $('f_lt').value = ''; $('f_lu').value = ''; scanRefresh(f); await save('Lien ajouté');
  };
  $('f_liens').onclick = async e => { const b = e.target.closest('[data-ldel]'); if (!b) return; f.liens = liensOf(f).filter((x, i) => i !== +b.dataset.ldel); $('f_liens').innerHTML = liensHtml(f); scanRefresh(f); await save('Lien retiré'); };
  $('f_ret').onchange = async () => { f.retours = $('f_ret').value.trim(); await save('Retours enregistrés'); };
  $('f_ics').onclick = () => exportIcs([f]); $('f_dup').onclick = () => fDupDialog(f);
  if ($('f_scan')) $('f_scan').onclick = e => { if (!e.target.closest('#f_scan_add')) return; fTab = 'infos'; fTabShow(); $('f_lt').value = 'Dossier OneDrive'; $('f_lu').scrollIntoView({ block: 'center' }); $('f_lu').focus(); };
}

// ----- agenda téléphone (.ics)
const icsEsc = s => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const icsDay = (d, plus) => { const x = new Date(dateOnly(d) + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + (plus || 0)); return x.toISOString().slice(0, 10).replace(/-/g, ''); };
const icsFold = l => { const out = []; while (l.length > 60) { out.push(l.slice(0, 60)); l = ' ' + l.slice(60); } out.push(l); return out.join('\r\n'); };
function icsText(L) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const ev = L.filter(f => dateOnly(f.date_debut)).map(f => ['BEGIN:VEVENT', 'UID:' + f.id + '@2aformation.com', 'DTSTAMP:' + stamp, 'DTSTART;VALUE=DATE:' + icsDay(f.date_debut), 'DTEND;VALUE=DATE:' + icsDay(dateOnly(f.date_fin) || f.date_debut, 1),
    'SUMMARY:' + icsEsc('Formation : ' + (f.client ? f.client + ' – ' : '') + f.intitule), f.lieu ? 'LOCATION:' + icsEsc(f.lieu) : '', 'DESCRIPTION:' + icsEsc((f.dates_txt ? 'Dates : ' + f.dates_txt + '\n' : '') + (f.participants ? 'Participants : ' + f.participants + '\n' : '') + (f.responsable ? 'Responsable : ' + f.responsable : '')), 'END:VEVENT'].filter(Boolean).map(icsFold).join('\r\n'));
  return ev.length ? 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//2A Formation//2A Travail//FR\r\nCALSCALE:GREGORIAN\r\n' + ev.join('\r\n') + '\r\nEND:VCALENDAR\r\n' : '';
}
function exportIcs(L) {
  const t = icsText(L); if (!t) { toast('Ajoutez d’abord le premier jour de la formation.'); return; }
  const blob = new Blob([t], { type: 'text/calendar;charset=utf-8' }), l = document.createElement('a'); l.href = URL.createObjectURL(blob);
  l.download = L.length === 1 ? 'formation_' + (L[0].client || L[0].intitule).replace(/[^\w]+/g, '_').slice(0, 30) + '.ics' : 'formations_2A_Travail.ics'; document.body.appendChild(l); l.click(); l.remove(); toast(L.length === 1 ? 'Fichier agenda prêt : ouvrez-le pour l’ajouter' : L.length + ' formations exportées');
}
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-icsall]')) exportIcs(FO.filter(f => f.statut !== 'Annulée' && dateOnly(f.date_debut) && dateOnly(f.date_fin || f.date_debut) >= today).sort(fSort)); });
const icsBarHtml0 = () => FO.some(f => f.statut !== 'Annulée' && dateOnly(f.date_debut) && dateOnly(f.date_fin || f.date_debut) >= today) ? '<div class="row" style="justify-content:flex-end"><button type="button" class="small" data-icsall>Toutes les formations à venir dans mon agenda</button></div>' : '';

// ----- bilan : objectif et parcours commercial
function objectifHtml(T, rows) {
  const obj = objectif(), pc = v => Math.max(0, Math.min(100, Math.round(v / obj * 100)));
  let enc = 0, att = 0, nf = 0; rows.forEach(r => { if (!r.g || !r.g.prix) return; if (r.f.paye_le) enc += r.g.prix; else if (r.f.facture_le) att += r.g.prix; else nf += r.g.prix; });
  const bar = (p, v) => '<div class="gp"><span class="small">' + p + '</span><b class="num">' + eur0(v) + '</b><div class="gbar" style="height:10px"><i class="v" style="width:' + pc(v) + '%;background:var(--accent)"></i></div><span class="small muted">' + Math.round(v / obj * 100) + ' % de l’objectif</span></div>';
  return '<div class="obj"><h3 style="margin:0">Objectif de l’année</h3><div class="gain-p">' + bar('Alexandre', T.A) + bar('Antoine', T.An) + '</div>' +
    '<label class="f" style="flex:none;max-width:260px">Objectif par personne (€ par an)<input id="obj_v" inputmode="numeric" value="' + Math.round(obj) + '"></label>' +
    '<p class="small muted" style="margin:0">Encaissé : <b>' + eur0(enc) + '</b> · facturé, en attente : <b>' + eur0(att) + '</b> · pas encore facturé : <b>' + eur0(nf) + '</b> (chiffre d’affaires des formations de ' + bilanAn + ').</p></div>';
}
document.addEventListener('change', async e => {
  if (!e.target || e.target.id !== 'obj_v') return; const v = Math.round(num(e.target.value)); if (!(v > 0)) { toast('Indiquez un montant.'); e.target.value = Math.round(objectif()); return; }
  RG[OBJ_KEY] = String(v); bilanOpen = true; renderFormations(); await persist({ table: 'reglages', op: 'upsert', row: { cle: OBJ_KEY, valeur: String(v), maj: nowIso(), maj_par: me.prenom } });
});
function funnelHtml(an) {
  const calls = allCalls().filter(x => x.a && String(x.a.date || '').slice(0, 4) === String(an)), joints = calls.filter(x => /^Joint/.test(x.a.res || '')), rdv = calls.filter(x => x.a.res === 'Joint – intéressé (RDV)');
  const dev = CLI.filter(r => /^Devis (envoyés|acceptés)/i.test(r.rubrique || '')).length, sig = FO.filter(f => f.statut !== 'Annulée' && fAn(f) === an).length;
  const S = [['Appels passés', calls.length], ['Établissements joints', joints.length], ['Intéressés (rendez-vous)', rdv.length], ['Devis en cours', dev], ['Formations signées', sig]], mx = Math.max(1, ...S.map(s => s[1]));
  return '<div class="funnel"><h3 style="margin:0">Du premier appel à la formation signée</h3>' + S.map(([l, v]) => '<div class="fn-r"><span class="small">' + l + '</span><div class="fn-b"><i style="width:' + Math.max(v ? 4 : 0, Math.round(v / mx * 100)) + '%"></i></div><b class="num">' + v + '</b></div>').join('') +
    '<p class="small muted" style="margin:0">' + (calls.length ? Math.round(joints.length / calls.length * 100) + ' % des appels aboutissent à une personne, ' + Math.round(rdv.length / Math.max(1, joints.length) * 100) + ' % des personnes jointes sont intéressées. ' : '') + '« Devis en cours » = devis envoyés ou acceptés aujourd’hui ; « signées » = formations de ' + an + '.</p></div>';
}

// ----- photos de justificatifs gardées hors connexion
let pjDbP = null;
const pjDb = () => pjDbP || (pjDbP = new Promise((res, rej) => { const r = indexedDB.open('phoning-pj', 1); r.onupgradeneeded = () => r.result.createObjectStore('q', { keyPath: 'path' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
const pjTx = async (mode, fn) => { const db = await pjDb(); return new Promise((res, rej) => { const t = db.transaction('q', mode), q = fn(t.objectStore('q')); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
const pjPut = rec => pjTx('readwrite', s => s.put(rec)), pjGet = p => pjTx('readonly', s => s.get(p)), pjDel = p => pjTx('readwrite', s => s.delete(p));
const pjCount = () => (ls.pjq || []).length;
let pjBusy = false;
async function pjFlush() {
  if (pjBusy || !pjCount() || navigator.onLine === false) return; pjBusy = true; let n = 0;
  try {
    for (const path of (ls.pjq || []).slice()) {
      let rec = null; try { rec = await pjGet(path); } catch (e) {}
      if (rec) { let error = null; try { ({ error } = await sb.storage.from('justificatifs').upload(path, rec.blob, { upsert: true, contentType: rec.type })); } catch (e) { error = e; } if (error) break; if (rec.old) sb.storage.from('justificatifs').remove([rec.old]); n++; }
      try { await pjDel(path); } catch (e) {}
      ls.pjq = (ls.pjq || []).filter(p => p !== path); save();
    }
  } finally { pjBusy = false; syncChip(); }
  if (n) toast(n > 1 ? n + ' justificatifs envoyés' : 'Justificatif envoyé');
}
addEventListener('online', pjFlush); setInterval(pjFlush, 20000); setTimeout(pjFlush, 3000);
async function pjQueue(d, f2, path, old) {
  try { await pjPut({ path, blob: f2, type: f2.type || 'application/octet-stream', old }); } catch (e) { toast('Pas de réseau : ajoutez le justificatif plus tard.'); return false; }
  ls.pjq = (ls.pjq || []).filter(p => p !== path).concat([path]); save(); syncChip(); return true;
}

// ===== v15 : sauvegarde Excel, dupliquer une formation
const icsBarHtml = () => icsBarHtml0() + '<div class="row" style="justify-content:flex-end"><button type="button" class="small" data-backup>Sauvegarde Excel</button></div>';
const crcT = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zipStore(files) {
  const enc = new TextEncoder(), out = [], cen = []; let off = 0;
  files.forEach(f => {
    const nm = enc.encode(f.name), crc = crc32(f.data), n = f.data.length;
    const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, n, true); h.setUint32(22, n, true); h.setUint16(26, nm.length, true);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, n, true); c.setUint32(24, n, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    out.push(new Uint8Array(h.buffer), nm, f.data); cen.push(new Uint8Array(c.buffer), nm); off += 30 + nm.length + n;
  });
  const cs = cen.reduce((s, a) => s + a.length, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
  return new Blob([...out, ...cen, new Uint8Array(e.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
const xe = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const xcol = i => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
function sheetXml(rows) {
  const keys = []; rows.forEach(r => Object.keys(r).forEach(k => { if (!keys.includes(k)) keys.push(k); }));
  const cell = (v, r, c) => { const ref = xcol(c) + r; if (v === null || v === undefined || v === '') return ''; if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '"><v>' + v + '</v></c>'; if (typeof v === 'boolean') v = v ? 'oui' : 'non'; if (typeof v === 'object') v = JSON.stringify(v); return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xe(v) + '</t></is></c>'; };
  const body = [keys].concat(rows.map(r => keys.map(k => r[k]))).map((l, i) => '<row r="' + (i + 1) + '">' + l.map((v, c) => cell(v, i + 1, c)).join('') + '</row>').join('');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + body + '</sheetData></worksheet>';
}
function xlsxBlob(sheets) {
  const enc = new TextEncoder(), F = (name, txt) => ({ name, data: enc.encode(txt) }), H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const files = [F('[Content_Types].xml', H + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' + sheets.map((s, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>'),
    F('_rels/.rels', H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + R + '/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    F('xl/workbook.xml', H + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + R + '"><sheets>' + sheets.map((s, i) => '<sheet name="' + xe(s[0]).slice(0, 31) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>'),
    F('xl/_rels/workbook.xml.rels', H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((s, i) => '<Relationship Id="rId' + (i + 1) + '" Type="' + R + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') + '</Relationships>')]
    .concat(sheets.map((s, i) => F('xl/worksheets/sheet' + (i + 1) + '.xml', sheetXml(s[1]))));
  return zipStore(files);
}
function exportBackup() {
  const S = [['Clients', CLI], ['Formations', FO], ['Étapes', FI], ['Dépenses', DE], ['Tâches', TA], ['Notes', NO]].map(([n, L]) => [n, (L || []).map(r => ({ ...r }))]);
  const blob = xlsxBlob(S), l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = 'Sauvegarde_2A_Travail_' + today + '.xlsx'; document.body.appendChild(l); l.click(); l.remove();
  toast('Sauvegarde prête : rangez-la dans OneDrive');
}
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-backup]')) exportBackup(); });

// ----- dupliquer une formation (2e session, reconduction)
function fDupDialog(f) {
  const old = $('fDupDlg'); if (old) old.remove();
  const dlg = document.createElement('dialog'); dlg.id = 'fDupDlg'; dlg.className = 'fnew';
  dlg.innerHTML = '<form id="fDupF" class="card" style="display:flex;flex-direction:column;gap:10px"><h2>Dupliquer la formation</h2><p class="muted small" style="margin:0">Pour <b>' + esc(f.client || 'cette structure') + '</b>. Tarif, lieu, charges et répartition sont repris ; les étapes repartent à zéro.</p>' +
    '<label class="f">Intitulé<input id="fd_int" required autocomplete="off" value="' + esc(f.intitule) + '"></label>' +
    '<div class="row"><label class="f">Premier jour<input type="date" id="fd_d1" required></label><label class="f">Dernier jour<input type="date" id="fd_d2"></label></div>' +
    '<div class="row"><label class="f">Tarif (€)<input id="fd_prix" inputmode="decimal" autocomplete="off" value="' + esc(f.prix || '') + '"></label><label class="f">Lieu<input id="fd_lieu" autocomplete="off" value="' + esc(f.lieu || '') + '"></label></div>' +
    '<div class="row" style="justify-content:flex-end"><button type="button" id="fd_x">Annuler</button><button class="primary" type="submit">Dupliquer</button></div></form>';
  document.body.appendChild(dlg); dlg.showModal();
  $('fd_x').onclick = () => dlg.close(); dlg.addEventListener('close', () => dlg.remove());
  $('fDupF').onsubmit = async e => {
    e.preventDefault(); const p = num($('fd_prix').value), d1 = $('fd_d1').value; if (!d1) { toast('Indiquez le premier jour.'); return; }
    dlg.close(); fTab = 'infos';
    await fCreate({ client: f.client, intitule: $('fd_int').value.trim() || f.intitule, d1, d2: $('fd_d2').value || null, prix: p && p > 0 ? p : null, lieu: $('fd_lieu').value.trim(), taux: f.taux_charges, part: f.part_alexandre, resp: f.responsable });
  };
}

function fBlock(f) {
  const it = fItems(f.id), d = it.filter(fOk).length, nx = fNext(f);
  return '<div class="panel"><div class="row" style="justify-content:space-between"><h2>' + esc(f.intitule) + '</h2><div class="row" style="gap:6px">' + (typeof EMG !== 'undefined' && EMG.aujourdhui(f.code_session) ? '<span class="chip soon">Émargement aujourd’hui</span>' : '') + lgChip(f) + '<span class="chip">' + esc(f.statut) + '</span></div></div><div class="muted">' + esc([f.client, fDates(f), f.lieu].filter(Boolean).join(' · ')) + (f.responsable ? ' · Responsable : ' + esc(f.responsable) : '') + '</div>' +
    remLine(f) + payLine(f) + '<div class="gauge" style="margin:10px 0"><i style="width:' + (it.length ? d / it.length * 100 : 0) + '%"></i></div><div class="row" style="justify-content:space-between"><span class="small">' + d + ' / ' + it.length + ' étapes' + (nx ? ' · <b>Prochaine :</b> ' + esc(nx.libelle) : it.length ? ' · tout est fait' : '') + (fDeps(f.id).length ? ' · Dépenses : <b>' + eur(fTotal(f.id)) + '</b>' : '') + (+f.prix ? ' · Reste à partager : <b>' + eur(gainCalc(f).reste) + '</b>' : '') + (fSolde(f) ? ' · <span class="chip ok">Soldée</span>' : '') + '</span><button data-fopen="' + esc(f.id) + '">Ouvrir</button></div></div>';
}
function renderFormations() {
  $('fMissing').hidden = TRAVAIL_OK; $('fMain').hidden = !TRAVAIL_OK || !!fOpen; $('fCard').hidden = !fOpen; if (!TRAVAIL_OK || fOpen) return;
  const act = FO.filter(fActive).sort(fSort), fin = FO.filter(f => !fActive(f)).sort((a, b) => fSort(b, a));
  $('fList').innerHTML = icsBarHtml() + bilanHtml() + (act.map(fBlock).join('') || '<div class="panel muted">Aucune formation en cours. Ajoutez la première avec le bouton ci-dessus.</div>') + (fin.length ? '<details class="panel"><summary><b>Terminées ou annulées</b> <span class="muted small">' + fin.length + '</span></summary><div style="display:flex;flex-direction:column;gap:12px;margin-top:12px">' + fin.map(fBlock).join('') + '</div></details>' : '') +
    (typeof EMG !== 'undefined' ? '<p class="small muted" style="margin:4px 0 0"><a href="#emargement" onclick="sessionStorage.setItem(\'emg_liste\',\'1\')">Tous les émargements</a> (sessions fictives ou sans formation liée)</p>' : '');
}
async function fCreate(o) {
  if (!o || o.target) o = {};
  const f = { id: uid(), intitule: o.intitule || 'Nouvelle formation', client: o.client || '', dates_txt: '', date_debut: o.d1 || null, date_fin: o.d2 || o.d1 || null, lieu: o.lieu || '', prix: o.prix || null, participants: '', responsable: me.prenom || '', statut: 'À préparer', notes: '', logement_statut: 'À réserver', logement_infos: '', logement_par: '', cree_le: nowIso(), maj: nowIso() };
  if (o.taux != null) f.taux_charges = o.taux; if (o.part != null) f.part_alexandre = o.part; if (o.resp) f.responsable = o.resp;
  const items = FTEMPLATE.map(([b, l], i) => ({ id: uid(), formation_id: f.id, libelle: l, ordre: i + 1, fait: false, fait_le: null, fait_par: '', bloc: b, note: '', note_par: '', note_le: null, sans_objet: false }));
  FO.push(f); FI.push(...items); fOpen = f.id; location.hash = 'formations'; renderFormations(); fCardRender();
  if (await persist({ table: 'formations', op: 'upsert', row: { ...f } }, () => { FO = FO.filter(x => x.id !== f.id); FI = FI.filter(i => i.formation_id !== f.id); fOpen = null; renderFormations(); })) await persist({ table: 'formation_items', op: 'upsert', row: items.map(i => ({ ...i })) });
}
let fNoteOpen = null;
function fItemsHtml(f) {
  const L = fItems(f.id), blocs = L.some(i => i.bloc); let cur = null;
  return L.map(i => {
    let h = '';
    if (blocs && (i.bloc || '') !== cur) { cur = i.bloc || ''; h += '<li class="fbloc">' + esc(FBLOCS[cur] || FBLOCS['']) + '</li>'; }
    const barre = fOk(i) ? ' style="text-decoration:line-through;opacity:.6"' : '';
    h += '<li><button class="chk' + (i.fait ? ' on' : '') + (i.sans_objet ? ' so' : '') + '" data-fitem="' + esc(i.id) + '" aria-label="' + (i.sans_objet ? 'Étape sans objet' : i.fait ? 'Décocher' : 'Cocher') + '">' + (i.fait ? '✓' : i.sans_objet ? '–' : '') + '</button><div><span' + barre + '>' + esc(i.libelle) + '</span>' + (i.sans_objet ? ' <span class="chip">Sans objet</span>' : '') +
      (i.fait && i.fait_par ? '<div class="muted small">fait par ' + esc(i.fait_par) + (i.fait_le ? ' le ' + fr(i.fait_le.slice(0, 10)) : '') + '</div>' : '') +
      (i.note && fNoteOpen !== i.id ? '<div class="small fnote">📝 ' + esc(i.note) + '<span class="muted"> · ' + esc(i.note_par || '') + (i.note_le ? ' le ' + fr(i.note_le.slice(0, 10)) : '') + '</span></div>' : '') +
      (fNoteOpen === i.id ? '<div class="fnoted"><label class="f">Note sur cette étape<textarea id="fn_txt" rows="3" maxlength="1000" placeholder="ex. devis jamais renvoyé signé : la convention signée du 27/03 fait foi">' + esc(i.note || '') + '</textarea></label><div class="row"><button type="button" class="primary" data-fnsave="' + esc(i.id) + '">Enregistrer la note</button><button type="button" data-fnso="' + esc(i.id) + '">' + (i.sans_objet ? 'Remettre à faire' : 'Sans objet') + '</button><button type="button" data-fncancel="1">Annuler</button></div><div class="muted small">« Sans objet » : l’étape compte comme faite ; la note doit dire pourquoi.</div></div>' : '') +
      '</div><button data-fnote="' + esc(i.id) + '" aria-label="Note sur cette étape">📝</button><button data-fdel="' + esc(i.id) + '" aria-label="Retirer cette étape">×</button></li>';
    return h;
  }).join('');
}
// sous-onglet « Émargement » de la fiche formation (emargement.js)
function fEmg(f) {
  const el = $('f_emg'); if (!el) return;
  if (typeof EMG === 'undefined') { el.innerHTML = '<div class="panel muted">Émargement indisponible : rechargez la page.</div>'; return; }
  if (!f.code_session) { el.innerHTML = '<div class="panel muted">Cette formation n’est pas encore reliée à un émargement. Claude prépare l’émargement depuis le classeur des formations à la demande d’Alexandre, puis inscrit le code de la session dans l’onglet Infos.</div>'; return; }
  EMG.monter(el, f.code_session);
}
// sous-onglet « Bilans » de la fiche formation (bilans.js)
function fBil(f) {
  const el = $('f_bil'); if (!el) return;
  if (typeof BIL === 'undefined') { el.innerHTML = '<div class="panel muted">Bilans indisponibles : rechargez la page.</div>'; return; }
  if (!f.code_session) { el.innerHTML = '<div class="panel muted">Cette formation n’est pas encore reliée à une session (code du classeur dans l’onglet Infos) : les bilans se préparent avec l’émargement.</div>'; return; }
  BIL.monter(el, f.code_session);
}
// sous-onglet « Convocations » de la fiche formation (convocations.js)
function fCnv(f) {
  const el = $('f_cnv'); if (!el) return;
  if (typeof CNV === 'undefined') { el.innerHTML = '<div class="panel muted">Convocations indisponibles : rechargez la page.</div>'; return; }
  if (!f.code_session) { el.innerHTML = '<div class="panel muted">Cette formation n’est pas encore reliée à une session (code du classeur dans l’onglet Infos) : les convocations se préparent avec l’émargement.</div>'; return; }
  CNV.monter(el, f.code_session);
}
// sous-onglet « Déroulé » de la fiche formation (deroule.js)
function fDer(f) {
  const el = $('f_der'); if (!el) return;
  if (typeof DER === 'undefined') { el.innerHTML = '<div class="panel muted">Déroulé indisponible : rechargez la page.</div>'; return; }
  if (!f.code_session) { el.innerHTML = '<div class="panel muted">Cette formation n’est pas encore reliée à une session (code du classeur dans l’onglet Infos) : le déroulé se rattache au code de la session.</div>'; return; }
  DER.monter(el, f.code_session);
}
// à l'ouverture d'une fiche : un jour de formation, on arrive directement sur l'émargement
const fTabDefaut = id => { const f = FO.find(x => x.id === id); return f && typeof EMG !== 'undefined' && EMG.aujourdhui(f.code_session) ? 'emarg' : 'infos'; };
function fCardRender() {
  const f = FO.find(x => x.id === fOpen); if (!f) { fOpen = null; renderFormations(); return; }
  let arm = false;
  $('fCard').innerHTML = '<div class="card"><div class="row" style="justify-content:space-between"><h2>' + esc(f.intitule) + '</h2><button id="f_close">Retour à la liste</button></div>' + fTabsHtml(f) +
    '<div data-ft="infos" class="ftab">' +
    '<label class="f">Intitulé<input id="f_int" value="' + esc(f.intitule) + '"></label><label class="f">Structure cliente<input id="f_cli" list="tClients" value="' + esc(f.client) + '"></label>' +
    '<div class="row"><label class="f">Dates (texte)<input id="f_dt" value="' + esc(f.dates_txt) + '" placeholder="ex. 26-27/11 + 14/12/2026"></label><label class="f">Premier jour<input type="date" id="f_d1" value="' + esc(dateOnly(f.date_debut)) + '"></label><label class="f">Dernier jour<input type="date" id="f_d2" value="' + esc(dateOnly(f.date_fin)) + '"></label></div>' +
    '<div class="row"><label class="f">Lieu<input id="f_lieu" value="' + esc(f.lieu) + '"></label><label class="f">Participants<input id="f_part" value="' + esc(f.participants) + '"></label></div>' +
    '<div class="row"><label class="f">Responsable<select id="f_resp"><option value="">—</option>' + pourOptions(f.responsable) + '</select></label><label class="f">Statut<select id="f_stat">' + FSTAT.map(x => '<option' + (x === f.statut ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></label></div>' +
    '<label class="f">Code de la session (classeur, pour l’émargement)<input id="f_code" value="' + esc(f.code_session || '') + '" placeholder="ex. 2026-11-ADSEA05" autocomplete="off" autocapitalize="characters"></label>' +
    '<label class="f">Notes<textarea id="f_notes" rows="3">' + esc(f.notes) + '</textarea></label>' + fSuiviHtml(f) +
    '<div class="row" style="justify-content:space-between"><button id="f_del">Supprimer la formation</button><button class="primary" id="f_save">Enregistrer</button></div></div>' +
    '<div data-ft="etapes" class="ftab"><div id="f_scan">' + scanHtml(f) + '</div><ul class="list" id="fItems"></ul>' +
    '<div class="row"><label class="f" style="flex:3 1 220px">Ajouter une étape<input id="f_new" autocomplete="off"></label><button id="f_addi">Ajouter</button></div></div>' +
    '<div data-ft="logement" class="ftab lg"><div class="row" style="justify-content:space-between;align-items:center"><h3>Logement</h3><span id="f_lgc">' + lgChip(f) + '</span></div>' +
      '<div class="row seg" id="f_lgs"><button type="button" data-lgb="0" aria-pressed="' + (f.logement_statut !== 'Pas besoin') + '">Logement à prévoir</button><button type="button" data-lgb="1" aria-pressed="' + (f.logement_statut === 'Pas besoin') + '">Pas besoin</button></div>' +
      '<div id="f_lgl" class="lgl">' + lgListHtml(f) + '</div>' +
      '<div class="muted small" id="f_lgp">' + (f.logement_par ? 'Mis à jour par ' + esc(f.logement_par) : '') + '</div>' +
      '<div class="small" id="f_lgd">' + lgDepHtml(f) + '</div></div>' +
    '<div data-ft="depenses" class="ftab" id="f_dep"></div>' +
    '<div data-ft="emarg" class="ftab" id="f_emg"></div>' +
    '<div data-ft="deroule" class="ftab" id="f_der"></div>' +
    '<div data-ft="bilans" class="ftab" id="f_bil"></div>' +
    '<div data-ft="convoc" class="ftab" id="f_cnv"></div>' +
    '</div>';
  $('fItems').innerHTML = fItemsHtml(f); renderDepenses(f); fTabShow(); if (fTab === 'emarg') fEmg(f); if (fTab === 'bilans') fBil(f); if (fTab === 'convoc') fCnv(f); if (fTab === 'deroule') fDer(f);
  $('fCard').onclick = e => { const g = e.target.closest('[data-ft-go]'); if (g) { fTab = g.dataset.ftGo; fTabShow(); if (fTab === 'emarg') fEmg(f); else if (typeof EMG !== 'undefined') EMG.quitter(); if (fTab === 'bilans') fBil(f); else if (typeof BIL !== 'undefined') BIL.quitter(); if (fTab === 'convoc') fCnv(f); else if (typeof CNV !== 'undefined') CNV.quitter(); if (fTab === 'deroule') fDer(f); else if (typeof DER !== 'undefined') DER.quitter(); } };
  $('f_close').onclick = () => { if (typeof EMG !== 'undefined') EMG.quitter(); if (typeof BIL !== 'undefined') BIL.quitter(); if (typeof CNV !== 'undefined') CNV.quitter(); if (typeof DER !== 'undefined') DER.quitter(); fOpen = null; renderFormations(); };
  const lgSave = async msg => { lgSync(f); f.logement_par = me.prenom; f.maj = nowIso(); $('f_lgc').innerHTML = lgChip(f); $('f_lgp').textContent = 'Mis à jour par ' + me.prenom; if (await persist({ table: 'formations', op: 'upsert', row: { ...f } }) && msg) toast(msg); };
  const lgRedraw = () => { $('f_lgl').innerHTML = lgListHtml(f); $('f_lgs').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', (b.dataset.lgb === '1') === (f.logement_statut === 'Pas besoin'))); };
  const lgItems = () => (f.logements = lgList(f).map(x => ({ ...x })));
  $('f_lgs').onclick = e => { const b = e.target.closest('[data-lgb]'); if (!b) return; f.logement_statut = b.dataset.lgb === '1' ? 'Pas besoin' : 'À réserver'; lgArm = null; lgRedraw(); lgSave(b.dataset.lgb === '1' ? 'Noté : pas de logement' : 'Logement à prévoir'); };
  $('f_lgl').onclick = e => {
    if (e.target.closest('#f_lgadd')) { const L = lgItems(), last = L[L.length - 1]; L.push({ id: uid(), du: (last && last.au) || dateOnly(f.date_debut) || '', au: '', type: 'hotel', lieu: '', statut: 'À réserver', prix: null, par: me.prenom || '', infos: '' }); lgArm = null; lgRedraw(); lgSave('Logement ajouté'); return; }
    const st = e.target.closest('[data-lgst]'); if (st) { const i = +st.closest('[data-lgi]').dataset.lgi, L = lgItems(); L[i].statut = st.dataset.lgst; lgRedraw(); lgSave(st.dataset.lgst === 'Réservé' ? 'Logement noté comme réservé' : 'Logement à réserver'); return; }
    const d = e.target.closest('[data-lgdel]'); if (d) { const i = +d.dataset.lgdel; if (lgArm !== i) { lgArm = i; lgRedraw(); return; } lgArm = null; const L = lgItems(); L.splice(i, 1); lgRedraw(); lgSave('Logement supprimé'); }
  };
  $('f_lgl').onchange = e => { const el = e.target.closest('[data-k]'), it = el && el.closest('[data-lgi]'); if (!it) return; const i = +it.dataset.lgi, k = el.dataset.k, L = lgItems();
    L[i][k] = k === 'prix' ? ((v => v > 0 ? Math.round(v * 100) / 100 : null)(num(el.value))) : el.value; if (k === 'type') { if (el.value === 'proches') { L[i].prix = null; } lgRedraw(); } lgSave('Logement enregistré'); };
  fSuiviInit(f);
  $('f_save').onclick = async () => { const d1 = $('f_d1').value, d2 = $('f_d2').value; Object.assign(f, { intitule: $('f_int').value.trim() || f.intitule, client: $('f_cli').value.trim(), dates_txt: $('f_dt').value.trim(), date_debut: d1 || null, date_fin: d2 || null, lieu: $('f_lieu').value.trim(), code_session: $('f_code').value.trim().toUpperCase() || null, participants: $('f_part').value.trim(), responsable: $('f_resp').value, statut: $('f_stat').value, notes: $('f_notes').value.trim(), logement_infos: $('f_lgi').value.trim(), maj: nowIso() }); if (await persist({ table: 'formations', op: 'upsert', row: { ...f } })) toast('Enregistré'); };
  $('f_del').onclick = async () => { if (!arm) { arm = true; $('f_del').textContent = 'Confirmer la suppression'; return; } FO = FO.filter(x => x.id !== f.id); FI = FI.filter(i => i.formation_id !== f.id); fOpen = null; renderFormations(); await persist({ table: 'formations', op: 'delete', key: 'id', val: f.id }); };
  $('f_addi').onclick = async () => { const l = $('f_new').value.trim(); if (!l) return; const it = { id: uid(), formation_id: f.id, libelle: l, ordre: Math.max(0, ...fItems(f.id).map(i => i.ordre)) + 1, fait: false, fait_le: null, fait_par: '', bloc: '', note: '', note_par: '', note_le: null, sans_objet: false }; FI.push(it); $('f_new').value = ''; $('fItems').innerHTML = fItemsHtml(f); await persist({ table: 'formation_items', op: 'upsert', row: { ...it } }); };
  $('fItems').onclick = async e => {
    const c = e.target.closest('[data-fitem]'), d = e.target.closest('[data-fdel]'), nb = e.target.closest('[data-fnote]'), ns = e.target.closest('[data-fnsave]'), nso = e.target.closest('[data-fnso]');
    const redraw = () => { $('fItems').innerHTML = fItemsHtml(f); fTabsRefresh(f); const t = $('fn_txt'); if (t) t.focus(); };
    if (e.target.closest('[data-fncancel]')) { fNoteOpen = null; redraw(); return; }
    if (nb) { fNoteOpen = fNoteOpen === nb.dataset.fnote ? null : nb.dataset.fnote; redraw(); return; }
    if (ns || nso) {
      const i = FI.find(x => x.id === (ns ? ns.dataset.fnsave : nso.dataset.fnso)); if (!i) return;
      const txt = ($('fn_txt') ? $('fn_txt').value : '').trim(), prev = { ...i };
      if (nso && !i.sans_objet && !txt) { toast('Écrivez d’abord pourquoi cette étape est sans objet.'); if ($('fn_txt')) $('fn_txt').focus(); return; }
      if (txt !== (i.note || '')) { i.note = txt; i.note_par = txt ? me.prenom : ''; i.note_le = txt ? nowIso() : null; }
      if (nso) { i.sans_objet = !i.sans_objet; if (i.sans_objet) { i.fait = false; i.fait_le = null; i.fait_par = ''; } }
      fNoteOpen = null; redraw();
      if (await persist({ table: 'formation_items', op: 'upsert', row: { ...i } }, () => { Object.assign(i, prev); redraw(); })) toast(nso ? (i.sans_objet ? 'Étape notée sans objet' : 'Étape remise à faire') : 'Note enregistrée');
      return;
    }
    if (c) { const i = FI.find(x => x.id === c.dataset.fitem); if (!i) return; if (i.sans_objet) { toast('Étape sans objet : ouvrez 📝 puis « Remettre à faire ».'); return; } i.fait = !i.fait; i.fait_le = i.fait ? nowIso() : null; i.fait_par = i.fait ? me.prenom : ''; $('fItems').innerHTML = fItemsHtml(f); fTabsRefresh(f); await persist({ table: 'formation_items', op: 'upsert', row: { ...i } }, () => { i.fait = !i.fait; $('fItems').innerHTML = fItemsHtml(f); }); }
    if (d) { FI = FI.filter(x => x.id !== d.dataset.fdel); $('fItems').innerHTML = fItemsHtml(f); await persist({ table: 'formation_items', op: 'delete', key: 'id', val: d.dataset.fdel }); }
  };
}

// ----- notes et décisions
function renderNotes() {
  $('nMissing').hidden = TRAVAIL_OK; $('nMain').hidden = !TRAVAIL_OK; if (!TRAVAIL_OK) return;
  const f = ls.nf || 'tout'; seg('nSeg', [['tout', 'Tout', NO.length], ['dec', 'Décisions', NO.filter(n => n.decision).length]], f);
  const l = NO.filter(n => f === 'tout' || n.decision).slice().sort((a, b) => (b.cree_le || '').localeCompare(a.cree_le || '')).slice(0, 80);
  $('nList').innerHTML = l.map(n => '<li><div><div class="small"><b>' + esc(n.auteur) + '</b> · ' + esc(fdt(n.cree_le)) + (n.decision ? ' <span class="chip ok">Décision</span>' : '') + '</div><div style="white-space:pre-wrap">' + esc(n.texte) + '</div></div>' + (n.auteur === me.prenom ? '<button data-ndel="' + esc(n.id) + '">' + (nArm === n.id ? 'Confirmer' : 'Supprimer') + '</button>' : '') + '</li>').join('') || '<li class="muted">Rien pour l’instant.</li>';
}

// ----- accueil (v24) : bandeau vert, chiffres de l'année, à faire, formations, équipe, fil d'activité
const lundi = () => { const d = new Date(today + 'T12:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); };
const deP = p => (/^[aeiouyéèêh]/i.test(p || '') ? 'd’' : 'de ') + p;
const pl = (n, s, p) => n + ' ' + (n > 1 ? (p || s + 's') : s);
const quand = d => { const s = String(d || ''), j = s.slice(0, 10); if (!j) return ''; const n = -daysTo(j);
  if (n <= 0) return s.length > 10 ? new Date(s).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : 'aujourd’hui';
  if (n === 1) return 'hier'; if (n < 7) return new Date(j + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long' }); return fr(j).slice(0, 5); };
const ACC_MASQUES = ['Sybille']; // cachées sur l'accueil pour le moment (Sybille utilisera l'appli plus tard)
const equipe = () => [...new Set(Object.values(MEMBRES))].filter(p => p && !ACC_MASQUES.includes(p)).sort((x, y) => x === me.prenom ? -1 : y === me.prenom ? 1 : x.localeCompare(y));
const fAVenir = () => FO.filter(f => fActive(f) && (!f.date_fin || f.date_fin >= today) && !(f.date_debut && f.date_debut < today && !f.date_fin)).sort(fSort);
function mjKpis() {
  if (!TRAVAIL_OK || !DEP_OK) return '';
  const an = +today.slice(0, 4), T = bilanSum(bilanRows(an)), obj = objectif(), part = me.prenom === 'Antoine' ? T.An : T.A, pc = Math.max(0, Math.min(100, Math.round(part / obj * 100)));
  const dev = CLI.filter(r => /^Devis (envoyés|acceptés)/i.test(r.rubrique || '')), rel2 = dev.filter(r => /^Devis envoyés/i.test(r.rubrique || '') && dateOnly(r.quand) && dateOnly(r.quand) <= today).length;
  const att = FO.filter(f => f.statut !== 'Annulée' && +f.prix && payState(f) === 'attente'), attS = att.reduce((s, f) => s + (+f.prix || 0), 0), vieux = att.filter(f => joursDepuis(dateOnly(f.facture_le)) >= 30).length;
  const av = FO.filter(f => fActive(f) && dateOnly(f.date_debut) >= today).length;
  return '<a class="kpi" href="#formations"><span class="k-t">Chiffre d’affaires ' + an + '</span><span class="k-n">' + eur0(T.ca) + '</span><span class="bc-g"><i style="width:' + pc + '%"></i></span><span class="k-s muted">Votre part : ' + eur0(part) + ' · ' + pc + ' % de l’objectif</span></a>' +
    '<a class="kpi" href="#formations"><span class="k-t">Formations</span><span class="k-n">' + T.n + '</span><span class="k-s">' + (T.n > 1 ? 'signées' : 'signée') + ' en ' + an + ' · <b>' + av + ' à venir</b></span></a>' +
    '<a class="kpi" href="#clients"><span class="k-t">Devis en cours</span><span class="k-n">' + dev.length + '</span><span class="k-s">' + (rel2 ? '<span class="chip dec">' + rel2 + ' à relancer</span>' : 'rien à relancer') + '</span></a>' +
    '<a class="kpi" href="#formations"><span class="k-t">Factures en attente</span><span class="k-n">' + eur0(attS) + '</span><span class="k-s">' + (vieux ? '<span class="chip late">' + vieux + ' depuis plus de 30 j</span>' : att.length ? pl(att.length, 'facture') : 'aucune') + '</span></a>';
}
function mjFormations() {
  const l = fAVenir().slice(0, 3); if (!l.length) return '<span class="muted">Aucune formation à venir enregistrée.</span>';
  return l.map(f => { const it = fItems(f.id), d = it.filter(fOk).length, nx = fNext(f), d1 = dateOnly(f.date_debut), em = typeof EMG !== 'undefined' && EMG.aujourdhui(f.code_session);
    const dt = d1 ? '<b>' + +d1.slice(8, 10) + '</b><span>' + new Date(d1 + 'T12:00').toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '') + '</span>' : '<b>?</b><span>date</span>';
    return '<div class="nf" data-fopen="' + esc(f.id) + '"><div class="dt">' + dt + '</div><div style="flex:1;min-width:0"><b>' + esc(f.intitule) + '</b><div class="muted small">' + esc([f.client, fDates(f), f.responsable].filter(Boolean).join(' · ')) + '</div>' +
      (it.length ? '<div class="pg"><span class="bc-g"><i style="width:' + Math.round(d / it.length * 100) + '%"></i></span><span class="small num">' + d + '/' + it.length + '</span></div>' : '') +
      ((em || lgChip(f)) ? '<div class="row" style="gap:6px;margin-top:6px">' + (em ? '<span class="chip soon">Émargement aujourd’hui</span>' : '') + lgChip(f) + '</div>' : '') +
      (nx ? '<div class="small" style="margin-top:6px"><b>Prochaine étape :</b> ' + esc(nx.libelle) + '</div>' : '') + '</div></div>'; }).join('');
}
function mjEquipe(lu) {
  const calls = allCalls().filter(x => x.a.date >= lu);
  return equipe().map(p => { const ap = calls.filter(x => nom(x.a.par) === p).length, fa = TRAVAIL_OK ? TA.filter(t => t.fait && t.fait_par === p && dateOnly(t.fait_le) >= lu).length : 0, ec = TRAVAIL_OK ? TA.filter(t => !t.fait && t.pour === p) : [];
    const f = TRAVAIL_OK ? fAVenir().find(x => isMeOf(x.responsable, p)) : null, t = ec.slice().sort((a, b) => (dateOnly(a.echeance) || '9999').localeCompare(dateOnly(b.echeance) || '9999'))[0];
    const feu = f ? 'formation ' + (f.date_debut ? 'du ' + fr(f.date_debut).slice(0, 5) : '') + (f.client ? ' (' + f.client + ')' : '') : t ? t.titre : '';
    return '<div class="tm"><div class="tm-h"><span class="tm-a" aria-hidden="true">' + esc(p.slice(0, 1)) + '</span><b>' + esc(p) + (p === me.prenom ? ' <span class="muted small">(moi)</span>' : '') + '</b></div>' +
      '<div class="tm-n"><div><b>' + ap + '</b><span>' + (ap > 1 ? 'appels' : 'appel') + '</span></div><div><b>' + (TRAVAIL_OK ? fa : '–') + '</b><span>' + (fa > 1 ? 'tâches faites' : 'tâche faite') + '</span></div><div><b>' + (TRAVAIL_OK ? ec.length : '–') + '</b><span>en cours</span></div></div>' +
      (feu ? '<div class="small"><b>Sur le feu :</b> ' + esc(feu) + '</div>' : '') + '</div>'; }).join('');
}
const isMeOf = (v, p) => !!p && norm(v).includes(norm(p));
function mjFeed() {
  const ev = [], lim = addDays(-14);
  if (TRAVAIL_OK) {
    TA.forEach(t => { if (t.fait && t.fait_le && dateOnly(t.fait_le) >= lim) ev.push({ d: t.fait_le, c: '<span class="chip ok">Fait</span>', t: '<b>' + esc(t.fait_par || '') + '</b> a terminé « ' + esc(t.titre) + ' »' });
      if (t.cree_le && dateOnly(t.cree_le) >= lim && t.de && t.pour && t.de !== t.pour) ev.push({ d: t.cree_le, c: '<span class="chip">Demande</span>', t: '<b>' + esc(t.de) + '</b> → ' + esc(t.pour) + ' : ' + esc(t.titre) }); });
    NO.forEach(n => { if (n.cree_le && dateOnly(n.cree_le) >= lim) ev.push({ d: n.cree_le, c: n.decision ? '<span class="chip dec">Décision</span>' : '<span class="chip">Note</span>', t: '<b>' + esc(n.auteur) + '</b> : ' + esc(n.texte.slice(0, 110)) + (n.texte.length > 110 ? '…' : '') }); });
    FO.forEach(f => { if (f.cree_le && dateOnly(f.cree_le) >= lim && f.statut !== 'Annulée') ev.push({ d: f.cree_le, c: '<span class="chip sig">Formation</span>', t: 'Nouvelle formation : <b>' + esc(f.intitule) + '</b>' + (f.client ? ' · ' + esc(f.client) : '') }); });
  }
  const by = {}; allCalls().forEach(x => { if (!x.a.date || x.a.date < lim) return; const k = x.a.date + '|' + nom(x.a.par); (by[k] = by[k] || { n: 0, i: 0 }).n++; if (x.a.res === 'Joint – intéressé (RDV)') by[k].i++; });
  Object.entries(by).forEach(([k, v]) => { const [d, p] = k.split('|'); ev.push({ d: d + 'T23:59:59', jour: d, c: '<span class="chip">Appels</span>', t: '<b>' + esc(p) + '</b> a passé ' + pl(v.n, 'appel') + (v.i ? ', ' + pl(v.i, 'établissement intéressé', 'établissements intéressés') : '') }); });
  ev.sort((a, b) => String(b.d).localeCompare(String(a.d)));
  return ev.slice(0, 6).map(e => '<li>' + e.c + '<div class="small" style="flex:1;min-width:0">' + e.t + '</div><span class="when">' + esc(quand(e.jour || e.d)) + '</span></li>').join('') || '<li class="muted">Rien ces deux dernières semaines.</li>';
}
function mjFunnel() {
  if (!TRAVAIL_OK) return '';
  const an = +today.slice(0, 4), calls = allCalls().filter(x => x.a && String(x.a.date || '').slice(0, 4) === String(an)), joints = calls.filter(x => /^Joint/.test(x.a.res || '')).length, rdv = calls.filter(x => x.a.res === 'Joint – intéressé (RDV)').length;
  const dev = CLI.filter(r => /^Devis (envoyés|acceptés)/i.test(r.rubrique || '')).length, sig = FO.filter(f => f.statut !== 'Annulée' && fAn(f) === an).length;
  const S = [['Appels passés', calls.length], ['Établissements joints', joints], ['Intéressés (rendez-vous)', rdv], ['Devis en cours', dev], ['Formations signées', sig]], mx = Math.max(1, ...S.map(x => x[1]));
  $('mjFunS').textContent = 'Depuis le 1er janvier ' + an;
  return S.map(([l, v]) => '<div class="fr"><span class="small">' + l + '</span><span class="bc-g"><i style="width:' + Math.max(v ? 1.5 : 0, Math.round(v / mx * 1000) / 10) + '%"></i></span><b>' + v + '</b></div>').join('');
}
const MOIS_C = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const moisLib = ym => { const m = +String(ym || '').slice(5, 7); return m ? MOIS[m - 1] + ' ' + String(ym).slice(0, 4) : ''; };
let moisOpen = '';
function mjAnnee() {
  if (!TRAVAIL_OK) return false;
  const cur = +today.slice(0, 4), mo = +today.slice(5, 7), Y = [cur, cur + 1].includes(+ls.yv) ? +ls.yv : (mo >= 9 ? cur + 1 : cur);
  $('mjYearT').textContent = 'Cap sur ' + Y;
  $('mjYearSeg').innerHTML = [cur, cur + 1].map(a => '<button type="button" data-yv="' + a + '" aria-pressed="' + (a === Y) + '">' + a + '</button>').join('');
  const sign = FO.filter(f => f.statut !== 'Annulée' && fAn(f) === Y), sig = sign.reduce((s, f) => s + (+f.prix || 0), 0);
  const devAll = CLI.filter(r => /^Devis (envoyés|acceptés)/i.test(r.rubrique || '')), devY = devAll.filter(r => !r.periode || String(r.periode).slice(0, 4) === String(Y));
  const dv = devY.reduce((s, r) => s + (+r.montant || 0), 0), sansP = devY.filter(r => !r.periode).length, sansM = devAll.filter(r => !(+r.montant)).length;
  const objCA = Math.round(2 * objectif() / 0.72 / 1000) * 1000, reste = Math.max(0, objCA - sig - dv), pc = v => Math.min(100, Math.round(v / objCA * 1000) / 10);
  const acc = devY.filter(r => /^Devis acceptés/i.test(r.rubrique || '')).length;
  $('mjYearObj').textContent = 'Objectif : ' + eur0(objectif()) + ' chacun à partager, soit environ ' + eur0(objCA) + ' de chiffre d’affaires (charges de 28 % comprises, hors dépenses).';
  $('mjYear3').innerHTML = '<div class="y-s"><span class="k-t">Signé</span><span class="k-n">' + eur0(sig) + '</span><span class="small">' + pl(sign.length, 'formation') + ' · ' + Math.round(sig / objCA * 100) + ' % de l’objectif</span></div>' +
    '<div class="y-d"><span class="k-t">En devis</span><span class="k-n">' + eur0(dv) + '</span><span class="small">' + pl(devY.length - acc, 'devis en attente', 'devis en attente') + (acc ? ' · ' + acc + ' accepté' + (acc > 1 ? 's' : '') + ' sans dates' : '') + (sansP ? ' · dont ' + sansP + ' sans période' : '') + '</span></div>' +
    '<div class="y-r"><span class="k-t">Reste à trouver</span><span class="k-n">' + eur0(reste) + '</span><span class="small">même si tous les devis sont signés</span></div>';
  $('mjYearBar').innerHTML = '<i class="s" style="width:' + pc(sig) + '%"></i><i class="d" style="width:' + pc(dv) + '%"></i>';
  const cells = [];
  for (let m = 1; m <= 12; m++) {
    const ym = Y + '-' + String(m).padStart(2, '0'), fs = sign.filter(f => String(f.date_debut).slice(0, 7) === ym), ds = devY.filter(r => r.periode === ym);
    const past = Y < cur || (Y === cur && m < mo), cl = fs.length ? 's' : ds.length ? 'd' : 'v', mt = fs.reduce((s, f) => s + (+f.prix || 0), 0) + ds.reduce((s, r) => s + (+r.montant || 0), 0);
    const det = [fs.length ? pl(fs.length, 'formation') : '', ds.length ? pl(ds.length, 'devis', 'devis') : ''].filter(Boolean).join(' · ') || (past ? 'passé' : 'libre');
    cells.push({ ym, fs, ds, past, html: '<button type="button" class="ym ' + cl + (past ? ' past' : '') + '" data-ym="' + ym + '" aria-pressed="' + (moisOpen === ym) + '"><b>' + MOIS_C[m - 1] + '</b><span class="num">' + (mt ? eur0(mt) : '—') + '</span><span class="yd">' + det + '</span></button>' });
  }
  $('mjMois').innerHTML = cells.map(c => c.html).join('');
  const op = cells.find(c => c.ym === moisOpen);
  $('mjMoisD').innerHTML = op ? '<ul class="list">' + op.fs.map(f => '<li class="go" data-fopen="' + esc(f.id) + '"><div><b>' + esc(f.intitule) + '</b><div class="muted small">' + esc([f.client, fDates(f), f.responsable || 'sans formateur'].filter(Boolean).join(' · ')) + '</div></div><b class="num small">' + (+f.prix ? eur0(+f.prix) : '') + '</b></li>').join('') +
    op.ds.map(r => '<li class="go" data-href="#clients"><div><b>' + esc(r.structure) + '</b><div class="muted small">Devis ' + (/^Devis acceptés/i.test(r.rubrique || '') ? 'accepté' : 'en attente') + '</div></div><b class="num small">' + (+r.montant ? eur0(+r.montant) : '') + '</b></li>').join('') + (op.fs.length || op.ds.length ? '' : '<li class="muted small">Rien de prévu en ' + esc(moisLib(op.ym)) + '.</li>') + '</ul>' : '';
  const w = [], sansR = sign.filter(f => fActive(f) && !String(f.responsable || '').trim()), aRel = devAll.filter(r => /^Devis envoyés/i.test(r.rubrique || '') && dateOnly(r.quand) && dateOnly(r.quand) <= today);
  const cRel = CLI.filter(r => r.rubrique !== ARCH && /à relancer/i.test(r.rubrique || '') && String(r.rubrique).includes(String(Y)));
  if (sansR.length) w.push('<li class="go" data-href="#formations"><span class="chip late">Formateur</span><div><b>' + pl(sansR.length, 'formation') + ' sans formateur</b><div class="muted small">' + esc([...new Set(sansR.map(f => MOIS[+String(f.date_debut).slice(5, 7) - 1]))].join(', ')) + '</div></div><span class="chev" aria-hidden="true">›</span></li>');
  if (aRel.length) w.push('<li class="go" data-href="#clients"><span class="chip dec">Devis</span><div><b>' + pl(aRel.length, 'devis', 'devis') + ' à relancer</b><div class="muted small">date de relance passée</div></div><span class="chev" aria-hidden="true">›</span></li>');
  if (cRel.length) w.push('<li class="go" data-href="#clients"><span class="chip">Clients</span><div><b>' + pl(cRel.length, 'client') + ' à relancer pour ' + Y + '</b><div class="muted small">rubrique « ' + esc(cRel[0].rubrique) + ' »</div></div><span class="chev" aria-hidden="true">›</span></li>');
  if (sansM) w.push('<li class="go" data-href="#clients"><span class="chip">Montants</span><div><b>' + pl(sansM, 'devis', 'devis') + ' sans montant</b><div class="muted small">à compléter dans la fiche client (montant et période)</div></div><span class="chev" aria-hidden="true">›</span></li>');
  const vides = cells.filter(c => !c.past && !c.fs.length && !c.ds.length).map(c => +c.ym.slice(5, 7)), plages = [];
  vides.forEach(m => { const l = plages[plages.length - 1]; if (l && l[1] === m - 1) l[1] = m; else plages.push([m, m]); });
  if (plages.length) w.push('<li><span class="chip">Calendrier</span><div><b>Aucune formation ni devis</b><div class="muted small">' + esc(plages.map(([a, b]) => a === b ? MOIS[a - 1] : MOIS[a - 1] + ' à ' + MOIS[b - 1]).join(', ')) + '</div></div></li>');
  $('mjWatchN').textContent = w.length; $('mjWatchN').hidden = !w.length;
  $('mjWatch').innerHTML = w.join('') || '<li class="muted">Rien à signaler.</li>';
  const dl = devY.slice().sort((a, b) => (a.periode || '9999').localeCompare(b.periode || '9999') || (+b.montant || 0) - (+a.montant || 0));
  $('mjDevis').innerHTML = dl.slice(0, 4).map(r => { const ok = /^Devis acceptés/i.test(r.rubrique || ''), q = dateOnly(r.quand), late = !ok && q && q <= today;
    return '<li class="go" data-href="#clients"><div><b>' + esc(r.structure) + '</b><div class="muted small">' + esc([ok ? 'accepté, dates à fixer' : q ? 'relance prévue le ' + fr(q).slice(0, 5) : 'en attente', r.periode ? 'souhaité en ' + moisLib(r.periode) : ''].filter(Boolean).join(' · ')) + '</div></div><b class="num small">' + (+r.montant ? eur0(+r.montant) : '—') + '</b>' + (ok ? '<span class="chip ok">Accepté</span>' : late ? '<span class="chip dec">Relancer</span>' : '') + '</li>'; }).join('') +
    (dl.length > 4 ? '<li class="go" data-href="#clients"><div class="muted small">Et ' + (dl.length - 4) + ' autre' + (dl.length > 5 ? 's' : '') + '</div><b class="num small">' + eur0(dl.slice(4).reduce((s, r) => s + (+r.montant || 0), 0)) + '</b></li>' : '') || '<li class="muted">Aucun devis en cours.</li>';
  return true;
}
document.addEventListener('click', e => { if (!e.target.closest) return; const y = e.target.closest('[data-yv]'); if (y) { ls.yv = +y.dataset.yv; save(); moisOpen = ''; mjAnnee(); return; } const m = e.target.closest('[data-ym]'); if (m) { moisOpen = moisOpen === m.dataset.ym ? '' : m.dataset.ym; mjAnnee(); } });
function renderMonJour() {
  { const dj = TODAY.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }); $('mjDate').textContent = dj.charAt(0).toUpperCase() + dj.slice(1); }
  $('mjHello').textContent = 'Bonjour' + (me.prenom ? ' ' + me.prenom : '');
  updateBadge();
  const lu = lundi(), calls = allCalls(), goal = +(ls.goal || 150), mine = calls.filter(x => x.a.date === today && isMine(x.a)).length;
  const reste = ALL.filter(toCall).length + (CAMP_OK ? KL.filter(c => kCible(c) && !kDone(c) && kTel(c)).length : 0);
  const semA = calls.filter(x => x.a.date >= lu).length, semT = TRAVAIL_OK ? TA.filter(t => t.fait && dateOnly(t.fait_le) >= lu).length : 0, nbF = TRAVAIL_OK ? FO.filter(f => fActive(f) && dateOnly(f.date_debut) >= today).length : 0;
  $('mjWeek').innerHTML = 'Cette semaine, vous avez passé <b>' + pl(semA, 'appel') + '</b>' + (TRAVAIL_OK ? (nbF ? ', ' : ' et ') + 'terminé <b>' + pl(semT, 'tâche') + '</b>' + (nbF ? ' et <b>' + pl(nbF, 'formation') + '</b> ' + (nbF > 1 ? 'sont' : 'est') + ' à venir' : '') : '') + '.';
  const sk = streak(); $('mjStreak').hidden = sk < 2; $('mjStreak').textContent = sk + ' jours d’appels d’affilée';
  $('mjCallT').textContent = 'Mes appels aujourd’hui : ' + mine + ' / ' + goal + ' · ' + reste + ' à appeler';
  $('mjGauge').style.width = Math.min(100, mine / goal * 100) + '%';
  const k = mjKpis(); $('mjKpis').hidden = !k; $('mjKpis').innerHTML = k;
  const mt = TRAVAIL_OK ? incoming() : [], ca = CLI.filter(r => r.rubrique !== ARCH && isMe(r.qui));
  const items = [];
  if (TRAVAIL_OK) unseen().filter(t => t.pour === me.prenom).forEach(t => items.push('<li class="go new" data-href="#taches"><span class="chip ok">Nouveau</span><div><b>Demande ' + esc(deP(t.de)) + '</b><div class="small">' + esc(t.titre) + (t.detail ? ' · ' + esc(t.detail.slice(0, 80)) : '') + '</div></div>' + dueChip(dateOnly(t.echeance)) + '<span class="chev" aria-hidden="true">›</span></li>'));
  if (TRAVAIL_OK) mt.filter(t => !unseen().includes(t) && dateOnly(t.echeance) && dateOnly(t.echeance) <= today).forEach(t => items.push('<li><button class="chk" data-tdone="' + esc(t.id) + '" aria-label="Marquer comme fait"></button><div><b>' + esc(t.titre) + '</b><div class="muted small">De ' + esc(t.de || '') + '</div></div>' + dueChip(dateOnly(t.echeance)) + '</li>'));
  if (TRAVAIL_OK) remItems().forEach(h => items.push(h));
  calls.filter(x => x.a.rappel && x.a.rappel <= today).forEach(x => items.push('<li class="go" ' + (x.src === 'K' ? 'data-kopen' : 'data-open') + '="' + esc(x.id) + '"><div><b>Rappeler ' + esc(x.nom) + '</b><div class="muted small">' + esc(depLabel(x.c)) + (x.a.pers ? ' · ' + esc(x.a.pers) : '') + '</div></div>' + dueChip(x.a.rappel) + '<span class="chev" aria-hidden="true">›</span></li>'));
  ca.filter(r => dateOnly(r.quand) && dateOnly(r.quand) <= today).forEach(r => items.push('<li class="go" data-href="#clients"><div><b>' + esc(r.structure) + '</b><div class="small">' + esc(r.prochaine_action || r.ou_on_en_est) + '</div></div>' + dueChip(dateOnly(r.quand)) + '<span class="chev" aria-hidden="true">›</span></li>'));
  $('mjListN').textContent = items.length; $('mjListN').hidden = !items.length;
  $('mjList').innerHTML = items.slice(0, 8).join('') + (items.length > 8 ? '<li class="muted small">Et ' + (items.length - 8) + ' autres.</li>' : '') || '<li class="muted">Rien d’urgent aujourd’hui : c’est le bon moment pour appeler.</li>';
  $('mjNotif').hidden = !(pushState === 'off' || pushState === 'ios');
  $('mjFormP').hidden = !TRAVAIL_OK; $('mjForm').innerHTML = TRAVAIL_OK ? mjFormations() : '';
  $('mjTeam').innerHTML = mjEquipe(lu);
  $('mjYearP').hidden = !mjAnnee();
  const fu = mjFunnel(); $('mjFunP').hidden = !fu; $('mjFun').innerHTML = fu;
  $('mjFeed').innerHTML = mjFeed();
}


// ---------- notifications sur le téléphone (même appli fermée)
const FN_NOTIF = CFG.supabaseUrl + '/functions/v1/notifier';
const pushOk = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const b64u = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
let pushState = '';
async function pushRefresh() {
  const z = $('notifZone'); if (!z) return;
  if (!pushOk()) { pushState = isIOS && !standalone ? 'ios' : 'non'; }
  else if (Notification.permission === 'denied') pushState = 'refus';
  else { try { const reg = await navigator.serviceWorker.getRegistration(); const s = reg && await reg.pushManager.getSubscription(); pushState = s ? 'on' : 'off'; } catch (e) { pushState = 'off'; } }
  z.innerHTML = pushState === 'on' ? '<span class="chip ok">Notifications activées sur cet appareil</span> <button id="notifTest" class="small">M’envoyer un test</button>'
    : pushState === 'off' ? '<button class="primary" id="notifOn">Recevoir les notifications sur ce téléphone</button><div class="muted small" style="margin-top:6px">Pour être prévenu d’une nouvelle demande, même appli fermée.</div>'
    : pushState === 'ios' ? '<div class="note small">Sur iPhone : ajoutez d’abord l’appli à l’écran d’accueil (bouton Partager, puis « Sur l’écran d’accueil »), ouvrez-la depuis cette icône, puis revenez ici.</div>'
    : pushState === 'refus' ? '<div class="note small">Les notifications sont bloquées pour cette appli : autorisez-les dans les réglages du téléphone, puis revenez ici.</div>'
    : '<div class="muted small">Ce navigateur ne permet pas les notifications.</div>';
  const on = $('notifOn'); if (on) on.onclick = pushSubscribe;
  const t = $('notifTest'); if (t) t.onclick = pushTest;
}
async function pushSubscribe() {
  try {
    if (await Notification.requestPermission() !== 'granted') { pushRefresh(); return; }
    const { cle } = await (await fetch(FN_NOTIF + '?cle')).json();
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(cle) });
    const j = sub.toJSON();
    const { error } = await sb.from('push_abonnements').upsert({ endpoint: j.endpoint, prenom: me.prenom, abonnement: j });
    if (error) throw error;
    toast('Notifications activées'); pushRefresh();
  } catch (e) { toast('Activation impossible pour le moment : réessayez.'); pushRefresh(); }
}
async function pushTest() { // passe par une vraie demande « pour moi » : envoie la notification puis la supprime
  const id = uid(), row = { id, titre: 'Test de notification', type: 'Autre', client: '', detail: 'Tout fonctionne', de: 'Test', pour: me.prenom, echeance: null, fait: false, fait_le: null, fait_par: '', vu: true, retour_vu: true, cree_le: nowIso(), maj: nowIso() };
  const { error } = await sb.from('taches').insert(row);
  if (error) { toast('Test impossible pour le moment.'); return; }
  toast('Test envoyé : la notification arrive dans quelques secondes');
  setTimeout(() => sb.from('taches').delete().eq('id', id), 8000);
}
function initTravail() {
  document.addEventListener('click', e => {
    let b;
    if ((b = e.target.closest('[data-tdone]'))) toggleTask(b.dataset.tdone);
    else if ((b = e.target.closest('[data-topen]'))) { tOpen = b.dataset.topen; renderTaches(); tCardRender(); }
    else if ((b = e.target.closest('[data-copen]'))) { cOpen = +b.dataset.copen; location.hash = 'clients'; renderClients(); cCardRender(); }
    else if ((b = e.target.closest('[data-treq]'))) { prefill = { client: b.dataset.treq, type: 'Devis' }; location.hash = 'taches'; }
    else if ((b = e.target.closest('[data-fopen]'))) { fOpen = b.dataset.fopen; fTab = fTabDefaut(fOpen); location.hash = 'formations'; renderFormations(); fCardRender(); }
  });
  $('tAdd').addEventListener('submit', e => { e.preventDefault(); addTask(); });
  $('tType').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; tType = b.dataset.t; fillTForm(); });
  $('tSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { ls.tf = b.dataset.f; save(); renderTaches(); } });
  $('cSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { ls.cf = b.dataset.f; save(); renderClients(); } });
  $('cAdd').addEventListener('click', () => { cOpen = 'new'; renderClients(); cCardRender(); });
  $('cExport').addEventListener('click', exportClients);
  $('fAdd').addEventListener('click', fCreate);
  $('nAdd').addEventListener('submit', async e => { e.preventDefault(); const texte = $('nTexte').value.trim(); if (!texte) return; const row = { id: uid(), texte, decision: $('nDec').checked, auteur: me.prenom, cree_le: nowIso() }; NO.push(row); $('nTexte').value = ''; $('nDec').checked = false; renderNotes(); await persist({ table: 'notes', op: 'upsert', row: { ...row } }, () => { NO = NO.filter(x => x.id !== row.id); renderNotes(); }); });
  $('nSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { ls.nf = b.dataset.f; save(); renderNotes(); } });
  $('nList').addEventListener('click', async e => { const b = e.target.closest('[data-ndel]'); if (!b) return; const id = b.dataset.ndel; if (nArm !== id) { nArm = id; renderNotes(); return; } nArm = null; NO = NO.filter(x => x.id !== id); renderNotes(); await persist({ table: 'notes', op: 'delete', key: 'id', val: id }); });
}

// ---------- branchements
let viewsReady = false;
function initViews() { if (viewsReady) return; viewsReady = true;
  const REGS = [...new Set(ALL.map(c => c.reg))].sort((a, b) => a.localeCompare(b, 'fr'));
  $('selReg').innerHTML = REGS.map(r => '<option>' + esc(r) + '</option>').join('');
  if (ls.reg && REGS.includes(ls.reg)) $('selReg').value = ls.reg;
  geoReady.then(fillDeps);
  ['selReg', 'selDep', 'selList'].forEach(id => $(id).addEventListener('change', () => { if (id === 'selReg') { ls.reg = $('selReg').value; ls.dep = ''; save(); fillDeps(); } else { if (id === 'selDep') { ls.dep = $('selDep').value; save(); } poolInfo(); } }));
  $('go').addEventListener('click', () => { findMode = $('selList').value === 'N'; if (findMode && !NUM_OK) { findMode = false; toast('L’enregistrement des numéros n’est pas encore activé.'); return; } single = null; Q = pool().map(c => c.id); qi = 0; renderCard(); });
  $('goalSel').addEventListener('change', e => { ls.goal = +e.target.value; save(); renderBilan(); });
  document.addEventListener('click', e => { const b = e.target.closest('[data-open]'); if (b) openSingle(b.dataset.open); });
  if (CAMP_OK) {
    const KR = [...new Set(KL.map(c => c.reg))].sort((a, b) => a.localeCompare(b, 'fr'));
    $('kReg').innerHTML = '<option value="">Toutes</option>' + KR.map(r => '<option>' + esc(r) + '</option>').join('');
    ['kList', 'kReg'].forEach(id => $(id).addEventListener('change', renderCampagne));
    $('kSearch').addEventListener('input', renderCampagne);
    $('kGo').addEventListener('click', () => { const q = kPool().filter(c => !kDone(c)).map(c => c.id); if (q.length) kOpenCard(q[0], q); else toast('Personne à appeler dans cette sélection.'); });
    $('kUndo').addEventListener('click', kDoUndo);
    document.addEventListener('click', e => { const b = e.target.closest('[data-kopen]'); if (b) kOpenCard(b.dataset.kopen, kPool().map(c => c.id)); });
  }
  $('gSearch').addEventListener('input', renderSearch);
  $('exGo').addEventListener('click', exportCsv);
  addEventListener('keydown', e => { // 1 à 9 : résultat ; Entrée (ou Ctrl+Entrée dans une zone de saisie) : enregistrer
    if (e.altKey || e.metaKey) return;
    const t = e.target, typing = t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName), onBtn = t && /^(BUTTON|A)$/.test(t.tagName);
    const vis = x => x && x.offsetParent !== null;
    const res = vis($('resBtns')) ? $('resBtns') : vis($('kRes')) ? $('kRes') : null; if (!res) return;
    const ok = res === $('resBtns') ? $('ok') : $('kOk');
    if (e.key === 'Enter' && (typing ? e.ctrlKey : (!onBtn || res.contains(t))) && ok && !ok.disabled) { e.preventDefault(); ok.click(); return; }
    if (!typing && !e.ctrlKey && /^[1-9]$/.test(e.key)) { const b = res.querySelectorAll('button')[+e.key - 1]; if (b) b.click(); }
  });
  geoReady.then(() => { nxFillSettings(); nxInfo(); });
  $('nxGo').addEventListener('click', () => geoReady.then(nxStart));
  $('nxStop').addEventListener('click', nxStop);
  $('nxSet').addEventListener('click', () => { $('nxPanel').hidden = false; $('nxBar').hidden = true; $('nxCfg').open = true; });
  ['nxDep', 'nxOrdre', 'nxList'].forEach(id => $(id).addEventListener('change', () => { ls[id] = $(id).value; save(); nxInfo(); if (nxMode) { Q = nxPool().map(c => c.id); qi = 0; renderCard(); } }));
  $('nxReset').addEventListener('click', () => { ls.passes = {}; save(); nxInfo(); toast('Les établissements passés reprennent leur place'); });
  document.addEventListener('click', e => { const g = e.target.closest('[data-href]'); if (g) location.hash = g.dataset.href.slice(1); });
  geoReady.then(() => refreshCurrent());
  initTravail(); pushRefresh().then(() => { if (curView() === 'accueil') renderMonJour(); }); }
})();
