'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {SourceDOMParser, digest, verifyHistorical, run} = require('../tools/bank-build.cjs');

const columns = ['id', 'contentSha256', 'correctionBasis', 'gradingVersion', 'equivalentGradingVersion'];
const records = [['pm~78', 'first', 'basis1', 'v1', null], ['pm~928-1', 'second', 'basis2', null, null]];
const oldKeys = records.map(r => r[0]);
const old = {columns, records, sources: {original:'source-hash'},
  views: [{id:'pm', count:2, orderSha256:digest(oldKeys)}]};
const view = ids => [{id:'pm', ids}];

test('JSON content preserves array order and scalar types without depending on field insertion order', () => {
  assert.equal(digest({stem:'A', choices:['1','2']}),digest({choices:['1','2'], stem:'A'}));
  assert.notEqual(digest(['1','2']), digest(['2','1']));
  assert.notEqual(digest(1), digest('1'));
});

test('the legacy browser restoration joins element text exactly and rejects unsupported markup', () => {
  const parser = new SourceDOMParser();
  const html = '<p class="source-label">A</p><div class="source-explanation">B\r\nC</div>';
  assert.equal(parser.parseFromString(html,'text/html').body.textContent, 'AB\nC');
  assert.throws(() => parser.parseFromString(html.replace('>B','>&amp;B'),'text/html'), /Unsupported/);
});

test('admitted additions can be interleaved while all historical IDs and their view order remain locked', () => {
  const newId = 'pm~new-1';
  const current = {...old, records: [records[0], [newId,'new','basis3',null,null], records[1]]};
  const views = view(['pm~78', newId, 'pm~928-1']);
  assert.equal(verifyHistorical(old,current,views,new Set([newId])), 1);
  assert.throws(() => verifyHistorical(old,current,views,new Set()), /Unadmitted/);
  assert.throws(() => verifyHistorical(old,old,view(oldKeys),new Set([newId])), /missing from additions/);
  assert.throws(() => verifyHistorical(old,old,view(oldKeys),new Set(['pm~78'])), /collides/);
  assert.throws(() => verifyHistorical(old,current,view([oldKeys[1],newId,oldKeys[0]]),new Set([newId])), /membership/);
});

test('deletion, reassignment, old grading drift, correction-basis drift and source drift are diagnosed', () => {
  assert.throws(() => verifyHistorical(old,{...old, records:[records[0]]},view(oldKeys),new Set()), /Missing historical ID/);
  assert.throws(() => verifyHistorical(old,{...old, records:records.slice().reverse()},view(oldKeys),new Set()), /ID order/);
  for (const i of [1,2,3,4]) {
    const altered = records.map(r => r.slice());
    altered[0][i] = 'changed';
    assert.throws(() => verifyHistorical(old,{...old, records:altered},view(oldKeys),new Set()), new RegExp(columns[i]));
  }
  assert.throws(() => verifyHistorical(old,{...old, sources:{}},view(oldKeys),new Set()), /document/);
});

test('a recorded revision allows only its own content to change and keeps the original correction basis', () => {
  const revised = new Set(['pm~78']);
  const changed = records.map(row => row.slice());
  changed[0][1] = 'corrected';
  changed[0][3] = 'v2';
  const verify = () => verifyHistorical(old, {...old, records:changed}, view(oldKeys), new Set(), revised);
  assert.equal(verify(), 0);
  changed[1][1] = 'unrelated';
  assert.throws(verify, /contentSha256/);
  changed[1][1] = records[1][1];
  changed[0][2] = 'overwritten';
  assert.throws(verify, /correction basis/);
});

test('the manifest and compiled subjects match every active question', async () => {
  const root = path.resolve(__dirname, '..');
  const summary = await run('check',root,root);
  assert.equal(summary.historical, 9662);
  assert.equal(summary.subjects, 23);
  assert.equal(summary.views, 20);
  assert.ok(summary.preventiveMedicine >= 1043);
  assert.equal(summary.total,summary.historical + summary.additions);
});
