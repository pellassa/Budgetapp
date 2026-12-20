(function (root) {
  'use strict';

  /* Legge il testo di una notifica di pagamento. Non conserva nulla: restituisce solo nome, importo e data. */
  var NUMBER = '\\d{1,3}(?:[.\\s]\\d{3})+(?:,\\d{1,2})?|\\d{1,3}(?:,\\d{3})+\\.\\d{1,2}|\\d+(?:[.,]\\d{1,2})?';
  var AMOUNT = new RegExp('(?:€|\\beuro?\\b)\\s*(' + NUMBER + ')(?![\\d])|(?:^|[^\\d.,*])(' + NUMBER + ')\\s*(?:€|euro?\\b)', 'gi');
  var NOT_THE_AMOUNT = /(saldo|disponibil\w*|residu\w*|commission\w*|limite|plafond)[^\d€]{0,25}$/i;
  var REFUSED = /\b(negat|rifiutat|respint|annullat|stornat)\w*|non (?:è |e' |e )?(?:stat\w+ )?(?:autorizzat|riuscit|andat|complet|eseguit)\w*|\bfallit\w*/i;
  var REQUEST = /\bautorizza(?:re)?\b|\bconferma(?:re)? (?:il|la|l['’]|questo|con)|\bcodice\b|\botp\b|\brichiesta\b|in attesa di (?:conferma|autorizzazione)/i;
  var INCOMING = /\baccredit\w*|\bhai ricevuto\b|\bricevut[oa] (?:un |una )?(?:bonifico|pagamento|somma)|\bbonifico (?:in entrata|ricevuto)|\brimbors\w*|\bstipendio\b/i;
  var MERCHANT = /(?:\bpresso\b|\bc\/o\b|\ba favore di\b|\besercente\b:?|\bnegozio\b:?|\bverso\b|\ball?['’]esercente\b)\s+(.+)/i;
  var MERCHANT_WEAK = /(?:\bda\b|\ba\b|\bsu\b|@)\s+([A-Z0-9][^\n]+)/;
  var MERCHANT_END = /\s+(?:(?:con|tramite|mediante)\s|(?:la |della |sulla )?(?:tua )?carta\b|in data\b|il (?:giorno )?\d|del \d|alle (?:ore )?\d|ore \d|di (?:€|euro?\b|\d)|per (?:€|euro?\b|\d|un)|è (?:stat|avvenut)|e' stat|importo\b|€|eur\b|\d{1,2}[\/.-]\d{1,2}(?:[\/.-]\d|\b))|[;|\n]|\.(?:\s|$)|,\s|\s[-–—]\s|\s*\*{2,}/i;

  /* Formati reali. Intesa: "Hai pagato 35,00 € con la carta *1234 il 20.12 alle ore 16:34 da NEGOZIO, CITTÀ."
     Google Wallet: "NEGOZIO 35,00 € con NOME CARTA ••1234" (il negozio è il titolo). */
  var INTESA = new RegExp('hai pagato (' + NUMBER + ')\\s*(?:€|eur) con la carta \\S+ il (\\d{1,2})[./](\\d{1,2})(?:[./]\\d{2,4})? alle ore \\d{1,2}[:.]\\d{2} da (.+)', 'i');
  var GOOGLE = new RegExp('^(.+?)\\s+(' + NUMBER + ')\\s*(?:€|eur) con .+?[•·*]+\\s*\\d{4}\\b', 'i');

  function cleanName(name) {
    return name.replace(/\s+/g, ' ').replace(/^[\s:"'«]+|[\s:"'».,-]+$/g, '').slice(0, 60);
  }

  function parseKnown(text, now) {
    var match = INTESA.exec(text);
    if (match) {
      return { status: 'ok', amount: parseAmount(match[1]), name: cleanName(match[4].split(/,\s/)[0]) || 'Pagamento', date: findDate(' ' + match[2] + '/' + match[3] + ' ', now) };
    }
    match = GOOGLE.exec(text);
    if (match) return { status: 'ok', amount: parseAmount(match[2]), name: cleanName(match[1]) || 'Pagamento', date: findDate('', now) };
    return null;
  }

  function parseAmount(value) {
    var text = value.replace(/\s/g, '');
    var comma = text.lastIndexOf(','), dot = text.lastIndexOf('.');
    if (comma > dot) text = text.replace(/\./g, '').replace(',', '.');
    else if (comma >= 0) text = text.replace(/,/g, '');
    else if (/^\d{1,3}(?:\.\d{3})+$/.test(text)) text = text.replace(/\./g, '');
    return Math.round(parseFloat(text) * 100) / 100;
  }

  function findAmount(text) {
    var match;
    AMOUNT.lastIndex = 0;
    while ((match = AMOUNT.exec(text))) {
      var amount = parseAmount(match[1] || match[2]);
      if (amount > 0 && amount < 1000000 && !NOT_THE_AMOUNT.test(text.slice(0, match.index + 1))) return amount;
    }
    return null;
  }

  function iso(date) {
    return date.getFullYear() + '-' + ('0' + (date.getMonth() + 1)).slice(-2) + '-' + ('0' + date.getDate()).slice(-2);
  }

  /* Data scritta nel testo, se plausibile (ultimi 31 giorni); altrimenti oggi. */
  function findDate(text, now) {
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var match = text.match(/(?:^|[^\d.,])(\d{1,2})([\/.-])(\d{1,2})(?:\2(\d{4}|\d{2}))?(?![\d,]|\s*(?:€|eur))/i);
    if (match && (match[4] || match[2] === '/')) {
      var year = match[4] ? Number(match[4].length === 2 ? '20' + match[4] : match[4]) : today.getFullYear();
      var date = new Date(year, Number(match[3]) - 1, Number(match[1]));
      if (!match[4] && date > today) date = new Date(year - 1, Number(match[3]) - 1, Number(match[1]));
      var days = Math.round((today - date) / 86400000);
      if (date.getDate() === Number(match[1]) && days >= 0 && days <= 31) return iso(date);
    }
    return iso(today);
  }

  function findMerchant(text) {
    var match = text.match(MERCHANT) || text.match(MERCHANT_WEAK);
    if (!match) return '';
    var name = (' ' + match[1]).split(MERCHANT_END)[0];
    return name.replace(/\d{5,}/g, '').replace(/\s+/g, ' ').replace(/^[\s:"'«]+|[\s:"'».,-]+$/g, '').slice(0, 60);
  }

  function parse(raw, now) {
    var text = String(raw || '').slice(0, 1000).replace(/\u00a0/g, ' ').trim();
    if (!text) return { status: 'empty' };
    if (REFUSED.test(text)) return { status: 'refused' };
    var known = parseKnown(text, now || new Date());
    if (known && known.amount > 0) return known;
    if (REQUEST.test(text)) return { status: 'request' };
    if (INCOMING.test(text)) return { status: 'incoming' };
    var amount = findAmount(text);
    if (!amount) return { status: 'unknown' };
    return { status: 'ok', amount: amount, name: findMerchant(text) || 'Pagamento', date: findDate(text, now || new Date()) };
  }

  /* Testo da "#pagamento=...", codificato oppure no. */
  function fromHash(hash) {
    var match = /^#pagamento=([\s\S]*)$/.exec(String(hash || ''));
    if (!match) return null;
    var value = match[1];
    if (!/\s|%20/.test(value)) value = value.replace(/\+/g, ' ');
    try { return decodeURIComponent(value); } catch (e) {
      return value.replace(/(?:%[0-9a-f]{2})+/gi, function (part) {
        try { return decodeURIComponent(part); } catch (ignored) { return part; }
      });
    }
  }

  /* Nasconde numeri lunghi (carte, conti) prima di mostrare un testo non riconosciuto. */
  function mask(text) {
    return String(text || '').slice(0, 300).replace(/\d{4,}/g, '****');
  }

  root.PaymentParser = { parse: parse, fromHash: fromHash, mask: mask };
})(typeof window !== 'undefined' ? window : globalThis);
