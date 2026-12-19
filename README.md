# Cronoteca — guida a hosting e pubblicazione

## Cosa c'è in questa cartella
- `index.html` — la pagina dell'app: solo la struttura (HTML)
- `style.css` — l'aspetto: colori, caratteri, impaginazione, animazioni
- `js/` — il funzionamento, diviso per argomento. Sono script normali (non moduli `import`) che condividono le stesse variabili globali e vanno caricati in quest'ordine, come fa `index.html`:
  - `core.js` — lingua, epoche e temi, archivio delle curiosità, curiosità già lette, Wikipedia «accadde oggi», anni come numeri
  - `feed.js` — le schede: la carta antica dietro ogni curiosità, filtri, scheda condivisa, «Oggi nella storia», barra laterale
  - `share.js` — condivisione come immagine e glossario
  - `settings.js` — scheda della curiosità, tema, testo, promemoria, preferiti, impostazioni, barra in basso
  - `passport.js` — passaporto, giorni nella storia, statistiche dei giochi, il tuo mese nella storia
  - `games.js` — i giochi e la sfida a un amico
  - `explore.js` — linea del tempo, percorsi, mappa, backup, ricerca, cronologia, avviso di nuova versione
  - `account.js` — accesso, sincronizzazione e classifica (Firebase)
  - `main.js` — l'avvio; va caricato per ultimo, perché usa tutto il resto

  Un file nuovo va aggiunto sia in `index.html` sia in `APP_SHELL` di `sw.js` (una prova controlla che coincidano).
- `facts.json` — le curiosità locali, una per riga (vedi sotto come aggiungerne)
- `manifest.json` — rende l'app installabile come PWA. Oltre a nome e icone ha una descrizione, le categorie e quattro schermate (`icons/screenshots/`), che Android e Chrome mostrano nella finestra di installazione come una scheda dello store; si rigenerano con `node scripts/make_screenshots.js`. L'`id` deve restare uguale a `start_url`: cambiarlo farebbe sembrare l'app un'altra a chi l'ha già installata (una prova lo controlla)
- `widgets/` — il widget «La curiosità di oggi» per il pannello dei widget di Windows 11 (vedi sotto)
- `lighthouserc.json` — le soglie della misura con Lighthouse (vedi «Controlli e prove automatiche»)
- `sw.js` — service worker per funzionamento offline di base
- `fonts/` — i caratteri dell'app (Fraunces, Lora, IBM Plex Mono), inclusi nella cartella così funzionano anche offline; sono sotto licenza SIL Open Font License, il testo è nei file `OFL-*.txt`
- `icons/` — icone dell'app: `icon.svg` è il disegno originale, i PNG si rigenerano da lì con `node scripts/make_icons.js` (dopo `npm ci`)
- `icons/og-image.png` — l'anteprima (1200×630) che compare quando si condivide un link all'app; si rigenera con `node scripts/make_og_image.js`. In `index.html` il meta `og:image` deve contenere l'indirizzo completo dell'immagine: ora punta a GitHub Pages (`https://pepps256.github.io/cronoteca/`); se l'app è pubblicata altrove va cambiato lì
- `map/world.svg` — il planisfero della mappa (terre di Natural Earth, pubblico dominio, tramite il pacchetto `world-atlas`); si rigenera con `npm i --no-save world-atlas@2 topojson-client@3` e poi `node scripts/make_world_map.js`
- `c/` — una pagina per ogni curiosità (`c/f-123/index.html`, con l'immagine `og.jpg`) e l'archivio `c/index.html`: HTML semplice, leggibile senza l'app, per Google e per i link condivisi. Si generano da `facts.json` (vedi «Pagine delle curiosità»); lo stile è `c/page.css`
- `sitemap.xml` e `robots.txt` — per i motori di ricerca (vedi «Farsi trovare su Google»); la sitemap la scrive `scripts/make_pages.py`
- `firebase-config.js`, `cloud.js`, `firestore.rules`, `vendor/firebase/` — l'accesso con account e la classifica con gli amici (vedi «Accesso e amici»); `vendor/firebase/` contiene i file di Firebase 13.5.1 (licenza Apache 2.0), copiati così come sono con le importazioni rese relative
- `privacy.html` — quali dati usa l'app, da ospite e con un account
- `scripts/check_facts.py` — controlla la struttura di `facts.json`
- `scripts/check_wiki_links.py` — verifica che le voci di Wikipedia indicate esistano
- `tests/` — le prove automatiche dell'app e degli script
- `.github/workflows/` — le GitHub Action che lanciano controlli e prove

## Aggiungere o modificare curiosità
Le curiosità stanno in `facts.json`, un oggetto per riga:

```json
{"id":"f-612","era":"medioevo","year":"XII sec.","title":"Titolo breve","text":"Il testo della curiosità.","themes":["arte","vita"],"wiki":"Titolo della voce di Wikipedia"}
```

- `era` è una tra: `antichita`, `medioevo`, `rinascimento`, `moderna`, `contemporanea`
- `id` deve essere unico e non va mai cambiato né riusato: i preferiti degli utenti si riferiscono a quello. Per una curiosità nuova usa il primo numero libero (scrivendo `NEXT_FACT_ID` nella console del browser lo trovi già pronto)
- `themes` è l'elenco dei temi, uno o più tra: `scienza`, `tecnologia`, `arte`, `cibo`, `guerre`, `politica`, `religione`, `esplorazioni`, `economia`, `vita`, `miti`. Per aggiungere un tema nuovo va inserito sia in `THEME_LABELS` e `THEME_SHORT` in `js/core.js` sia in `THEMES` in `scripts/check_facts.py`
- `wiki` (facoltativo) è il titolo della voce di Wikipedia in italiano da cui approfondire: sulla scheda compare in fondo come «FONTE Wikipedia · titolo della voce», e lo stesso titolo va nel testo e nell'immagine da condividere. Conviene copiarlo dalla barra degli indirizzi della voce (con gli spazi al posto dei trattini bassi); se il titolo non corrisponde esattamente a una voce, il link apre i risultati della ricerca
- `day` (facoltativo) è il giorno dell'anniversario nel formato `"MM-GG"` (per esempio `"07-14"`), solo per curiosità con un anno preciso: sulla scheda compare il giorno sopra l'anno, e in quel giorno la curiosità apre il feed nella scheda «Oggi nella storia», prima di quelle di Wikipedia e anche senza rete. Se in un giorno non ce n'è nessuna, compaiono quelle dei tre giorni prima o dopo («In questi giorni»). Il controllo verifica che la data esista e che coincida con quella scritta nel testo, se c'è. Nelle prove automatiche i giorni vengono tolti, tranne in quelle sugli anniversari, così non dipendono dalla data in cui girano
- `place` (facoltativo) è il luogo dove è successo, con nome e coordinate in gradi decimali: `"place":{"name":"Roma","lat":41.89,"lon":12.49}` (nord ed est positivi, sud e ovest negativi). Sulla scheda compare accanto alla data e porta alla mappa; i punti della mappa raggruppano le curiosità per nome, quindi lo stesso luogo va scritto sempre allo stesso modo e con le stesse coordinate. Le curiosità che non hanno un luogo preciso (un'usanza, un'idea, un fenomeno diffuso) restano senza
- attenzione alla sintassi JSON: virgolette doppie, una virgola tra una riga e l'altra ma non dopo l'ultima. Se il file non è valido l'app mostra «Archivio non disponibile»
- a ogni push o pull request che modifica `facts.json`, la GitHub Action «Controllo curiosità» verifica il file: se trova errori (JSON non valido, id doppi, epoche o temi sconosciuti, campi mancanti o con il nome sbagliato) il controllo diventa rosso e indica la riga. Segnala anche, senza bloccare, anni che non sembrano dell'epoca indicata, titoli ripetuti e id tolti. Lo stesso controllo si può lanciare in locale con `python3 scripts/check_facts.py`
- aprendo `index.html` direttamente come file locale il browser blocca la lettura di `facts.json`: per provarla in locale usa un piccolo server (per esempio `python3 -m http.server`) oppure GitHub Pages

## Versione inglese
L'app si può usare anche in inglese (Impostazioni > Lingua · Language). La prima volta parte in inglese se il browser non ha l'italiano tra le sue lingue; un link con `?lang=en` (o `?lang=it`) sceglie la lingua e la ricorda. I motori di ricerca vedono sempre l'italiano, e le pagine `c/` restano in italiano.

- **Interfaccia**: il codice in `js/` scrive le scritte in italiano e `i18n/en.js` le traduce mentre entrano nella pagina. In cima al file c'è il dizionario, frase italiana → inglese; `{0}`, `{1}` stanno per le parti che cambiano (numeri, nomi, anni). Una scritta nuova in `js/` o `index.html` va aggiunta lì, altrimenti in inglese resta in italiano. Le frasi che non finiscono nella pagina (condivisioni, promemoria) passano da `tr()` o hanno un ramo `EN` nel codice.
- **Curiosità**: `facts.en.json` si genera con `python3 scripts/make_facts_en.py` da `facts.json` e dalle traduzioni in `i18n/facts-en.json` (titolo e testo per id). Gli anni si convertono da soli ("XVI sec." → "16th century", "44 a.C." → "44 BC"), i luoghi con `i18n/places-en.json`, i titoli di Wikipedia con `i18n/wiki-en.json`. Quando si aggiunge o si corregge una curiosità va aggiornata anche la traduzione e rigenerato il file: la GitHub Action «Controllo curiosità» diventa rossa se manca qualcosa.
- **Glossario**: `glossary.en.json`, con le parole come compaiono nei testi inglesi.

## Illustrazioni e scheda della curiosità
- Ogni curiosità ha la sua **scena**: una carta nautica d'epoca del luogo dove è successa, disegnata dall'app in SVG. Le coste vere vengono da `map/world.svg` (lo stesso planisfero della mappa di *Esplora*), centrate sulle coordinate del campo `place` di `facts.json`, con le linee d'acqua attorno alle coste, il reticolo di meridiani e paralleli, la rosa dei venti con le sue rotte, una navicella e un cartiglio col nome del luogo; il segnalino ha il colore dell'epoca. Le curiosità senza luogo hanno un planisfero col nome dell'epoca. La carta ha i colori della pergamena nel tema chiaro e quelli dell'inchiostro su fondo blu nel tema scuro. Finché `world.svg` non è arrivato la carta resta senza coste e si ridisegna appena c'è. Le miniature (preferiti, curiosità collegate nella scheda) non hanno scritte. Rosa e navicella si spostano secondo un numero ricavato dall'`id`, quindi la stessa curiosità ha sempre la stessa carta.
- **Apri la scheda** (o un tocco sulla scena, sul titolo, sul testo o su «Leggi tutto») apre la scheda della curiosità: una pagina sola che scorre, con la scena in alto e sotto anno, titolo, testo intero, fonte, salva e condividi, e la cartina del luogo (toccandola si va alla mappa). Aprire la scheda segna la curiosità come visitata: è da qui che vengono timbri e traguardi del passaporto.
- In fondo alla scheda ci sono altre curiosità: *Intanto, nello stesso periodo* (le più vicine nel tempo) e *Sul filo* del primo tema (prima e dopo sullo stesso tema, più una a sorpresa lontana nel tempo), senza ripetizioni. Toccandone una si passa alla sua scheda, che conta anch'essa come visitata; quelle già aperte da lì non tornano. Il tasto indietro, Esc o «Chiudi» riportano dove si era.
- Le curiosità collegate vengono solo dai dati di `facts.json` (testo, anno, epoca, temi): per una curiosità nuova non serve scrivere altro. Per la linea del tempo l'anno scritto («XVI sec.», «44 a.C.», «1914-1918») diventa un numero, il punto medio dell'intervallo. Le date scritte a parole («Guerra Fredda») stanno in `NAMED_YEARS`; se non si riconosce niente si usa il centro dell'epoca.
- La **barra in basso** porta alle cinque parti dell'app: *Scopri* (il feed; toccandolo di nuovo si torna in cima), *Esplora*, *Giochi*, *Passaporto* e *Raccolta*, con il numero di curiosità salvate. Passare da una parte all'altra non allunga la cronologia del tasto «indietro», che torna sempre al feed. In alto restano solo la ricerca e l'ingranaggio delle *Impostazioni*.
- Il **passaporto del viaggiatore** (nella barra in basso) raccoglie un timbro per ogni epoca e tema delle curiosità visitate (cioè di cui si è aperta la scheda), che sale di livello a 10 e 25 curiosità, i contatori (curiosità visitate, timbri, percorsi completati, giorni di fila) e una ventina di traguardi, come «Tremila anni in un balzo» (passando da una scheda a una curiosità collegata lontana nel tempo). Finché non si è visitato niente, al posto dei contatori c'è una spiegazione e il pulsante per aprire la prima curiosità. Propone anche un'epoca o un tema mai visti. I dati restano sul telefono (`cronoteca-passport-v1`) e finiscono nel backup; importandolo si uniscono a quelli già presenti. I traguardi stanno in `ACHIEVEMENTS` in `js/passport.js`.
- Il **backup** (nelle *Impostazioni*, l'ingranaggio in alto: «Esporta backup» e «Importa backup») è un file `.json`. Quando l'app è aperta dentro un'altra pagina, come l'anteprima su claude.ai, il browser non permette di scaricare file: allora «Esporta» mostra il backup come testo da copiare e «Importa» permette di incollarlo (o di scegliere comunque un file). Allo stesso modo l'immagine da condividere, se non si può né condividere né scaricare, lo dice con un messaggio.
- Il **widget di Windows 11** «La curiosità di oggi» mostra nel pannello dei widget (Win + W) la stessa curiosità del promemoria, con «Apri in Cronoteca» e «Un'altra». È descritto nel campo `widgets` di `manifest.json`, il disegno è un modello Adaptive Card (`widgets/oggi-template.json`) e i dati li riempie il service worker, che lo aggiorna ogni sei ore con la sincronizzazione periodica. Attenzione: oggi Windows mostra i widget delle PWA solo per le app installate da Edge come pacchetto del Microsoft Store (con PWABuilder), non per quelle installate dal browser; su Android, iPhone e negli altri browser i widget delle PWA non esistono e il codice non fa niente.
- Il **promemoria quotidiano** (nelle *Impostazioni*) manda ogni giorno una notifica con una curiosità di «Accadde oggi» (o, nei giorni senza, una curiosità qualsiasi), che tocca apre la sua scheda. L'app non ha un server, quindi niente notifiche push: si usa la *sincronizzazione periodica* del browser, che esiste solo con l'app **installata**, in Chrome (o simili) su **Android**. È il telefono a decidere quando svegliare l'app, di solito al massimo una volta al giorno e a un'ora non precisa; se l'app si usa poco può saltare dei giorni. Il service worker non avvisa due volte nello stesso giorno (il giorno dell'ultimo avviso resta nella cache `cronoteca-stato`). Su iPhone, su computer e nel browser non installato l'interruttore è spento e lo spiega; per tutti c'è «Promemoria nel calendario», che scarica un evento `.ics` ripetuto ogni giorno alle 9 con il link all'app.
- I **giochi** (l'icona a bersaglio) si aprono su una schermata con tre schede uguali, una per gioco, ognuna con un disegnino, lo stato della sfida di oggi (con i quadratini, se è già fatta), il record e i pulsanti per la sfida o una partita libera.
- **Indovina l'anno** è un gioco: cinque curiosità, una per epoca, di cui si leggono scena, titolo e testo, con anni, secoli e numeri romani coperti da ••••; si trascina il segnalino sulla linea del tempo fino all'anno giusto (i pulsanti − e + lo spostano di 1, 5 o 10 anni). Più ci si avvicina più punti, fino a 1000 per curiosità; per una data come «XVI sec.» o «1914-1918» vale qualsiasi anno nell'intervallo, e un errore pesa meno per i fatti più antichi. La *sfida di oggi* è uguale su tutti i telefoni (le curiosità si scelgono a partire dalla data); dopo si gioca liberi. Entrano nel gioco solo le curiosità con una data entro un secolo, dal 3000 a.C., e senza numeri nel titolo. Punteggi, record e giorni di fila restano sul telefono (`cronoteca-quiz-v1`), finiscono nel backup e danno tre traguardi del passaporto. Il link `…/?gioco` apre direttamente il gioco (`?gioco=oggi` parte subito con la sfida di oggi, se non è già fatta), `…/?passaporto` il passaporto e `…/?cerca` la ricerca. Sono anche le **scorciatoie** che compaiono tenendo premuta l'icona dell'app installata (campo `shortcuts` di `manifest.json`). Le curiosità sbagliate (sotto i 400 punti, 🟧 e 🟥) finiscono nel **ripasso**: dall'inizio o dalla fine di una partita, «Ripassa gli errori» le ripropone fino a cinque alla volta, e chi le indovina le toglie dalla lista. Il ripasso non conta per record, partite e giorni di fila; la lista resta in `cronoteca-quiz-v1` e va nel backup. All'inizio del gioco si può scegliere l'argomento delle partite libere: tutto, una sola epoca o un tema (gli argomenti con meno di cinque curiosità adatte non si possono scegliere); la sfida di oggi resta uguale per tutti. Dall'inizio del gioco si apre anche **Metti in ordine**: cinque manche da quattro curiosità, lontane almeno 25 anni l'una dall'altra e con le date coperte, da toccare dalla più antica alla più recente (ritoccandone una la si toglie, ↺ ricomincia). Ogni coppia nell'ordine giusto vale un sesto di 1000 punti; poi si vede l'ordine giusto con gli anni. Anche qui c'è una *sfida di oggi*, uguale su tutti i telefoni e giocabile una volta al giorno; dopo si gioca liberi. Partite, record e risultato della sfida di oggi restano in `cronoteca-quiz-v1` e vanno nel backup. Il terzo gioco è **Dove è successo?**: cinque curiosità con un luogo sulla mappa (luoghi tutti diversi, una per epoca quando si può), con il nome del luogo coperto nel titolo e nel testo, anche nelle forme come «veneziani» (le parole generiche come «mare» o «monte» restano). Si tocca il punto sulla mappa: il primo tocco sul mondo avvicina la zona, − e + cambiano l'ingrandimento; con la tastiera le frecce spostano il punto (Maiuscole per passi più lunghi), + e − ingrandiscono, Invio conferma. I punti dipendono dalla distanza vera sulla Terra: 1000 entro 25 km, poi calano (circa 800 a 300 km, 450 a 1000 km, quasi zero oltre i 5000). La rivelazione mostra i due punti e la distanza. Anche qui c'è la *sfida di oggi* uguale per tutti; partite, record e sfida restano in `cronoteca-quiz-v1` e vanno nel backup. **Sfida un amico**: alla fine di ogni partita (dei tre giochi, non del ripasso) il pulsante di condivisione manda, oltre ai quadratini, un link con le stesse curiosità e il punteggio da battere, per esempio `…/?sfida=a12.55.301.4.9&p=3400` (la lettera è il gioco: `a` Indovina l'anno, `o` Metti in ordine, a gruppi di quattro, `d` Dove è successo?; i numeri sono gli id `f-…`). Chi lo apre trova «Accetta la sfida», gioca le stesse manche e alla fine vede il confronto («Tu … · l'amico …»); può a sua volta rimandare la sfida con il suo punteggio. La partita conta come partita libera, non come sfida di oggi. Un link con curiosità che non esistono più (o adatte a un altro gioco) apre il gioco normale con un avviso; non serve nessun server.
- Il quarto gioco è **Vero o falso?**: dieci affermazioni su dieci curiosità, da giudicare con «Vero» o «Falso» (500 punti per risposta giusta, 5000 in tutto). L'affermazione riguarda il secolo («È successo nel XVII secolo»), il luogo («È successo qui: Venezia») oppure il confronto con un'altra curiosità con un anno preciso («È successo prima di …»); nel testo sono coperti le date o il luogo, secondo la domanda. Quelle false sono uno o due secoli più in là, un luogo lontano almeno 800 km o il contrario di prima/dopo (con almeno 40 anni di distanza). L'affermazione di ogni curiosità dipende solo dal suo `id`, così la *sfida di oggi* è uguale per tutti e il link «sfida un amico» (lettera `v`) porta le stesse domande. Partite, record e sfida restano in `cronoteca-quiz-v1`, vanno nel backup e nella classifica con gli amici (colonna V/F).
- **Le tue statistiche**, in fondo alla schermata dei giochi: per ogni gioco partite, media e record; per ogni epoca i punti medi per curiosità (da Indovina l'anno, Dove è successo? e Vero o falso?), con la più forte e quella da ripassare tra le epoche con almeno tre curiosità giocate; le sfide di «Indovina l'anno» di fila e i giorni di fila con Cronoteca. Media ed epoche si contano da quando ci sono le statistiche (campi `avg` ed `eraPts` di `cronoteca-quiz-v1`).
- **Giorni nella storia, traguardi a tempo e il mese**: il passaporto tiene, per gli ultimi 400 giorni in cui si è usata l'app, schede aperte, curiosità nuove, epoche visitate, partite e sfide di oggi completate (campo `days` di `cronoteca-passport-v1`, nel backup). Da qui vengono cinque traguardi nuovi (*Sette giorni di fila*, *Un mese nella storia*, *Il giro del tempo* con tutte le epoche in una settimana, *Poker di sfide* con le quattro sfide nello stesso giorno, *Infallibile* con dieci su dieci a Vero o falso?) e, nel passaporto, **Il tuo mese nella storia**: giorni, curiosità nuove, partite, sfide e l'epoca del mese, da condividere. Nei primi sette giorni di un mese ancora vuoto si vede il mese prima.
- **Esplora** (nella barra in basso) ha tre schede. La *linea del tempo* mette in fila tutte le curiosità, dalla più antica a oggi, raggruppate per millennio, secolo o, dal Novecento, decennio; la barra in alto ha un puntino per curiosità (acceso se visitata) e si trascina per saltare a un anno, mentre scorrendo la lista il cursore la segue. «Solo da visitare» nasconde quelle già viste; un tocco su una riga apre la scheda.
- La *mappa* mostra dove sono successe le curiosità che hanno un luogo: un punto per luogo, più grande se ce ne sono di più e colorato con l'epoca più presente lì (acceso se ne hai visitata almeno una). Si può guardare il mondo, l'Europa o l'Italia, e sotto il disegno si sceglie un'epoca per vedere solo i luoghi di quel periodo (la *mappa nel tempo*: il conteggio, i punti e le curiosità di ogni luogo seguono l'epoca scelta; aprendo dalla scheda un luogo che in quell'epoca non c'è, si torna a tutte le epoche); sotto la mappa ci sono i luoghi della zona, dal più ricco. Toccando un punto (o un luogo dell'elenco) compaiono le sue curiosità in ordine di tempo, e da lì si apre la scheda; se sotto il dito ci sono più punti vicini, si sceglie dall'elenco «Qui vicino». Il disegno è nella cartella dell'app, quindi la mappa funziona anche offline; i luoghi oltre i bordi del disegno (i poli) sono appoggiati al bordo. Anche la scheda mostra una piccola cartina con il luogo, e la ricerca trova le curiosità per luogo.
- I *percorsi a tema* sono itinerari già tracciati di 8 tappe in ordine di tempo (Storia a tavola, Leggende smentite, Ai confini del mondo, Misurare il tempo, Medici e cure, Fede e potere, La vita di tutti i giorni, Donne nella storia, Inventato in Italia, Epidemie e contagi, Soldi, banche e borse). Nella scheda di ogni tappa la prossima è in evidenza; andando altrove si esce dal percorso, e «Continua» riparte dalla prima tappa non ancora vista. Un percorso è completato quando tutte le sue tappe sono state visitate: finisce nel passaporto, con due traguardi. I percorsi stanno in `PATHS` in `js/passport.js` (titolo, descrizione e id delle tappe, dalla più antica): una prova controlla che le tappe esistano e siano in ordine.
- Il **glossario**: nel testo della scheda e in quelli della raccolta e della ricerca, le parole meno comuni (visir, conciatori, cuneiforme, crociate…) sono sottolineate a puntini; toccandole compare una spiegazione breve, che si chiude con un tocco altrove o con Esc senza chiudere la scheda. Le parole stanno in `glossary.json`, una per riga: `t` è il nome, `f` le forme da riconoscere nel testo (singolare, plurale…), `d` la spiegazione, sotto i 260 caratteri. Ogni parola si spiega solo la prima volta che compare in un testo; il file si carica dopo il primo disegno ed è anche offline. Per aggiungerne una basta una riga nuova; una prova controlla che le forme non si ripetano tra una parola e l'altra. Attenzione alle parole con più significati: la spiegazione deve andare bene per tutte le curiosità in cui compare.
- **Dimensione del testo e carattere**: nelle *Impostazioni*, alla voce *Aspetto*, il testo da leggere (feed, schede, raccolta, ricerca, giochi) può essere *Normale*, *Grande* (+15%) o *Molto grande* (+30%; i titoli crescono un po' meno), e «Carattere più leggibile» sostituisce Lora con il carattere senza grazie del telefono. Un'anteprima mostra subito l'effetto. Le scelte restano sul telefono (`cronoteca-text-size`, `cronoteca-font`) e, come il tema, si applicano prima di disegnare la pagina. In `style.css` le dimensioni passano dalle variabili `--ts` e `--ts-title`.
- **Ricerca con filtri e cronologia**: sotto il campo della ricerca si scelgono un'epoca, un tema e «Solo da leggere»; i filtri valgono anche senza parole, e allora le curiosità sono in ordine di tempo. La ricerca trova anche i luoghi. Con il campo vuoto e nessun filtro compaiono *Qualche idea* (una curiosità a caso, tra quelle non ancora lette se ce ne sono; i dieci luoghi con più curiosità, che toccati si cercano; gli undici temi, che toccati diventano il filtro) e sotto le curiosità *aperte di recente*, cioè quelle di cui si è aperta la scheda (anche da una curiosità collegata), la più recente per prima; «Cancella» svuota la lista. La cronologia resta sul telefono (`cronoteca-history-v1`, al massimo 30) e non va nel backup.
- **Tema chiaro e scuro**: l'app segue l'impostazione del telefono (anche quando cambia, per esempio al tramonto); nelle *Impostazioni*, alla voce *Aspetto*, si può scegliere sempre chiaro o sempre scuro. La scelta resta sul telefono (`cronoteca-theme`) e viene applicata prima di disegnare la pagina, così non si vede un lampo del tema sbagliato. I colori stanno in variabili CSS all'inizio di `style.css`: il tema chiaro cambia solo quelle, più gli anni grandi e le scritte nei colori delle epoche, scurite per leggerle sulla carta. Le scene restano le stesse.
- **Apertura veloce**: `facts.json` si chiede già dallo script in testa a `index.html`, in parallelo con stile e codice (`js/core.js` usa quella richiesta, se c'è); i file di `js/` e `firebase-config.js` sono `defer`, così la pagina si disegna senza aspettarli; la prima scheda compare senza dissolvenza; l'account (Firebase) parte dopo il primo disegno, quando il telefono è libero (`requestIdleCallback`), e le curiosità di oggi di Wikipedia (circa 400 KB) si chiedono solo dopo il primo disegno. Con Lighthouse, su telefono simulato, la velocità è passata da circa 82 a 95 e la scheda principale da 5 a 3 secondi.
- Per restare leggero anche dopo centinaia di schede, il feed disegna la scena solo vicino allo schermo e la toglie quando la scheda è lontana; tornandoci la scena si ridisegna uguale. Per la fluidità sui telefoni: sotto la scheda e il gioco le scene del feed si fermano; i pulsanti sopra le scene usano uno sfondo semitrasparente invece della sfocatura (che andrebbe ricalcolata a ogni fotogramma), e le animazioni muovono solo `transform` e `opacity`.

## Link alle schede e aggiornamenti
- Il tasto «condividi» chiede se mandare **testo e link** o un'**immagine**: la scena della curiosità con anno, titolo e testo, in formato verticale 1080×1350, adatta a chat e storie. Dove il telefono non accetta file da condividere (per esempio su molti computer), l'immagine viene scaricata.
- Condividendo una curiosità si manda un link del tipo `…/?scheda=f-85`: chi lo apre trova quella scheda in cima al feed, con l'etichetta «Curiosità condivisa con te». Funziona anche con le schede di Wikipedia, finché Wikipedia non cambia l'elenco di quel giorno.
- L'app aperta controlla se la pagina sul sito è cambiata quando si torna su di essa e ogni mezz'ora; se sì, compare l'invito «È disponibile una nuova versione» con il pulsante «Aggiorna». Non serve fare niente a ogni pubblicazione: basta il push.
- Il nome della cache in `sw.js` (`CACHE_NAME`) è un'impronta dei file dell'app: non si cambia a mano. Lo riscrive `python3 scripts/sw_version.py`, e comunque a ogni push su `main` la GitHub Action «Versione della cache» lo ricalcola e, se è cambiato, salva da sola il nuovo `sw.js`. Così il service worker nuovo si installa e porta agli utenti i file aggiornati. Un file nuovo da avere anche offline va aggiunto ad `APP_SHELL` in `sw.js`.

## Controlli e prove automatiche
Su GitHub girano da sole due GitHub Action:

- **Controllo curiosità**, a ogni modifica di `facts.json` e una volta al mese:
  - *Struttura di facts.json*: vedi la sezione qui sopra;
  - *Link a Wikipedia*: chiede a Wikipedia se ogni voce del campo `wiki` esiste. Una voce inesistente fa diventare rosso il controllo, e per correggerla viene proposto il risultato di ricerca più vicino; una pagina di disambiguazione dà solo un avviso. Se Wikipedia non risponde il controllo viene saltato, senza diventare rosso.
- **Prove automatiche**, a ogni push e pull request: aprono l'app in un browser vero (Chromium) e provano feed, filtri per epoca e tema, curiosità lette, preferiti, «Oggi nella storia», ricerca, backup, condivisione come testo e come immagine, scheda della curiosità (testo intero, curiosità collegate, chiusura, anni e scene di tutte le curiosità), link alle singole schede e avviso di nuova versione. Wikipedia è simulata, così le prove non dipendono dalla rete. Un controllo di accessibilità (axe-core, regole WCAG 2.1 AA, contrasto compreso) passa su feed, pannelli, giochi e scheda, sia in tema scuro sia in tema chiaro, e una prova verifica che con «riduci animazioni» la scheda si apra quasi subito e le scene stiano ferme. Ci sono anche le prove dei due script di controllo.
- **Lighthouse**, nella stessa Action: misura cinque volte (vale la misura di mezzo, perché sui server di GitHub i tempi oscillano), su un telefono simulato, la pagina dell'app e una pagina delle curiosità, e diventa rosso se velocità, accessibilità, buone pratiche o SEO scendono sotto le soglie di `lighthouserc.json` (velocità 85, le altre 90–95 su 100). I rapporti completi si scaricano dagli artefatti dell'Action. In locale: `npx @lhci/cli autorun`.

Per lanciarle sul computer (servono Node.js e Python 3):

```
npm install
npx playwright install chromium
npm test
npm run test:script
```

Se una prova fallisce su GitHub, nella pagina dell'Action ci sono i dettagli e, fra gli artefatti, schermate e contesto della prova.

## Accesso e amici
Cronoteca si usa da **ospite**, come sempre: tutto resta sul telefono. In più ci si può registrare con **email e password** (e, se lo si attiva, con **Google**): allora raccolta, curiosità lette, passaporto, punteggi e ripasso si copiano nell'account (lo stesso contenuto del backup) e si ritrovano su ogni dispositivo, e nella schermata dei giochi compare la **classifica di oggi con gli amici**.

- La prima volta che si apre l'app compare il benvenuto: «Accedi con email», «Crea un account» o «Continua come ospite» (con Google attivo, anche «Continua con Google»). Da ospite si può accedere quando si vuole, dalle *Impostazioni* (voce *Account*) o dalla classifica.
- Accedendo, i dati del telefono e quelli dell'account si uniscono, come importando un backup. Ogni modifica va all'account dopo un paio di secondi (e subito quando l'app va in secondo piano). Una scheda tolta dalla raccolta su un telefono sparisce anche dagli altri, alla loro prossima apertura.
- Ogni account ha un **codice amico** di 6 caratteri. «Invita un amico» manda un link `…/?amico=CODICE`: chi lo apre (dopo l'accesso) diventa amico da entrambe le parti. Si può anche scrivere il codice con «Aggiungi con un codice».
- La classifica mostra, per oggi, i punti della sfida di ciascun gioco e il totale, tuoi e degli amici. Nome e punteggi li vedono solo gli amici.
- «Esci» chiede se tenere i dati sul telefono (si continua da ospite) o toglierli; «Elimina l'account» cancella per sempre account, dati, amicizie e punteggi (Firebase chiede di aver fatto l'accesso da pochi minuti: se serve, esci, rientra e riprova).
- Finché `firebase-config.js` contiene `null` tutto questo non c'è: nessun benvenuto, nessuna voce *Account*, nessuna richiesta in rete in più.

### Attivarlo: il progetto Firebase (gratuito)
Firebase è il servizio di Google che gestisce gli accessi e il database. Per un'app come questa basta il piano gratuito (Spark), senza carta di credito.
1. Vai su [console.firebase.google.com](https://console.firebase.google.com), «Crea un progetto», per esempio `cronoteca`. Google Analytics non serve.
2. **Authentication** → «Inizia» → scheda *Metodo di accesso*: attiva **Email/password**.
3. Sempre in **Authentication** → *Impostazioni* → *Domini autorizzati*: aggiungi `pepps256.github.io`.
4. **Firestore Database** → «Crea database» → posizione in Europa (per esempio `eur3`) → modalità di produzione. Poi scheda *Regole*: sostituisci il testo con il contenuto di `firestore.rules` e premi «Pubblica».
5. Ingranaggio → *Impostazioni progetto* → in fondo *Le tue app* → icona **`</>`** (web) → nome `Cronoteca` (Firebase Hosting non serve) → copia l'oggetto `firebaseConfig`.
6. Incolla quei valori in `firebase-config.js` al posto di `null`, così: `window.CRONOTECA_FIREBASE = { apiKey: "…", authDomain: "….firebaseapp.com", projectId: "…", appId: "…" };` e pubblica su main.

**Accesso con Google (facoltativo, per dopo).** In *Authentication* → *Metodo di accesso* si attiva **Google**: Firebase chiede un'email di assistenza, che chi accede può vedere nei dettagli della schermata di Google (conviene un indirizzo creato apposta per l'app e aggiunto al progetto come proprietario da *Utenti e autorizzazioni*). Poi in `firebase-config.js` si mette `window.CRONOTECA_GOOGLE = true;` e compare il pulsante «Continua con Google».

I valori di `firebaseConfig` non sono segreti (finiscono comunque nel browser di chi apre l'app): a proteggere i dati sono le regole di `firestore.rules`, che permettono a ognuno di leggere e scrivere solo i propri dati e agli amici di vedere solo nome e punteggi. Se cambi le regole nel file, ricopiale nella console.

## Passo 1 — Ospitarla online (obbligatorio per tutto il resto)
Consigliato: **GitHub Pages** (gratis per sempre, standard, niente limiti di tempo).

1. Crea un repository pubblico su github.com (es. `cronoteca`)
2. Carica tutti i file di questa cartella (mantenendo la struttura: `index.html`, `style.css`, `js/`, `facts.json`, `manifest.json`, `sw.js`, `icons/`, `fonts/`) nella root del repository
3. Impostazioni del repository → Pages → Source: `main` branch, cartella `/ (root)`
4. Dopo un minuto l'app sarà live su `https://TUO-USERNAME.github.io/cronoteca/`

Da lì Wikipedia dovrebbe caricarsi normalmente (niente più blocco da `file://`).

## Pagine delle curiosità
Ogni curiosità di `facts.json` ha una sua pagina, `https://pepps256.github.io/cronoteca/c/f-123/`: titolo, epoca, anno, luogo, testo, temi e fonte, un'immagine con la scena della scheda, i collegamenti alla curiosità prima e dopo nel tempo e un pulsante «Apri la scheda nell'app». Servono a due cose:
- **Google**: ogni curiosità può comparire nei risultati da sola (chi cerca «Vespasiano tassa urina» arriva alla pagina giusta). L'archivio `c/` le elenca tutte per epoca e la sitemap le contiene tutte
- **link condivisi**: dall'app pubblicata, «Condividi» manda il link alla pagina della curiosità, così WhatsApp, Telegram e i social mostrano l'anteprima con la sua immagine e il suo titolo. Dall'anteprima o da un altro indirizzo il link resta quello dell'app (`?scheda=f-123`); le curiosità arrivate da Wikipedia non hanno pagina

**Dopo aver cambiato `facts.json`** vanno rigenerate (la prova «pagine aggiornate» lo ricorda):

```
python3 scripts/make_pages.py
node scripts/make_page_images.js
```

Il primo riscrive pagine, archivio e sitemap (la data in sitemap cambia solo per le pagine cambiate davvero); il secondo disegna con Playwright solo le immagini delle curiosità nuove o modificate (in `c/images.json` c'è la versione già disegnata di ognuna), oppure tutte con `--all`. Un id tolto da `facts.json` fa sparire anche la sua pagina. I nomi delle epoche e dei temi sono copiati in `scripts/make_pages.py`: se cambiano in `js/core.js` vanno cambiati anche lì (una prova lo controlla).

## Farsi trovare su Google
L'app è pubblicata su `https://pepps256.github.io/cronoteca/`. Google la mostra nei risultati solo dopo averla indicizzata, e per un sito nuovo può volerci da qualche giorno a qualche settimana. Per accelerare:

1. Apri la [Google Search Console](https://search.google.com/search-console), «Aggiungi proprietà», scegli **Prefisso URL** e scrivi `https://pepps256.github.io/cronoteca/`.
2. Verifica che il sito è tuo con il metodo **Tag HTML**: Google dà una riga `<meta name="google-site-verification" content="…">` da mettere nella `<head>` di `index.html`, accanto agli altri meta. Dopo la pubblicazione su main, torna nella Console e premi «Verifica». Il tag è già in `index.html`: va lasciato anche dopo la verifica, perché Google lo ricontrolla. (Il metodo «File HTML» funziona allo stesso modo: il file va nella cartella dell'app.)
3. Nella Console, alla voce **Sitemap**, invia `sitemap.xml`. Poi, in «Controllo URL», incolla l'indirizzo dell'app e chiedi l'indicizzazione.

Cosa c'è già nell'app:
- `<link rel="canonical">` e `og:url` in `index.html` indicano l'indirizzo ufficiale: i link con `?id=`, `?gioco`, `?cerca` ecc. contano come la stessa pagina, invece di sembrare copie
- `sitemap.xml` elenca l'app, l'archivio e le pagine delle curiosità; la scrive `scripts/make_pages.py`
- `robots.txt` permette tutto e indica la sitemap. Attenzione: i motori leggono `robots.txt` solo alla radice del dominio, quindi su `pepps256.github.io/cronoteca/` questo file viene ignorato (senza un `robots.txt` alla radice è comunque tutto permesso). Diventa utile se l'app avrà un dominio suo
- con un dominio proprio (per esempio `cronoteca.it`) va aggiornato l'indirizzo in `index.html` (canonical, `og:url`, `og:image`) e in `robots.txt`, poi vanno rigenerate le pagine (prendono l'indirizzo dal canonical): una prova controlla che coincidano

## Passo 2 — Installabile oggi stesso, senza store
Una volta online, aprendo il link da telefono (Android o iOS) e scegliendo
"Aggiungi a schermata Home" dal menu del browser, l'app si installa con la
sua icona, a schermo intero, senza passare da nessuno store. Gratis, immediato,
nessuna revisione da aspettare.

## Passo 3 — Google Play Store
1. Vai su **pwabuilder.com**, incolla l'URL di GitHub Pages, clicca "Start"
2. Clicca "Package for stores" → Android
3. Serve un account sviluppatore Google Play (25$, una tantum): https://play.google.com/console/signup
4. PWABuilder genera un pacchetto (.aab) firmato tramite Trusted Web Activity
5. Va verificato un file `assetlinks.json` nel tuo sito per confermare che l'app Android "appartiene" al tuo dominio — PWABuilder spiega passo passo come generarlo
6. Carichi il pacchetto sulla Google Play Console e invii per la revisione

Nota tecnica (ottobre 2026): Google richiede che le nuove app puntino ad
Android 16 (API level 36). PWABuilder/Bubblewrap dovrebbe già gestirlo, ma
controlla che il pacchetto generato lo rispetti prima di inviarlo.

## Passo 4 — Apple App Store: nota onesta
A differenza di Google, **Apple non accetta semplici PWA "impacchettate"**:
è una politica attuale, non un dettaglio tecnico risolvibile con uno strumento.
Per arrivare sull'App Store servirebbe trasformare l'app in un progetto
nativo o ibrido vero (es. con Capacitor), aggiungendo funzionalità native
reali, oltre a: un Mac con Xcode, un account Apple Developer (99$/anno), e
superare la revisione Apple. È un progetto a parte, non un'estensione di
questo pacchetto — fammi sapere se vuoi che lo affronti.
