'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
require('../payment-parser.js');

var parser = globalThis.PaymentParser;
var now = new Date('2026-12-19T12:00:00');

test('reads amount, shop, and date from different wordings', function () {
  [
    ['Pagamento di 32,50 € presso ESSELUNGA MILANO con carta *1234', 32.5, 'ESSELUNGA MILANO', '2026-12-19'],
    ['Pagamento carta Hai speso EUR 1.234,56 presso IKEA CORSICO il 18/12/2026 alle 10:30. Saldo disponibile 500,00 EUR', 1234.56, 'IKEA CORSICO', '2026-12-18'],
    ['Saldo disponibile: 900,00 € - Operazione di 12 euro presso Bar Sport', 12, 'Bar Sport', '2026-12-19'],
    ['Pagamento autorizzato: 8.90 EUR c/o FARMACIA ROSSI 17/12', 8.9, 'FARMACIA ROSSI', '2026-12-17'],
    ['Hai pagato 25,00€ a Trattoria da Mario', 25, 'Trattoria da Mario', '2026-12-19'],
    ['E’ stato effettuato un pagamento di €45,00 presso AMAZON.IT, carta che termina con 9876', 45, 'AMAZON.IT', '2026-12-19'],
    ['Addebito € 1.200 a favore di Immobiliare Verdi per affitto', 1200, 'Immobiliare Verdi per affitto', '2026-12-19'],
    ['Pagamento carta: 7,20 EUR', 7.2, 'Pagamento', '2026-12-19']
  ].forEach(function (example) {
    assert.deepEqual(parser.parse(example[0], now), { status: 'ok', amount: example[1], name: example[2], date: example[3] }, example[0]);
  });
});

test('does not turn other notifications into expenses', function () {
  [
    ['Pagamento di 30,00 € presso COOP non autorizzato', 'refused'],
    ['Operazione negata: 30,00 € presso COOP', 'refused'],
    ['Autorizza il pagamento di 30,00 € presso AMAZON', 'request'],
    ['Il tuo codice è 123456 per pagare 30,00 €', 'request'],
    ['Accredito di 1.800,00 € sul tuo conto', 'incoming'],
    ['Hai ricevuto 20,00 € da Luca', 'incoming'],
    ['È disponibile un nuovo documento del 18/12/2026', 'unknown'],
    ['', 'empty']
  ].forEach(function (example) { assert.equal(parser.parse(example[0], now).status, example[1], example[0]); });
});

test('reads encoded and plain links, and masks long numbers', function () {
  var text = 'Pagamento di 32,50 € presso Caffè 100% Arabica';
  assert.equal(parser.fromHash('#pagamento=' + encodeURIComponent(text)), text);
  assert.equal(parser.fromHash('#pagamento=' + text), text);
  assert.equal(parser.fromHash('#pagamento=Hai+pagato+5+EUR'), 'Hai pagato 5 EUR');
  assert.equal(parser.fromHash('#altro'), null);
  assert.equal(parser.mask('carta 1234567890123456'), 'carta ****');
});

test('reads the real Intesa Sanpaolo and Google Wallet formats', function () {
  [
    ['LA PIZZ 💸 Hai pagato 35,00 € con la carta *1234 il 18.12 alle ore 16:34 da LA PIZZ, REGGIO EMILIA.', 35, 'LA PIZZ', '2026-12-18'],
    ['💸 Hai pagato 1.250,90 € con la carta *1234 il 19.12 alle ore 9:05 da CARTA E PENNA, ROMA.', 1250.9, 'CARTA E PENNA', '2026-12-19'],
    ['BAR CODICE Hai pagato 2,40 € con la carta *1234 il 19.12 alle ore 09:05 da BAR CODICE.', 2.4, 'BAR CODICE', '2026-12-19'],
    ['LA PIZZERIA ROMA 35,00 € con XME Card Plus ••1234', 35, 'LA PIZZERIA ROMA', '2026-12-19'],
    ['Bar 3 Stelle 4,50 € con XME Card Plus ••1234', 4.5, 'Bar 3 Stelle', '2026-12-19']
  ].forEach(function (example) {
    assert.deepEqual(parser.parse(example[0], now), { status: 'ok', amount: example[1], name: example[2], date: example[3] }, example[0]);
  });
  var january = parser.parse('Hai pagato 5,00 € con la carta *1234 il 31.12 alle ore 23:50 da BAR, ROMA.', new Date('2027-01-01T08:00:00'));
  assert.equal(january.date, '2026-12-31');
});
