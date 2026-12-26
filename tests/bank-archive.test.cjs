'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {gunzipSync} = require('node:zlib');
const {digest} = require('../tools/bank-build.cjs');

test('the full historical archive reproduces every recorded question, source and study view', () => {
  const dir = path.resolve(__dirname, '../bank');
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'baseline-v2.5.4.json')));
  const full = JSON.parse(gunzipSync(fs.readFileSync(path.join(dir, 'restored-v2.5.4.full.json.gz'))));
  assert.equal(full.sourceCommit, manifest.sourceCommit);
  const indexed = full.subjects.flatMap(subject => subject.items.map(q => [subject.id + '~' + q.no, digest(q)]));
  assert.deepEqual(indexed, manifest.records.map(([id, sha]) => [id, sha]));
  assert.equal(indexed.length, 9662);
  assert.deepEqual(full.views.map(v => [v.id, v.ids.length, digest(v.ids)]),
    manifest.views.map(v => [v.id, v.count, v.orderSha256]));
  assert.deepEqual(Object.fromEntries(Object.entries(full.sourceDocuments).map(([id, doc]) => [id,digest(doc)])),
    manifest.sources);
});
