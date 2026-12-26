'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const C = require('../content-core.js');
const {load} = require('../tools/review-worker/start.cjs');
const {readWebsite, fingerprintWebsite, digest} = require('../tools/bank-build.cjs');
const baseline = require('../bank/baseline-v2.5.4.json');
const manifest = require('../bank/manifest.json');
const {assertActiveIds} = require('./bank-cohort.cjs');
const root = path.resolve(__dirname, '..');

test('the historical loader still reproduces the frozen website and source map', async () => {
  const legacy = readWebsite(root,{legacy:true});
  const frozen = await fingerprintWebsite(legacy);
  assert.deepEqual(frozen.records, baseline.records);
  assert.deepEqual(frozen.views, baseline.views);
  assert.deepEqual(frozen.sources, baseline.sources);
});

test('every compiled subject reaches the learner and worker without another repair pass', async () => {
  const website = readWebsite(root), bank = load();
  assert.equal(website.subjects.length, 23);
  assert.equal(website.views.length, 20);
  assert.ok(website.subjects.every(s => s.compiledBankSchema === 1));
  assert.equal(manifest.count, bank.size);
  assertActiveIds(bank.keys());
  assert.deepEqual([...bank.keys()], [...website.content.originals.keys()]);
  for (const [id, q] of bank) {
    const original = website.content.originals.get(id);
    assert.equal(await C.basis(q), await website.content.getHash(id), id);
    const expected = {...original};
    const src = website.sourceDocuments[original.sourceDocument]?.pages[original.pdfPage-1];
    if (!expected.sourcePages?.length && src) expected.sourcePages = [{src, page:original.pdfPage}];
    // Worker materializes HTML-only text. Native DOM parity is checked in Chrome.
    if (original.bodyHtml && !C.explanationOf(original)) {
      assert.ok(C.explanationOf(q), id);
      expected.learnerExplanation = q.learnerExplanation;
    }
    assert.equal(digest(q), digest(expected), id);
  }
  assert.notEqual(bank.get('pm~498').section, '치료순응도');
  assert.equal(C.explanationOf(bank.get('an~pdf-0233')), C.explanationOf(website.content.originals.get('an~pdf-0233')));
  assert.equal(bank.get('pm~78').shortAnswer,true);
  assert.deepEqual(bank.get('ob~461').answer,[1,3]);
});
