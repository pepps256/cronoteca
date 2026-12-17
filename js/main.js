// js/main.js — Avvio dell'app: carica le curiosità e disegna le prime schede. Va caricato per ultimo.
// I file di js/ sono script normali che condividono le stesse variabili globali: index.html li carica
// in ordine (core, feed, share, settings, passport, games, explore, account, main).

// ---------- init ----------
(async function init(){
  wikiQueue = buildWikiQueue();

  if (location.protocol === 'file:'){
    // da file:// molti browser bloccano le richieste verso altri domini per motivi di sicurezza:
    // niente tentativi falliti silenziosi, meglio dirlo chiaramente da subito.
    wikiEnabled = false;
    setTimeout(() => showToast('Wikipedia extra richiede di aprire la pagina da un indirizzo web (non da file locale)'), 900);
  }

  loadSaved();
  loadRead();
  updateCounter();

  try {
    const seeds = await loadSeedFacts();
    ALL_SEEDS = seeds;
    refreshSavedFromSeeds(seeds);
    const fresh = seeds.filter(f => !readIds.has(f.id));
    const seen = seeds.filter(f => readIds.has(f.id));
    seen.forEach(f => { f.seen = true; });
    FACTS = interleaveByEra(fresh);
    setTodayFacts();
    if (!wikiEnabled || fresh.length < BATCH_SIZE){
      // senza Wikipedia, o con quasi tutto già letto, le già lette seguono subito le nuove
      // (altrimenti si resterebbe con lo schermo vuoto ad aspettare Wikipedia)
      FACTS = FACTS.concat(interleaveByEra(seen));
    } else {
      SEEN_FACTS = interleaveByEra(seen);
    }
  } catch (e) {
    console.error('Impossibile caricare facts.json', e);
    // senza l'archivio locale si prova comunque con Wikipedia
    if (wikiEnabled){
      wikiFetchInFlight = true;
      await topUpFromWikipedia(BATCH_SIZE * 4, null);
      wikiFetchInFlight = false;
    }
    if (!FACTS.length){
      showLoadError();
      return;
    }
  }
  renderNextBatch();
  await showSharedFact();
  openFromAddress();
  showTodaySlide(); // le curiosità dell'archivio con la data di oggi non aspettano Wikipedia
  // quelle di Wikipedia (circa 400 KB) si chiedono dopo il primo disegno: chieste insieme a
  // facts.json rubavano rete alla prima scheda, che sui telefoni lenti arrivava due secondi dopo
  requestAnimationFrame(() => setTimeout(() => loadToday().then(showTodaySlide)));
  requestAnimationFrame(() => { firstSlideShown = true; });
  // l'account (Firebase, circa 120 KB) quando il telefono è libero dopo il primo disegno:
  // scaricarlo e avviarlo subito rubava rete e processore alla prima scheda
  const idle = window.requestIdleCallback || (cb => setTimeout(cb, 300));
  requestAnimationFrame(() => idle(initCloud, { timeout: 2500 }));
  initUpdateCheck();

  if ('serviceWorker' in navigator){
    navigator.serviceWorker.register('sw.js').catch(() => {
      // non blocca l'app: continua a funzionare, solo senza le funzionalità offline avanzate
    });
  }
  // promemoria e widget (nel service worker) parlano la stessa lingua dell'app
  if (window.caches) caches.open('cronoteca-stato').then(c => c.put('./lingua', new Response(LANG))).catch(() => {});
})();
