'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const snapshot = require('../bank/baseline-v2.5.4.json');
const old = new Set(snapshot.records.map(([id]) => id));
const admitted = new Set();
const dir = path.resolve(__dirname,'../content/intake');
for (const name of fs.existsSync(dir) ? fs.readdirSync(dir).filter(name => name.endsWith('.json')) : []) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
  for (const q of manifest.items) {
    const id = manifest.sid + '~' + q.no;
    assert.ok(!old.has(id) && !admitted.has(id),'Reused admission ID ' + id);
    admitted.add(id);
  }
}

const extra = path.resolve(__dirname, '../content/additions');
for (const name of fs.existsSync(extra) ? fs.readdirSync(extra).filter(n=>n.endsWith('.json')) : []) {
  const id = name.slice(0,-5);
  assert.ok(!old.has(id) && !admitted.has(id), 'Reused addition ID ' + id);
  admitted.add(id);
}

function historical(question) {
  const id = typeof question === 'string' ? question : question.sid + '~' + question.no;
  if (old.has(id)) return true;
  assert.ok(admitted.has(id),'Unexpected question ID ' + id);
  return false;
}

function assertActiveIds(ids) {
  const seen = new Set();
  for (const id of ids) {
    historical(id);
    assert.ok(!seen.has(id),'Repeated question ID ' + id);
    seen.add(id);
  }
  assert.equal(old.size,9662);
  for (const id of [...old,...admitted]) assert.ok(seen.has(id),'Missing question ID ' + id);
}
module.exports = {historical, assertActiveIds};
