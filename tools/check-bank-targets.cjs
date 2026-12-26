'use strict';
// Check the generated rule as written and the offline view counts against the
// restored website, including IDs that are absent from the original data.js.
const fs = require('node:fs');
const path = require('node:path');
const { readWebsite } = require('./bank-build.cjs');

function allowedQuestion(rules) {
  const expression = /function realQuestion\(key\) \{ return ([^;]+); \}/.exec(rules);
  if (!expression) throw Error('Missing question permission list');
  const literals = new Set(), patterns = [];
  for (const clause of expression[1].split(/\s*\|\|\s*/)) {
    const literal = /^key=='([\w~-]+)'$/.exec(clause);
    const list = /^key in \[('[\w~-]+'(?:,\s*'[\w~-]+')*)\]$/.exec(clause);
    const pattern = /^key\.matches\('(\^[^']+\$)'\)$/.exec(clause);
    if (literal) literals.add(literal[1]);
    else if (list) for (const item of list[1].matchAll(/'([\w~-]+)'/g)) literals.add(item[1]);
    else if (pattern) patterns.push(new RegExp(pattern[1]));
    else throw Error('Unrecognized generated question permission clause: ' + clause);
  }
  return key => literals.has(key) || patterns.some(regex => regex.test(key));
}

function verify(root) {
  const bank = readWebsite(root);
  const allowed = allowedQuestion(fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8'));
  for (const key of bank.content.questions.keys()) {
    if (!allowed(key)) throw Error('Firestore rule omits ' + key);
    for (const suffix of ['-0','-1','0','9','-unknown']) {
      const other = key + suffix;
      if (!bank.content.questions.has(other) && allowed(other)) throw Error('Unexpected question ID: ' + other);
    }
  }
  const source = fs.readFileSync(path.join(root, 'offline-data.js'), 'utf8').trim();
  const offline = JSON.parse(source.slice('globalThis.DAPCHIGI_OFFLINE = '.length, -1));
  for (const view of bank.views) {
    if (offline.subjects[view.id]?.count !== view.ids.length)
      throw Error('Offline count differs for ' + view.id);
  }
  console.log(bank.content.questions.size + ' allowed question IDs; ' + bank.views.length + ' offline views match');
}

if (require.main === module) verify(path.resolve(__dirname, '..'));
module.exports = { allowedQuestion, verify };
