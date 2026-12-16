'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');

var root = path.join(__dirname, '..');
var appSource = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
var driveSource = fs.readFileSync(path.join(root, 'drive-sync.js'), 'utf8');
var KEY = 'userbudgetpwadata';

function createElement() {
  var classes = new Set();
  var listeners = {};
  return {
    value: '', textContent: '', innerHTML: '', className: '', style: {}, disabled: false,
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
    scrollTo: function () {},
    SwipeNavigation: { create: function () { return { attach: function () {} }; } }
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(appSource, context, { filename: 'app.js' });
  document.listeners.DOMContentLoaded.forEach(function (fn) { fn(); });
  return {
    context: context, app: context.BudgetApp, confirms: confirms, alerts: alerts, downloads: downloads,
    el: document.getElementById,
    raw: function () { return storage.get(KEY); },
    data: function () { return JSON.parse(JSON.stringify(context.BudgetApp.getData())); },
    setNow: function (value) { now = new Date(value).getTime(); },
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
      prompts: ['5'], confirm: expected[0]
    });
    page.click('data-edit-fixed', 7);
    assert.equal(page.data().bankBalance, expected[1]);
    assert.equal(page.data().bankHistory.length - 1, expected[2]);
    page.setNow('2027-01-06T10:00:00');
    page.resume();
    assert.equal(page.data().bankBalance, expected[1] - 500);
  });
});

test('entering the salary after its day credits at most the current month', function () {
  [[true, 6500], [false, 5000]].forEach(function (expected) {
    var page = boot({ data: budget({ monthlyIncome: 0, salaryDay: 10, salarySince: '2026-07', salaryPosted: [] }), confirm: expected[0] });
    page.el('monthlyIncomeInput').value = '1500';
    page.el('monthlyIncomeInput').dispatch('change');
    assert.equal(page.confirms.length, 1);
    assert.equal(page.data().bankBalance, expected[1]);
    page.setNow('2027-01-11T10:00:00');
    page.resume();
    assert.equal(page.data().bankBalance, expected[1] + 1500);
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
