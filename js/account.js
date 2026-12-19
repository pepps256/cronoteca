// js/account.js — Account: accesso, sincronizzazione e classifica con gli amici (Firebase).
// I file di js/ sono script normali che condividono le stesse variabili globali: index.html li carica
// in ordine (core, feed, share, settings, passport, games, explore, account, main).

// ---------- account: accesso, sincronizzazione e classifica con gli amici ----------
// (lo stato dell'account è dichiarato in js/core.js)
// Funziona solo se firebase-config.js contiene un progetto Firebase; senza, tutto resta come
// prima e l'app si usa da ospite. Da ospite i dati restano sul telefono; con l'accesso si
// copiano nell'account (lo stesso contenuto del backup) e si ritrovano sugli altri dispositivi.

function accountState(){
  try { return JSON.parse(localStorage.getItem(ACCOUNT_KEY) || 'null') || {}; } catch (e) { return {}; }
}
function setAccountState(patch){
  const s = Object.assign(accountState(), patch);
  try { localStorage.setItem(ACCOUNT_KEY, JSON.stringify(s)); } catch (e) {}
  return s;
}

function backupData(){
  return { app: BACKUP_APP, version: 1, exportedAt: new Date().toISOString(),
    saved: savedList(), read: Array.from(readIds), passport: passportForBackup(), quiz: quizStats };
}
// dopo un'importazione o una sincronizzazione: contatore, cuori, raccolta e pannelli aperti
function refreshAfterData(){
  updateCounter();
  document.querySelectorAll('.save[data-id]').forEach(btn => setSaveButtonState(btn, saved.has(btn.dataset.id)));
  if (favsOpen) renderFavs();
  if (passportOpen) renderPassport();
  if (quiz && quiz.phase === 'intro' && !quiz.challenge) renderQuizIntro();
}

// ogni salvataggio sul telefono segna i dati da mandare all'account, dopo un attimo
function cloudDirty(){
  if (!CLOUD_CONFIG || cloudApplying) return;
  if (!cloudUser){ return; }
  setAccountState({ dirty: true });
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(pushCloud, 2500);
}
function todayScores(){
  const days = {};
  [['year', quizStats.daily], ['order', quizStats.orderDaily], ['where', quizStats.whereDaily], ['tf', quizStats.tfDaily]].forEach(([k, d]) => {
    if (d && d.date){ (days[d.date] = days[d.date] || {})[k] = d.score; }
  });
  return days;
}
async function pushCloud(){
  clearTimeout(cloudTimer);
  if (!cloud || !cloudUser) return;
  if (cloudBusy){ cloudTimer = setTimeout(pushCloud, 1500); return; }
  cloudBusy = true;
  try {
    await cloud.saveData(backupData());
    // i punteggi delle sfide si uniscono a quelli già nell'account (altri giorni, altri telefoni)
    const prev = cloudProfile && cloudProfile.days || {};
    const days = Object.assign({}, prev);
    Object.entries(todayScores()).forEach(([d, v]) => { days[d] = Object.assign({}, days[d] || {}, v); });
    if (cloudProfile) cloudProfile.days = days;
    await cloud.saveScores(cloudProfile ? cloudProfile.name : cloudUser.name, days);
    setAccountState({ dirty: false, syncedAt: Date.now() });
    cloudError = '';
  } catch (e) {
    console.warn('Sincronizzazione non riuscita', e);
    cloudError = 'Non sincronizzato: riprovo appena c\'è la rete';
  }
  cloudBusy = false;
  if (settingsOpen) renderAccount();
}

// all'accesso: i dati dell'account e quelli del telefono si uniscono. Le schede tolte dalla
// raccolta su un altro telefono restano tolte, se qui non c'era niente di nuovo da mandare.
async function pullCloud(){
  const st = accountState();
  const remote = await cloud.loadData();
  cloudApplying = true;
  try {
    if (remote.data){
      const sameUser = st.uid === cloudUser.uid;
      if (sameUser && !st.dirty && Array.isArray(remote.data.saved)) saved.clear();
      try { importBackupData(remote.data); } catch (e) { console.warn('Dati dell\'account non validi', e); }
    }
  } finally { cloudApplying = false; }
  setAccountState({ uid: cloudUser.uid, choice: 'account' });
  refreshAfterData();
  await pushCloud();
}

async function onCloudUser(u){
  cloudUser = u;
  if (!u){
    cloudProfile = null;
    if (settingsOpen) renderAccount();
    refreshBoard();
    // il link di un amico senza accesso: si chiede di entrare
    if (pendingFriend && !authDialog.open) openAuth('friend');
    return;
  }
  try {
    cloudProfile = await cloud.setupProfile(u.name);
    await pullCloud();
  } catch (e) {
    console.warn('Account non raggiungibile', e);
    cloudError = 'Non sincronizzato: riprovo appena c\'è la rete';
  }
  if (authDialog.open && authDialog.dataset.mode !== 'friend') authDialog.close();
  if (settingsOpen) renderAccount();
  refreshBoard();
  if (pendingFriend){ const c = pendingFriend; pendingFriend = null; addFriendCode(c); }
}

function initCloud(){
  if (!CLOUD_CONFIG) return;
  accountSec.hidden = false;
  // cloud.js sta accanto a index.html, non in js/: un import('./cloud.js') qui cercherebbe js/cloud.js
  cloudReady = import(new URL('cloud.js', document.baseURI).href).then(m => {
    cloud = m.createCloud(CLOUD_CONFIG);
    cloud.onUser(u => { onCloudUser(u); });
    return cloud;
  }).catch(e => { console.warn('Account non disponibile', e); cloudError = 'Accesso non disponibile senza rete'; return null; });
  // la prima volta: accedi o continua come ospite
  const st = accountState();
  const params = new URLSearchParams(location.search);
  if (!st.choice && !pendingFriend && !sharedId && !params.toString()) openAuth('welcome');
  // chiudendo l'app si manda subito quello che manca
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && accountState().dirty && cloudUser) pushCloud(); });
}

// ---------- finestra di accesso ----------
const AUTH_ERRORS = {
  'auth/invalid-email': 'L\'indirizzo email non è valido.',
  'auth/missing-password': 'Scrivi la password.',
  'auth/weak-password': 'La password deve avere almeno 6 caratteri.',
  'auth/email-already-in-use': 'C\'è già un account con questa email: accedi.',
  'auth/invalid-credential': 'Email o password sbagliate.',
  'auth/wrong-password': 'Email o password sbagliate.',
  'auth/user-not-found': 'Non c\'è un account con questa email.',
  'auth/too-many-requests': 'Troppi tentativi: riprova tra qualche minuto.',
  'auth/network-request-failed': 'Manca la rete: riprova quando sei connesso.',
  'auth/popup-closed-by-user': '',
  'auth/cancelled-popup-request': '',
  'auth/requires-recent-login': 'Per sicurezza esci, rientra e riprova subito.'
};
localizeTable(AUTH_ERRORS);
function authErrorText(e){
  const code = e && e.code;
  if (code in AUTH_ERRORS) return AUTH_ERRORS[code];
  return 'Qualcosa non ha funzionato: riprova.';
}
const googleIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.2-4.8 3.2-8z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.8 14.2a6.6 6.6 0 0 1 0-4.4V7H2.1a11 11 0 0 0 0 10l3.7-2.8z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7l3.7 2.8C6.7 7.3 9.1 5.4 12 5.4z"/></svg>';

function openAuth(mode, opts = {}){
  authDialog.dataset.mode = mode;
  const head = (title, sub) => `<h2 class="auth-title" id="authTitle">${title}</h2>${sub ? `<p class="auth-sub">${sub}</p>` : ''}`;
  const msg = '<p class="auth-msg" id="authMsg" role="alert"></p>';
  let html = '';
  if (mode === 'welcome' || mode === 'friend'){
    html = `<div class="auth-logo" aria-hidden="true">⧗</div>` +
      head(mode === 'friend' ? 'Diventa amico di chi ti ha invitato' : 'Benvenuto in Cronoteca',
        mode === 'friend'
          ? 'Con un account confrontate ogni giorno i punteggi delle sfide.'
          : 'Con un account la raccolta, il passaporto e i punteggi ti seguono su ogni dispositivo, e sfidi gli amici nella classifica di oggi.') +
      `<div class="auth-actions">
        ${GOOGLE_LOGIN ? `<button type="button" class="auth-btn auth-google" data-auth="google">${googleIcon}<span>Continua con Google</span></button>
        <button type="button" class="auth-btn" data-auth="login">Accedi con email</button>`
          : `<button type="button" class="auth-btn auth-main" data-auth="login">Accedi con email</button>
        <button type="button" class="auth-btn" data-auth="signup">Crea un account</button>`}
        <button type="button" class="auth-guest" data-auth="guest">${mode === 'friend' ? 'Non ora' : 'Continua come ospite'}</button>
      </div>${msg}
      <p class="auth-fine">${mode === 'friend' ? '' : 'Da ospite tutto resta su questo telefono; puoi accedere quando vuoi dalle Impostazioni. '}<a href="privacy.html" target="_blank" rel="noopener">Privacy</a></p>`;
  } else if (mode === 'login' || mode === 'signup'){
    const up = mode === 'signup';
    html = head(up ? 'Crea un account' : 'Accedi con email') +
      `<form class="auth-form" id="authForm" novalidate>
        ${up ? '<label class="auth-field"><span>Nome (lo vedono i tuoi amici)</span><input name="name" autocomplete="nickname" maxlength="40" required></label>' : ''}
        <label class="auth-field"><span>Email</span><input name="email" type="email" autocomplete="email" required value="${escapeHtml(opts.email || '')}"></label>
        <label class="auth-field"><span>Password${up ? ' (almeno 6 caratteri)' : ''}</span><input name="password" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" minlength="6" required></label>
        ${msg}
        <button type="submit" class="auth-btn auth-main">${up ? 'Crea l\'account' : 'Accedi'}</button>
      </form>
      <div class="auth-links">
        ${up ? '<button type="button" class="q-link" data-auth="login">Hai già un account? Accedi</button>'
             : '<button type="button" class="q-link" data-auth="signup">Non hai un account? Registrati</button><button type="button" class="q-link" data-auth="reset">Password dimenticata?</button>'}
        <button type="button" class="q-link" data-auth="back">Indietro</button>
      </div>`;
  } else if (mode === 'reset'){
    html = head('Nuova password', 'Ti mandiamo un\'email con il link per sceglierne una nuova.') +
      `<form class="auth-form" id="authForm" novalidate>
        <label class="auth-field"><span>Email</span><input name="email" type="email" autocomplete="email" required value="${escapeHtml(opts.email || '')}"></label>
        ${msg}
        <button type="submit" class="auth-btn auth-main">Manda l'email</button>
      </form>
      <div class="auth-links"><button type="button" class="q-link" data-auth="login">Torna all'accesso</button></div>`;
  } else if (mode === 'logout'){
    html = head('Uscire dall\'account?', 'I dati restano nel tuo account. Su questo telefono puoi tenerli, per continuare da ospite, oppure toglierli.') +
      `<div class="auth-actions">
        <button type="button" class="auth-btn auth-main" data-auth="logout-keep">Esci e tieni i dati qui</button>
        <button type="button" class="auth-btn" data-auth="logout-clear">Esci e togli i dati da questo telefono</button>
        <button type="button" class="auth-guest" data-auth="close">Annulla</button>
      </div>${msg}`;
  } else if (mode === 'delete'){
    html = head('Eliminare l\'account?', 'Si cancellano per sempre i dati nell\'account, le amicizie e i punteggi nella classifica. Su questo telefono i dati restano, da ospite.') +
      `<div class="auth-actions">
        <button type="button" class="auth-btn auth-danger" data-auth="delete-yes">Elimina l'account</button>
        <button type="button" class="auth-guest" data-auth="close">Annulla</button>
      </div>${msg}`;
  }
  authBody.innerHTML = html;
  if (!authDialog.open) authDialog.showModal();
  const first = authBody.querySelector('input, .auth-main, .auth-btn');
  if (first) first.focus();
}
function authMessage(text, ok){
  const m = document.getElementById('authMsg');
  if (m){ m.textContent = text; m.classList.toggle('ok', !!ok); }
}
async function withCloud(){
  const c = cloud || (cloudReady && await cloudReady);
  if (!c) throw Object.assign(new Error('no cloud'), { code: 'auth/network-request-failed' });
  return c;
}
async function runAuth(btn, job){
  const buttons = authBody.querySelectorAll('button');
  buttons.forEach(b => { b.disabled = true; });
  authMessage('');
  try { await job(); }
  catch (e) { console.warn('Accesso non riuscito', e); authMessage(authErrorText(e)); }
  buttons.forEach(b => { b.disabled = false; });
}
authBody.addEventListener('click', (e) => {
  const b = e.target.closest('[data-auth]');
  if (!b) return;
  const what = b.dataset.auth;
  const email = (authBody.querySelector('input[name="email"]') || {}).value || '';
  if (what === 'guest'){
    if (authDialog.dataset.mode === 'welcome') setAccountState({ choice: 'guest' });
    pendingFriend = null;
    authDialog.close();
  } else if (what === 'close') authDialog.close();
  else if (what === 'back') openAuth(cloudUser ? 'welcome' : (accountState().choice ? 'welcome' : 'welcome'));
  else if (what === 'login' || what === 'signup' || what === 'reset') openAuth(what, { email });
  else if (what === 'google' && GOOGLE_LOGIN) runAuth(b, async () => { const c = await withCloud(); await c.signInGoogle(); });
  else if (what === 'logout-keep' || what === 'logout-clear') runAuth(b, async () => {
    if (accountState().dirty) await pushCloud();
    await cloud.signOut();
    setAccountState({ choice: 'guest', uid: null, dirty: false });
    if (what === 'logout-clear') clearLocalData();
    authDialog.close();
    showToast(what === 'logout-clear' ? 'Sei uscito: i dati sono nel tuo account' : 'Sei uscito dall\'account');
  });
  else if (what === 'delete-yes') runAuth(b, async () => {
    await cloud.deleteAccount();
    setAccountState({ choice: 'guest', uid: null, dirty: false });
    authDialog.close();
    showToast('Account eliminato');
  });
});
authBody.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  const v = k => (form.elements[k] ? form.elements[k].value.trim() : '');
  const mode = authDialog.dataset.mode;
  const btn = form.querySelector('[type="submit"]');
  if (mode === 'signup' && !v('name')){ authMessage('Scrivi un nome.'); return; }
  if (!v('email')){ authMessage('Scrivi l\'email.'); return; }
  if (mode === 'reset') runAuth(btn, async () => {
    const c = await withCloud();
    await c.resetPassword(v('email'));
    authMessage('Fatto: controlla la posta (anche lo spam).', true);
  });
  else runAuth(btn, async () => {
    const c = await withCloud();
    if (mode === 'signup') await c.signUpEmail(v('name'), v('email'), form.elements.password.value);
    else await c.signInEmail(v('email'), form.elements.password.value);
  });
});

// uscendo si possono togliere i dati dal telefono: restano nell'account
function clearLocalData(){
  cloudApplying = true;
  saved.clear(); readIds.clear();
  passport = emptyPassport(); passportVisited.clear();
  quizStats = emptyQuizStats();
  persistSaved(); persistRead(); persistPassport(); persistQuizStats();
  cloudApplying = false;
  refreshAfterData();
}

// ---------- account nelle Impostazioni ----------
function renderAccount(){
  if (!CLOUD_CONFIG) return;
  if (!cloudUser){
    accountBody.innerHTML = `<p class="set-p">Stai usando Cronoteca da ospite: i dati restano su questo telefono. Con un account ti seguono su ogni dispositivo e puoi sfidare gli amici.</p>
      <div class="set-row"><button type="button" class="tool-btn" data-acc="login">Accedi o registrati</button></div>`;
    return;
  }
  const st = accountState();
  const when = st.syncedAt ? new Date(st.syncedAt).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' }) : '';
  const status = cloudError || (st.dirty ? 'Sincronizzazione in corso…' : when ? `Sincronizzato alle ${when}` : 'Sincronizzato');
  const name = cloudProfile ? cloudProfile.name : cloudUser.name;
  accountBody.innerHTML = `<div class="acc-who">
      <span class="acc-avatar" aria-hidden="true">${escapeHtml(name.slice(0, 1).toUpperCase())}</span>
      <div><p class="acc-name">${escapeHtml(name)}</p><p class="acc-mail">${escapeHtml(cloudUser.email)}</p></div>
    </div>
    <p class="set-p acc-sync" aria-live="polite">${escapeHtml(status)}</p>
    ${cloudProfile && cloudProfile.code ? `<p class="set-p">Il tuo codice amico: <b class="acc-code">${cloudProfile.code}</b></p>` : ''}
    <div class="set-row">
      <button type="button" class="tool-btn" data-acc="rename">Cambia nome</button>
      <button type="button" class="tool-btn" data-acc="logout">Esci</button>
    </div>
    <button type="button" class="q-link acc-delete" data-acc="delete">Elimina l'account</button>`;
}
accountBody.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-acc]');
  if (!b) return;
  const what = b.dataset.acc;
  if (what === 'login') openAuth('welcome');
  else if (what === 'logout') openAuth('logout');
  else if (what === 'delete') openAuth('delete');
  else if (what === 'rename'){
    const now = cloudProfile ? cloudProfile.name : cloudUser.name;
    const name = (prompt(tr('Il nome che vedono i tuoi amici'), now) || '').trim().slice(0, 40);
    if (!name || name === now) return;
    try {
      await cloud.rename(name);
      if (cloudProfile) cloudProfile.name = name;
      renderAccount();
      pushCloud();
    } catch (err) { showToast('Nome non cambiato: riprova con la rete'); }
  }
});

// ---------- classifica di oggi, nella schermata dei giochi ----------
function boardHtmlShell(){
  return CLOUD_CONFIG ? '<section class="g-board" id="gBoard" aria-labelledby="gBoardH"></section>' : '';
}
async function refreshBoard(){
  const box = document.getElementById('gBoard');
  if (!box) return;
  const head = '<h3 class="g-board-h" id="gBoardH">Classifica di oggi con gli amici</h3>';
  if (!cloudUser){
    box.innerHTML = `${head}<p class="g-board-p">Accedi per confrontare ogni giorno i punteggi delle sfide con i tuoi amici.</p>
      <button type="button" class="tool-btn" data-board="login">Accedi o registrati</button>`;
    return;
  }
  const today = dateKey(new Date());
  box.innerHTML = `${head}<p class="g-board-p">Carico…</p>`;
  let rows;
  try { rows = await cloud.leaderboard(today); }
  catch (e) { box.innerHTML = `${head}<p class="g-board-p">La classifica non si carica: serve la rete.</p>`; return; }
  if (!document.getElementById('gBoard')) return;
  // i miei punteggi di oggi si vedono subito, anche prima che arrivino all'account
  const mine = todayScores()[today] || {};
  rows.forEach(r => { if (r.me) r.scores = Object.assign({}, r.scores, mine); });
  rows.forEach(r => { r.total = ['year', 'order', 'where', 'tf'].reduce((t, k) => t + (Number(r.scores[k]) || 0), 0); });
  rows.sort((a, b) => b.total - a.total || (a.me ? -1 : 1));
  const cell = v => Number.isFinite(Number(v)) && v !== undefined ? Number(v).toLocaleString(LOCALE) : '–';
  const friends = rows.length - 1;
  box.innerHTML = `${head}
    <table class="g-table">
      <thead><tr><th scope="col"><span class="sr-only">Posizione</span></th><th scope="col">Nome</th><th scope="col" title="Indovina l'anno">Anno</th><th scope="col" title="Metti in ordine">Ordine</th><th scope="col" title="Dove è successo?">Dove</th><th scope="col" title="Vero o falso?">V/F</th><th scope="col">Totale</th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr${r.me ? ' class="me"' : ''}><td>${r.total ? i + 1 : ''}</td><th scope="row">${escapeHtml(r.name)}${r.me ? ' <small>(tu)</small>' : ''}</th><td>${cell(r.scores.year)}</td><td>${cell(r.scores.order)}</td><td>${cell(r.scores.where)}</td><td>${cell(r.scores.tf)}</td><td><b>${r.total.toLocaleString(LOCALE)}</b></td></tr>`).join('')}</tbody>
    </table>
    ${friends ? '' : '<p class="g-board-p">Ancora nessun amico: invita qualcuno con il link o il tuo codice.</p>'}
    <div class="g-row">
      <button type="button" class="tool-btn" data-board="invite">Invita un amico</button>
      <button type="button" class="q-link" data-board="code">Aggiungi con un codice</button>
    </div>
    ${cloudProfile && cloudProfile.code ? `<p class="g-board-p g-code">Il tuo codice: <b>${cloudProfile.code}</b></p>` : ''}`;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-board]');
  if (!b) return;
  const what = b.dataset.board;
  if (what === 'login') openAuth('welcome');
  else if (what === 'code'){
    const code = (prompt(tr('Il codice del tuo amico (6 lettere e numeri)')) || '').trim();
    if (code) addFriendCode(code);
  } else if (what === 'invite' && cloudProfile && cloudProfile.code){
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set('amico', cloudProfile.code);
    const text = EN ? `Let's challenge each other every day on Cronoteca: this link makes us friends (code ${cloudProfile.code})`
      : `Sfidiamoci ogni giorno su Cronoteca: con questo link diventiamo amici (codice ${cloudProfile.code})`;
    try {
      if (navigator.share) await navigator.share({ title: 'Cronoteca', text, url: url.href });
      else { await navigator.clipboard.writeText(text + '\n' + url.href); showToast('Invito copiato: mandalo al tuo amico'); }
    } catch (err) { if (err && err.name !== 'AbortError') showToast(`Il tuo codice è ${cloudProfile.code}`, 4000); }
  }
});
async function addFriendCode(code){
  if (!CLOUD_CONFIG) return;
  if (!cloudUser){ pendingFriend = code; openAuth('friend'); return; }
  try {
    const r = await cloud.addFriend(code);
    const msg = { added: `Ora tu e ${r.name} siete amici`, already: `Tu e ${r.name} siete già amici`, self: 'Questo è il tuo codice', unknown: 'Codice amico non trovato', full: 'Hai già il numero massimo di amici' }[r.status];
    showToast(msg, 3000);
    refreshBoard();
  } catch (e) { console.warn('Amico non aggiunto', e); showToast('Amico non aggiunto: serve la rete'); }
}
