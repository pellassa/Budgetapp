'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var childProcess = require('node:child_process');
var vm = require('node:vm');

var root = path.join(__dirname, '..');
var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
var appSource = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

function extractFunction(source, startMarker, endMarker) {
  var start = source.indexOf(startMarker);
  var end = source.indexOf(endMarker, start);
  assert.notEqual(start, -1, startMarker + ' not found');
  assert.notEqual(end, -1, endMarker + ' not found');
  return source.slice(start, end).trim();
}

function createElement() {
  var classes = new Set();
  return {
    textContent: '',
    innerHTML: '',
    classList: {
      toggle: function (name, force) {
        var shouldAdd = force === undefined ? !classes.has(name) : force;
        if (shouldAdd) classes.add(name);
        else classes.delete(name);
        return shouldAdd;
      },
      contains: function (name) { return classes.has(name); }
    }
  };
}

function createGoalsHarness(goals) {
  var elements = {};
  [
    'goalsTotalSaved', 'goalsUnallocated', 'goalsAllocationNotice', 'goalsEmptyState',
    'addGoalBtn', 'goalListSection', 'goalStatusFilter', 'goalsList'
  ].forEach(function (id) { elements[id] = createElement(); });
  var context = {
    appData: {
      goals: goals,
      accumulatedSavingsFromLeftovers: 125
    },
    goalStatusFilter: 'all',
    byId: function (id) { return elements[id]; },
    goalSavedTotal: function (data) {
      return data.goals.reduce(function (total, goal) { return total + goal.saved; }, 0);
    },
    eur: function (amount) { return amount.toFixed(2); },
    renderGoalCard: function () { return '<article class="goal-card">obiettivo</article>'; }
  };
  return { elements: elements, context: context };
}

test('goals empty state replaces goal cards only when there are no goals', function () {
  var renderGoals = extractFunction(appSource, '  function renderGoalsTab() {', '\n  function clearGoalFormErrors()');
  var empty = createGoalsHarness([]);
  vm.runInNewContext('(' + renderGoals + ')', empty.context)();
  assert.equal(empty.elements.goalsEmptyState.classList.contains('hidden'), false);
  assert.equal(empty.elements.addGoalBtn.classList.contains('hidden'), true);
  assert.equal(empty.elements.goalListSection.classList.contains('hidden'), true);
  assert.equal(empty.elements.goalsTotalSaved.textContent, '0.00');
  assert.equal(empty.elements.goalsUnallocated.textContent, '125.00');
  assert.equal(empty.elements.goalsList.innerHTML, '');
  assert.match(html, /data-add-goal class="[^"]*">Crea il primo obiettivo<\/button>/);

  var populated = createGoalsHarness([{ id: 1, status: 'active', saved: 40, target: 100 }]);
  vm.runInNewContext('(' + renderGoals + ')', populated.context)();
  assert.equal(populated.elements.goalsEmptyState.classList.contains('hidden'), true);
  assert.equal(populated.elements.addGoalBtn.classList.contains('hidden'), false);
  assert.equal(populated.elements.goalListSection.classList.contains('hidden'), false);
  assert.match(populated.elements.goalsList.innerHTML, /goal-card/);
});

test('financial schema, normalization, and backup/import/export code are unchanged', function () {
  var baseline = childProcess.execFileSync('git', ['show', 'HEAD:app.js'], {
    cwd: root,
    encoding: 'utf8'
  });
  [
    ['  function makeDefault() {', '\n  function normalizeGoal('],
    ['  function normalize(d) {', '\n  function loadData()'],
    ['  function validateBackupData(data) {', '\n  function openResetModal()']
  ].forEach(function (range) {
    assert.equal(
      extractFunction(appSource, range[0], range[1]),
      extractFunction(baseline, range[0], range[1]),
      range[0] + ' must remain unchanged'
    );
  });
});

test('the app has four sections plus settings, and no achievements', function () {
  var tabs = Array.from(html.matchAll(/data-tab="([^"]+)"/g)).map(function (match) { return match[1]; });
  assert.deepEqual(tabs, ['today', 'month', 'account', 'savings']);
  tabs.concat('settings').forEach(function (id) { assert.ok(html.includes('id="tab-' + id + '"'), id); });
  assert.match(html, /id="settingsBtn" aria-label="Impostazioni"/);
  assert.doesNotMatch(html, /achievement|[Tt]raguardi/);
  assert.doesNotMatch(html, /salaryDayInput|monthlyIncomeInput/);
});

test('spending trends start closed behind an accessible toggle', function () {
  assert.match(html, /id="spendingTrendToggle" data-disclosure-toggle aria-expanded="false" aria-controls="spendingTrendPanel"/);
  assert.match(html, /id="spendingTrendPanel" class="hidden/);
});
