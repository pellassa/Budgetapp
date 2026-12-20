'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');

var root = path.join(__dirname, '..');
var appSource = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
var parserSource = fs.readFileSync(path.join(root, 'payment-parser.js'), 'utf8');
var driveSource = fs.readFileSync(path.join(root, 'drive-sync.js'), 'utf8');
var KEY = 'userbudgetpwadata';

function createElement() {
  var classes = new Set();
  var listeners = {};
  return {
    checked: false, offsetParent: null, value: '', textContent: '', innerHTML: '', className: '', style: {}, disabled: false,
    offsetWidth: 0, validity: { valid: true },
    classList: {
      add: function () { Array.from(arguments).forEach(function (c) { classes.add(c); }); },
      remove: function () { Array.from(arguments).forEach(function (c) { classes.delete(c); }); },
      contains: function (c) { return classes.has(c); },
      toggle: function (c, on) { if (on) classes.add(c); else classes.delete(c); }
    },
    addEventListener: function (type, fn) { listeners[type] = fn; },
    removeEventListener: function () {},
    dispatch: function (type, event) { return listeners[type].call(this, event || { target: this }); },
    setAttribute: function () {}, getAttribute: function () { return null; },
    querySelectorAll: function () { return []; }, appendChild: function () {},
    focus: function () {}, click: function () {}, remove: function () {}
  };
}

/* Esegue l'intero app.js, avvio compreso, con un orologio fisso. */
function boot(options) {
  var elements = {};
  var storage = new Map();
  if (options.data !== undefined) storage.set(KEY, typeof options.data === 'string' ? options.data : JSON.stringify(options.data));
  var now = new Date(options.now || '2026-12-16T10:00:00').getTime();
  class FixedDate extends Date {
    constructor() { if (arguments.length) super(...arguments); else super(now); }
    static now() { return now; }
  }
  var downloads = [], confirms = [], alerts = [];
  var prompts = (options.prompts || []).slice();
  var body = createElement();
  var document = {
    readyState: 'loading', body: body, activeElement: null, visibilityState: 'visible', listeners: {},
    getElementById: function (id) { return elements[id] || (elements[id] = createElement()); },
    querySelector: function () { return Object.assign(createElement(), { id: 'tab-pocket' }); },
    querySelectorAll: function () { return []; },
    contains: function () { return false; },
    addEventListener: function (type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    createElement: function () {
      var attributes = {}, element = createElement();
      element.setAttribute = function (name, value) { attributes[name] = value; };
      element.click = function () { downloads.push(attributes); };
      return element;
    }
  };
  var context = {
    document: document, Date: FixedDate, navigator: {},
    console: { warn: function () {}, error: function () {} },
    localStorage: {
      getItem: function (key) { return storage.has(key) ? storage.get(key) : null; },
      setItem: function (key, value) { storage.set(key, value); },
      removeItem: function (key) { storage.delete(key); }
    },
    sessionStorage: { getItem: function () { return null; }, setItem: function () {} },
    confirm: function (message) { confirms.push(message); return options.confirm !== false; },
    alert: function (message) { alerts.push(message); },
    prompt: function () { return prompts.length ? prompts.shift() : null; },
    scrollTo: function () {}, windowListeners: {},
    addEventListener: function (type, fn) { this.windowListeners[type] = fn; },
    location: { hash: options.hash || '', origin: 'https://budget.test', pathname: '/', search: '' },
    history: { replaceState: function (state, title, url) { context.location.hash = ''; } },
    SwipeNavigation: { create: function () { return { attach: function () {} }; } }
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(parserSource, context, { filename: 'payment-parser.js' });
  vm.runInContext(appSource, context, { filename: 'app.js' });
  document.listeners.DOMContentLoaded.forEach(function (fn) { fn(); });
  return {
    context: context, app: context.BudgetApp, confirms: confirms, alerts: alerts, downloads: downloads,
    el: document.getElementById,
    raw: function () { return storage.get(KEY); },
    setRaw: function (value) { storage.set(KEY, JSON.stringify(value)); },
    open: function (text) { context.location.hash = '#pagamento=' + encodeURIComponent(text); context.windowListeners.hashchange(); },
    data: function () { return JSON.parse(JSON.stringify(context.BudgetApp.getData())); },
    setNow: function (value) { now = new Date(value).getTime(); },
    submit: function (id) { elements[id].dispatch('submit', { preventDefault: function () {} }); },
    resume: function () { document.listeners.visibilitychange.forEach(function (fn) { fn(); }); },
    click: function (attribute, value) {
      var button = {
        hasAttribute: function (name) { return name === attribute; },
        getAttribute: function () { return String(value); }
      };
      body.dispatch('click', { target: { closest: function () { return button; } } });
    }
  };
}

function budget(extra) {
  return Object.assign({
    bankBalance: 5000,
    bankHistory: [{ id: 'o', t: new Date('2026-06-01T10:00:00').getTime(), delta: 5000, balance: 5000, note: 'Saldo iniziale', src: 'opening', opening: true }],
    weeklyTarget: 0,
    currentWeek: { startDate: '14 Dic 2026', endDate: '20 Dic 2026', initialBudget: 0, expenses: [] },
    fixedExpenses: [], extraExpenses: [], historicalWeeks: []
  }, extra);
}

test('first launch with no data renders and accepts an expense', function () {
  var page = boot({});
  assert.match(page.el('headerDateRange').textContent, /14 Dic 2026 - 20 Dic 2026/);
  page.el('expenseTitle').value = 'Pane';
  page.el('expenseAmount').value = '3';
  page.el('addExpenseForm').dispatch('submit', { preventDefault: function () {} });
  assert.equal(page.el('pocketSpent').textContent, '3,00 €');
});

test('full reset renders the empty state', function () {
  var page = boot({ data: budget() });
  page.context.confirmFullReset();
  assert.equal(page.data().bankBalance, 0);
  assert.equal(page.el('bankBalanceInput').value, 0);
});

test('unreadable data is kept, reported, and exportable until a valid import', function () {
  ['{"bankBalance": 5000, rotto', JSON.stringify(budget({ goals: [{ id: 'g', name: 'x', target: -1, saved: 0 }] }))].forEach(function (original) {
    var page = boot({ data: original });
    assert.match(page.el('dataStorageWarning').textContent, /non sono leggibili/);
    page.app.recordAchievementEvent('serviceWorkerActive');
    page.el('expenseTitle').value = 'Pane';
    page.el('expenseAmount').value = '3';
    page.el('addExpenseForm').dispatch('submit', { preventDefault: function () {} });
    assert.equal(page.raw(), original);
    assert.equal(page.app.isStorageLocked(), true);

    page.context.exportDataJSON();
    assert.ok(decodeURIComponent(page.downloads[0].href).endsWith(original));
    assert.equal(page.raw(), original);

    page.app.replaceData(budget());
    assert.equal(page.app.isStorageLocked(), false);
    assert.equal(page.el('dataStorageWarning').textContent, '');
    assert.equal(JSON.parse(page.raw()).bankBalance, 5000);
  });
});

test('monthly forecast counts only extra expenses that belong to the month', function () {
  var page = boot({ data: budget({
    monthlyIncome: 2000,
    extraExpenses: [
      { id: 1, name: 'Agosto', amount: 800, date: '2026-08-10', posted: true },
      { id: 2, name: 'Marzo', amount: 300, date: '2027-03-10', posted: false },
      { id: 3, name: 'Dicembre pagata', amount: 50, date: '2026-12-02', posted: true },
      { id: 4, name: 'Da pagare', amount: 20, date: null, posted: false },
      { id: 5, name: 'Pagata a ottobre', amount: 70, date: null, posted: true, postedAt: new Date('2026-10-04T10:00:00').getTime() }
    ]
  }) });
  assert.equal(page.el('summaryExtra').textContent, '-70,00 €');
  assert.equal(page.el('summarySavings').textContent, '1930,00 €');
});

test('an undated extra stays in the month in which it was posted', function () {
  var page = boot({ data: budget({ extraExpenses: [{ id: 4, name: 'Regalo', amount: 20, date: null, posted: false }] }) });
  page.click('data-post-extra', 4);
  assert.equal(page.el('summaryExtra').textContent, '-20,00 €');
  page.setNow('2027-01-05T10:00:00');
  page.resume();
  assert.equal(page.el('summaryExtra').textContent, '-0,00 €');
});

test('adding a day to a fixed expense never charges previous months', function () {
  [[true, 4500, 1], [false, 5000, 0]].forEach(function (expected) {
    var page = boot({
      data: budget({ fixedExpenses: [{ id: 7, name: 'Affitto', amount: 500, day: null, since: '2026-07', posted: [] }] }),
      confirm: expected[0]
    });
    page.click('data-edit-fixed', 7);
    page.el('plannedDay').value = '5';
    page.submit('plannedForm');
    assert.equal(page.data().bankBalance, expected[1]);
    assert.equal(page.data().bankHistory.length - 1, expected[2]);
    page.setNow('2027-01-06T10:00:00');
    page.resume();
    assert.equal(page.data().bankBalance, expected[1] - 500);
  });
});

test('future movements change the balance only once, on their date', function () {
  var page = boot({ data: budget(), prompts: ['200', 'Regalo', '31/12/2026'] });
  page.context.addBankMovement(-1);
  assert.equal(page.data().bankBalance, 5000);
  assert.match(page.el('projectedLine').innerHTML, /4800,00 €/);
  assert.match(page.el('upcomingList').innerHTML, /Regalo/);

  var copy = boot({ data: budget() });
  copy.app.replaceData(page.data());
  assert.equal(copy.data().scheduledMovements.length, 1);

  page.setNow('2026-12-31T09:00:00');
  page.resume();
  page.resume();
  assert.equal(page.data().bankBalance, 4800);
  assert.equal(page.data().scheduledMovements.length, 0);
});

test('scheduled movements can be deleted and invalid ones are rejected on import', function () {
  var page = boot({ data: budget({ scheduledMovements: [{ id: 'm1', name: 'Bonus', amount: 100, date: '2027-02-01' }] }) });
  assert.match(page.el('upcomingList').innerHTML, /non incluso nella previsione/);
  assert.match(page.el('projectedLine').innerHTML, /5000,00 €/);
  page.click('data-del-scheduled', 'm1');
  assert.equal(page.data().scheduledMovements.length, 0);
  assert.throws(function () {
    page.app.replaceData(budget({ scheduledMovements: [{ name: 'x', amount: 1, date: 'domani' }] }));
  }, /movimenti programmati/);
});

test('projected balance includes the Pocket still to spend and only real future weeks', function () {
  var page = boot({ data: budget({
    weeklyTarget: 100,
    currentWeek: { startDate: '14 Dic 2026', endDate: '20 Dic 2026', initialBudget: 100, expenses: [{ id: 1, title: 'Pane', amount: 30, category: 'Spesa', date: '15/12/2026' }] }
  }) });
  // 70 della settimana in corso + 100 della settimana che finisce il 27 dicembre
  assert.match(page.el('projectedLine').innerHTML, /4830,00 €/);
  assert.equal(page.el('summaryPocket').textContent, '-200,00 €');
});

test('importing an old backup closes its week and opens the current one', function () {
  var page = boot({ data: budget() });
  page.app.replaceData(budget({ currentWeek: { startDate: '30 Nov 2026', endDate: '06 Dic 2026', initialBudget: 50, expenses: [] } }));
  assert.equal(page.data().currentWeek.startDate, '14 Dic 2026');
  assert.equal(page.data().historicalWeeks[0].startDate, '30 Nov 2026');
});

test('imported identifiers cannot inject markup and still work', function () {
  var id = '"><img src=x>';
  var page = boot({ data: budget() });
  page.app.replaceData(budget({
    fixedExpenses: [{ id: id, name: 'a', amount: 1 }, { name: 'senza id', amount: 2 }],
    extraExpenses: [{ id: id, name: 'b', amount: 1, posted: false }]
  }));
  ['fixedExpensesList', 'extraExpensesList', 'upcomingList', 'bankMovements'].forEach(function (name) {
    assert.doesNotMatch(page.el(name).innerHTML, /<img/);
  });
  page.click('data-del-fixed', id);
  assert.deepEqual(page.data().fixedExpenses.map(function (x) { return x.name; }), ['senza id']);
});

test('a Drive backup updates the last backup date', async function () {
  var page = boot({ data: budget() });
  var uploaded = null;
  var tab = createElement();
  page.context.document.getElementById = function (id) { return id === 'driveCard' ? null : (id === 'tab-archive' ? tab : page.el(id)); };
  page.context.google = { accounts: { oauth2: { initTokenClient: function (config) {
    return { requestAccessToken: function () { config.callback({ scope: 'drive.appdata', access_token: 't' }); } };
  } } } };
  page.context.fetch = function (url, request) {
    if (/upload/.test(url)) uploaded = JSON.parse(request.body);
    return Promise.resolve({ ok: true, json: function () { return Promise.resolve({ id: 'f', files: [] }); } });
  };
  page.context.document.readyState = 'complete';
  vm.runInContext(driveSource, page.context);
  page.el('driveSaveBtn').dispatch('click');
  await new Promise(function (resolve) { setTimeout(resolve, 20); });
  assert.ok(uploaded);
  assert.equal(page.data().lastBackup, uploaded.updatedAt);
  assert.equal(uploaded.data.lastBackup, uploaded.updatedAt);
  assert.match(page.el('lastBackupText').textContent, /^Ultimo backup/);
});

function enterSalary(page, amount, addToBalance, kind) {
  page.click('data-enter-salary', kind || 'salary');
  page.el('salaryAmount').value = String(amount);
  page.el('salaryAddToBalance').checked = addToBalance !== false;
  page.submit('salaryForm');
}

test('salary is entered by hand and never credited automatically, even from old data', function () {
  var page = boot({ data: budget({ monthlyIncome: 1500, salaryDay: 10, salarySince: '2026-07', salaryPosted: [] }) });
  page.setNow('2027-03-20T10:00:00');
  page.resume();
  assert.equal(page.data().bankBalance, 5000);
  assert.equal(page.data().salaryDay, null);
});

test('the last salary is the estimate until the real one is entered', function () {
  var page = boot({ data: budget({ monthlyIncome: 1500 }) });
  assert.equal(page.el('summaryIncomeLabel').textContent, 'Stipendio (stima)');
  assert.equal(page.el('summarySavings').textContent, '1500,00 €');
  assert.equal(page.el('todayProjected').textContent, '6500,00 €');

  enterSalary(page, 1720.5);
  assert.equal(page.data().bankBalance, 6720.5);
  assert.equal(page.data().monthlyIncome, 1720.5);
  assert.equal(page.el('summaryIncomeLabel').textContent, 'Stipendio');
  assert.equal(page.el('summarySavings').textContent, '1720,50 €');
  assert.equal(page.el('todayProjected').textContent, '6720,50 €');
});

test('a second salary in the month adds up without changing future estimates', function () {
  var page = boot({ data: budget() });
  enterSalary(page, 1800);
  enterSalary(page, 1400);
  assert.equal(page.data().bankBalance, 8200);
  assert.equal(page.data().monthlyIncome, 1800);
  assert.equal(page.el('summaryIncome').textContent, '3200,00 €');

  var bonus = page.data().bankHistory.filter(function (e) { return e.delta === 1400; })[0];
  page.click('data-del-bank', bonus.id);
  assert.equal(page.data().bankBalance, 6800);
  assert.equal(page.el('summaryIncome').textContent, '1800,00 €');
});

test('a salary already in the balance is not added again, and a deleted one is expected again', function () {
  var page = boot({ data: budget() });
  enterSalary(page, 1800, false);
  assert.equal(page.data().bankBalance, 5000);
  assert.equal(page.el('todayProjected').textContent, '5000,00 €');

  var other = boot({ data: budget() });
  enterSalary(other, 1800);
  other.click('data-del-bank', other.data().bankHistory[1].id);
  assert.equal(other.data().bankBalance, 5000);
  assert.equal(other.el('todayProjected').textContent, '6800,00 €');
});

test('account forecast uses last salary, planned expenses, and Pocket weeks', function () {
  var page = boot({ data: budget({
    monthlyIncome: 1800, weeklyTarget: 100,
    currentWeek: { startDate: '14 Dic 2026', endDate: '20 Dic 2026', initialBudget: 100, expenses: [] },
    fixedExpenses: [{ id: 1, name: 'Affitto', amount: 600, day: 28, posted: [] }],
    extraExpenses: [{ id: 2, name: 'Dentista', amount: 90, date: '2027-01-20', posted: false }],
    scheduledMovements: [{ id: 'm', name: 'Bonus', amount: 50, date: '2027-02-10' }]
  }) });
  // dicembre: 5000 + 1800 - 600 - 200; gennaio: 5 domeniche; febbraio: 4 domeniche
  var text = page.el('accountForecast').innerHTML;
  ['6000,00 €', '+1000,00 € da oggi', '6610,00 €', '+610,00 € nel mese', '7460,00 €', '+850,00 € nel mese'].forEach(function (value) {
    assert.ok(text.includes(value), value + ' in ' + text);
  });
});

test('forecast for a week that ends next month counts only what is left of it', function () {
  var page = boot({ now: '2026-12-29T10:00:00', data: budget({
    weeklyTarget: 100,
    currentWeek: { startDate: '28 Dic 2026', endDate: '03 Gen 2027', initialBudget: 100, expenses: [{ id: 1, title: 'Pane', amount: 30, category: 'Spesa', date: '28/12/2026' }] }
  }) });
  assert.match(page.el('accountForecast').innerHTML, /-470,00 € nel mese/);
});

test('planned expenses can be added and edited without rewriting past charges', function () {
  var page = boot({ data: budget() });
  page.click('data-add-planned', 'fixed');
  page.el('plannedName').value = 'Affitto';
  page.el('plannedAmount').value = '0';
  page.submit('plannedForm');
  assert.match(page.el('plannedError').textContent, /maggiore di zero/);
  page.el('plannedAmount').value = '500';
  page.el('plannedDay').value = '5';
  page.submit('plannedForm');
  assert.equal(page.data().bankBalance, 4500);

  page.click('data-edit-fixed', page.data().fixedExpenses[0].id);
  page.el('plannedAmount').value = '550';
  page.submit('plannedForm');
  assert.equal(page.data().bankBalance, 4500);
  assert.equal(page.el('summaryFixed').textContent, '-500,00 €');
  page.setNow('2027-01-06T10:00:00');
  page.resume();
  assert.equal(page.data().bankBalance, 3950);

  page.click('data-add-planned', 'extra');
  page.el('plannedName').value = 'Regalo';
  page.el('plannedAmount').value = '40';
  page.el('plannedDate').value = '2027-01-20';
  page.submit('plannedForm');
  assert.equal(page.data().extraExpenses[0].date, '2027-01-20');
  assert.equal(page.data().bankBalance, 3950);
});

test('December expects salary and thirteenth, and their order does not matter', function () {
  [['salary', 'thirteenth'], ['thirteenth', 'salary']].forEach(function (order) {
    var page = boot({ data: budget({ monthlyIncome: 1800, thirteenthEnabled: true, thirteenthAmount: 1500 }) });
    assert.equal(page.el('summaryIncomeLabel').textContent, 'Stipendio e tredicesima (stima)');
    assert.equal(page.el('summarySavings').textContent, '3300,00 €');
    assert.equal(page.el('todayProjected').textContent, '8300,00 €');

    var amounts = { salary: 1850, thirteenth: 1450 };
    order.forEach(function (kind) { enterSalary(page, amounts[kind], true, kind); });
    assert.equal(page.data().monthlyIncome, 1850);
    assert.equal(page.data().bankBalance, 8300);
    assert.equal(page.el('todayProjected').textContent, '8300,00 €');
    assert.equal(page.el('summaryIncome').textContent, '3300,00 €');
    assert.equal(page.el('summaryIncomeLabel').textContent, 'Stipendio e tredicesima');
    assert.match(page.el('accountForecast').innerHTML, /\+1850,00 € nel mese/);
  });
});

test('thirteenth defaults to the last salary and is expected again if deleted', function () {
  var page = boot({ data: budget({ monthlyIncome: 1800 }) });
  assert.equal(page.el('summaryIncome').textContent, '1800,00 €');
  page.el('thirteenthEnabled').checked = true;
  page.el('thirteenthEnabled').dispatch('change');
  assert.equal(page.el('summaryIncome').textContent, '3600,00 €');
  enterSalary(page, 1500, true, 'thirteenth');
  page.click('data-del-bank', page.data().bankHistory[1].id);
  assert.equal(page.data().bankBalance, 5000);
  assert.deepEqual(page.data().thirteenthPosted, []);
});

test('thirteenth already in the balance is not added again', function () {
  var page = boot({ data: budget({ monthlyIncome: 1800, thirteenthEnabled: true }) });
  enterSalary(page, 1500, false, 'thirteenth');
  assert.equal(page.data().bankBalance, 5000);
  assert.equal(page.el('todayProjected').textContent, '6800,00 €');
  assert.equal(page.el('summaryIncome').textContent, '3300,00 €');
});

test('forecast adds the thirteenth only in a future December', function () {
  var page = boot({ now: '2026-10-14T10:00:00', data: budget({
    monthlyIncome: 1800, thirteenthEnabled: true, thirteenthAmount: 1500,
    currentWeek: { startDate: '12 Ott 2026', endDate: '18 Ott 2026', initialBudget: 0, expenses: [] }
  }) });
  var text = page.el('accountForecast').innerHTML;
  assert.ok(text.includes('+1800,00 € nel mese') && text.includes('+3300,00 € nel mese'), text);
  page.setNow('2027-01-05T10:00:00');
  page.resume();
  assert.doesNotMatch(page.el('upcomingList').innerHTML, /Tredicesima/);
});

test('thirteenth settings survive a backup and invalid values are rejected', function () {
  var page = boot({ data: budget() });
  page.app.replaceData(budget({ thirteenthEnabled: true, thirteenthAmount: 1500, thirteenthPosted: ['2025'] }));
  assert.equal(page.data().thirteenthAmount, 1500);
  assert.deepEqual(page.data().thirteenthPosted, ['2025']);
  assert.throws(function () { page.app.replaceData(budget({ thirteenthAmount: 'tanto' })); }, /tredicesima/);
});

var ESSELUNGA = 'Pagamento di 32,50 € presso ESSELUNGA MILANO con carta *1234';

test('a payment link waits for a choice and does not touch the totals', function () {
  var page = boot({ data: budget(), hash: '#pagamento=' + encodeURIComponent(ESSELUNGA) });
  assert.equal(page.data().pendingPayments.length, 1);
  assert.equal(page.data().bankBalance, 5000);
  assert.equal(page.context.location.hash, '');
  assert.doesNotMatch(page.raw(), /1234/);
  assert.equal(page.el('paymentCategory').value, 'Spesa');

  page.open(ESSELUNGA);
  assert.equal(page.data().pendingPayments.length, 1, 'la stessa notifica ripetuta subito non si duplica');

  page.submit('paymentForm');
  assert.equal(page.data().pendingPayments.length, 0);
  assert.equal(page.data().bankBalance, 4967.5);
  assert.equal(page.data().currentWeek.expenses[0].category, 'Spesa');
});

test('the choice for a shop is proposed again, never applied alone', function () {
  var page = boot({ data: budget() });
  page.open('Pagamento di 10,00 € presso LIBRERIA CENTRALE');
  page.click('data-payment-kind', 'pocket');
  page.el('paymentCategory').value = 'Svago';
  page.submit('paymentForm');
  page.open('Pagamento di 15,00 € presso LIBRERIA CENTRALE');
  assert.equal(page.el('paymentCategory').value, 'Svago');
  assert.equal(page.data().bankBalance, 4990);
  page.el('ignorePaymentBtn').dispatch('click');
  assert.equal(page.data().bankBalance, 4990);
  assert.equal(page.data().pendingPayments.length, 0);
});

test('a fixed expense already charged is corrected, not counted twice', function () {
  var page = boot({ data: budget({ fixedExpenses: [{ id: 7, name: 'Iliad telefono', amount: 10, day: 5, since: '2026-12', posted: [] }] }) });
  assert.equal(page.data().bankBalance, 4990);
  page.open('Pagamento di 11,99 € presso ILIAD ITALIA');
  assert.equal(page.el('paymentFixed').value, '7');
  page.submit('paymentForm');
  assert.equal(page.data().bankBalance, 4988.01);
  assert.equal(page.data().bankHistory.length, 2);
  assert.equal(page.el('summaryFixed').textContent, '-11,99 €');

  page.open('Pagamento di 5,00 € presso ILIAD ITALIA');
  page.submit('paymentForm');
  assert.equal(page.data().bankBalance, 4983.01, 'un secondo pagamento vero si somma');
});

test('a fixed expense paid before its day is not charged again', function () {
  var page = boot({ data: budget({ fixedExpenses: [{ id: 7, name: 'Palestra', amount: 40, day: 28, since: '2026-12', posted: [] }] }) });
  page.open('Pagamento di 40,00 € presso PALESTRA FIT');
  page.submit('paymentForm');
  page.setNow('2026-12-29T10:00:00');
  page.resume();
  assert.equal(page.data().bankBalance, 4960);
  page.setNow('2027-01-29T10:00:00');
  page.resume();
  assert.equal(page.data().bankBalance, 4920);
});

test('an extra payment completes the planned one or creates a new one', function () {
  var page = boot({ data: budget({ extraExpenses: [{ id: 3, name: 'Dentista', amount: 100, date: '2027-01-20', posted: false }] }) });
  page.open('Pagamento di 120,00 € presso STUDIO DENTISTA BIANCHI');
  assert.equal(page.el('paymentExtra').value, '3');
  page.submit('paymentForm');
  assert.equal(page.data().extraExpenses.length, 1);
  assert.equal(page.el('summaryExtra').textContent, '-120,00 €');
  page.setNow('2027-01-21T10:00:00');
  page.resume();
  assert.equal(page.data().bankBalance, 4880);

  page.open('Pagamento di 50,00 € presso NEGOZIO REGALI');
  page.click('data-payment-kind', 'extra');
  page.submit('paymentForm');
  assert.equal(page.data().extraExpenses.length, 2);
  assert.equal(page.data().bankBalance, 4830);
});

test('an unreadable notification is shown masked and changes nothing', function () {
  var page = boot({ data: budget() });
  var before = page.raw();
  page.open('Nuovo documento per la carta 1234567812345678');
  assert.equal(page.raw(), before);
  assert.equal(page.el('unreadPaymentText').textContent, 'Nuovo documento per la carta ****');
});

test('a second window does not overwrite a payment that has just arrived', function () {
  var page = boot({ data: budget() });
  var other = page.data();
  other.pendingPayments = [{ id: 'p', name: 'Bar', amount: 3, date: '2026-12-16', at: 1 }];
  page.setRaw(other);
  page.resume();
  page.open(ESSELUNGA);
  assert.equal(page.data().pendingPayments.length, 2);
});

test('pending payments survive a backup and markup in shop names is escaped', function () {
  var page = boot({ data: budget() });
  page.app.replaceData(budget({ pendingPayments: [{ id: '"><img>', name: '<img src=x>', amount: 3, date: '2026-12-16', at: 1 }] }));
  assert.doesNotMatch(page.el('pendingPaymentsList').innerHTML, /<img/);
  assert.throws(function () { page.app.replaceData(budget({ pendingPayments: [{ name: 'x', amount: -1, date: '2026-12-16' }] })); }, /da classificare/);
});

test('the same payment notified by the bank and by Google Wallet is added once', function () {
  var page = boot({ data: budget() });
  page.open('LA PIZZ Hai pagato 35,00 € con la carta *1234 il 16.12 alle ore 09:59 da LA PIZZ, ROMA.');
  page.open('LA PIZZERIA ROMA 35,00 € con XME Card Plus ••1234');
  assert.equal(page.data().pendingPayments.length, 1);
  page.open('ALTRO NEGOZIO 35,00 € con XME Card Plus ••1234');
  assert.equal(page.data().pendingPayments.length, 2);
});
