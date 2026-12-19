# MyLittleBudget

MyLittleBudget è una piccola applicazione per gestire Pocket, spese fisse ed extra, il conto e l’andamento delle uscite. L’interfaccia è pensata per telefono e desktop.

## Dati e backup

I dati finanziari vengono salvati nel browser sul dispositivo, tramite l’archiviazione locale. I backup JSON sono creati e importati manualmente dall’utente; l’app può anche salvare o ripristinare un backup nella cartella privata dell’app su Google Drive, solo su richiesta.

La preferenza visiva (Scuro, Chiaro o Twilight) è salvata separatamente nel browser con la chiave `mylittlebudget-theme` e non fa parte dei backup.

Il backup JSON resta compatibile con il formato esistente ed è **leggibile e non cifrato**. Proteggilo come qualsiasi documento che contiene dati finanziari. La cifratura con password potrebbe essere valutata in futuro, ma non è attualmente disponibile. Non vengono inclusi dati demo o personali nel repository.

Dopo un reset del solo grafico del conto, i backup includono il campo facoltativo `bankChartReset` (saldo di partenza e movimenti successivi al reset). I backup precedenti che non contengono il campo continuano a ricostruire il grafico da `bankHistory`; il contenitore e il protocollo del backup Google Drive restano invariati.

## Installazione come PWA

Apri MyLittleBudget in un browser compatibile tramite HTTPS (o localhost), poi scegli “Installa app” / “Aggiungi alla schermata Home” dal menu del browser. Una copia dell’interfaccia e dei file locali può essere disponibile offline dopo il primo caricamento; funzioni che dipendono da servizi online, come Google Drive, richiedono una connessione. Stili e icone sono inclusi nella cartella `vendor/`, quindi funzionano anche offline.

Gli aggiornamenti della PWA vengono applicati solo dopo aver scelto “Ricarica” nell’avviso mostrato dall’app.

Per ogni pubblicazione di una nuova versione dell’app, incrementa `CACHE_VERSION` in `sw.js` (e mantieni allineato `app-shell-version` in `index.html`). Questo fa installare al browser un worker e una cache shell nuovi; le richieste HTML e degli asset shell sono network-first, con fallback alla copia precache quando il dispositivo è offline. L’aggiornamento resta in attesa finché l’utente non sceglie “Ricarica”.

## Stili

`vendor/tailwind.css` è generato dalle classi usate in `index.html` e nei file `.js`. Dopo aver aggiunto o cambiato classi Tailwind, rigeneralo:

```sh
npx tailwindcss@3.4.17 -i tailwind.input.css -o vendor/tailwind.css --minify
```

## Test

I test usano solo Node.js, senza dipendenze da installare:

```sh
node --test tests/*.test.js
```

## Movimenti programmati

Un’entrata o un’uscita con data futura viene salvata nel campo facoltativo `scheduledMovements` e modifica il saldo solo nel giorno indicato. I backup precedenti senza questo campo restano validi.

## Stipendio e previsione

Lo stipendio si inserisce a mano con “Inserisci stipendio”. L’ultimo importo (`monthlyIncome`) fa da stima per i mesi in cui non è ancora arrivato. Un secondo importo nello stesso mese, come un bonus, si somma al mese ma non cambia la stima. La tredicesima è una voce a parte, attivabile nelle Impostazioni (`thirteenthEnabled`, `thirteenthAmount`, `thirteenthPosted`): è attesa a dicembre e non fa da stima per gli altri mesi. Il campo `salaryDay` dei vecchi backup viene accettato e ignorato.

I traguardi non fanno più parte dell’interfaccia; `achievementState` resta nei dati per compatibilità con i backup.

## Pagamenti dalle notifiche

Una webapp non può leggere le notifiche delle altre app. Un'app di automazione sul telefono può però aprire `https://…/Budgetapp/#pagamento=TESTO`, dove `TESTO` è il testo della notifica. La parte dopo `#` non viene inviata al server.

`payment-parser.js` ne ricava nome, importo e data; il testo originale non viene salvato nei dati né nei backup. Il pagamento finisce in `pendingPayments` e non modifica i conti finché non viene classificato. `merchantRules` ricorda l'ultima scelta per ogni negozio e la propone la volta dopo.
