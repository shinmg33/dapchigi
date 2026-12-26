'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../content-core.js');
const {load} = require('../tools/review-worker/start.cjs');
const {readWebsite, fingerprintWebsite, digest} = require('../tools/bank-build.cjs');

const root = path.resolve(__dirname, '..');
const pm = JSON.parse(fs.readFileSync(path.join(root, 'bank/pm.json'), 'utf8'));

test('web client consuming the compiled PM subject has identical records, correction bases and display order', async () => {
  const legacy = readWebsite(root);
  const pilot = readWebsite(root, {compiledPm: pm});
  assert.equal(legacy.subjects.find(s => s.id === 'pm').compiledBankSchema, undefined);
  assert.equal(pilot.subjects.find(s => s.id === 'pm').compiledBankSchema, 1);
  const expected = await fingerprintWebsite(legacy);
  const actual = await fingerprintWebsite(pilot);
  assert.deepEqual(actual.records, expected.records);
  assert.deepEqual(actual.views, expected.views);
  assert.deepEqual(actual.sources, expected.sources);
  assert.equal(actual.count, actual.records.length);
});

test('headless worker and learner use the same PM IDs, grading, text and correction bases', async () => {
  const website = readWebsite(root, {compiledPm: pm});
  const rawWorker = load();
  const compiledWorker = load(pm);
  assert.deepEqual([...compiledWorker.keys()], [...rawWorker.keys()]);
  const browserSectionUpdates = [];
  for (const [id, current] of compiledWorker) {
    const previous = rawWorker.get(id);
    if (current.sid !== 'pm') {
      assert.equal(digest(current), digest(previous), id);
      continue;
    }
    const displayed = website.content.originals.get(id);
    assert.ok(displayed, id);
    // Older headless loading did not run subject-groups.js, which corrects the
    // final five headings of the preventive medicine export. The pilot does.
    if (current.section !== previous.section) {
      assert.equal(previous.section, '치료순응도', id);
      assert.ok(Number(current.no) >= 498 && Number(current.no) <= 558, id);
      assert.equal(current.section, displayed.section, id);
      browserSectionUpdates.push(id);
    }
    assert.equal(digest(current), digest({...previous, section:current.section}), id);
    assert.deepEqual(current.answer, Array.from(displayed.answer), id);
    assert.deepEqual(current.choices, Array.from(displayed.choices), id);
    assert.equal(current.gradingVersion, displayed.gradingVersion, id);
    assert.equal(current.equivalentGradingVersion, displayed.equivalentGradingVersion, id);
    assert.equal(await C.basis(current), await website.content.getHash(id), id);
  }
  assert.equal(browserSectionUpdates.length, 54);
  assert.equal(compiledWorker.get('pm~78').shortAnswer, true);
  assert.deepEqual(compiledWorker.get('pm~928-1').choices, Array.from(website.content.originals.get('pm~928-1').choices));
  assert.deepEqual(compiledWorker.get('ob~461').answer,[1,3]);
});
