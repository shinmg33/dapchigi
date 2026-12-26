'use strict';
// Compare the two real loaders before live corrections and display proofreading.
// No Firebase config, user profile, model invocation, or writes to the app.
const fs = require('node:fs');
const path = require('node:path');
const {isDeepStrictEqual, parseArgs} = require('node:util');
const {chromium} = require('playwright');

// Compare the resolved explanation, not whether it came from HTML or plain text.
// displayNo belongs to a view and is not a question identifier.
const fields = [
  'sid', 'no', 'section', 'source', 'year', 'examTags', 'pdfFile', 'sourceDocument', 'pdfPage',
  'stem', 'stemMissing', 'sharedCase', 'choices', 'choiceLabels', 'answer',
  'manualReview', 'flag', 'shortAnswer', 'answerText', 'answerResolution',
  'gradingVersion', 'equivalentGradingVersion', 'questionRevision',
  'originalQuestionText', 'originalAnswerText', 'priorReading', 'sourcePages',
  'sourceAnswerPages', 'images', 'images_a', 'choiceMedia', 'questionFigureRegions',
  'answerFigures', 'sourceTables', 'sourceTableImages', 'choiceMediaMissing', 'sourceCombined'
];

async function browserInputs(root) {
  const browser = await chromium.launch({channel:'chrome', headless:true});
  try {
    const page = await browser.newPage({serviceWorkers:'block'});
    const errors = [];
    page.on('pageerror', error => errors.push(error));
    const origin = 'http://127.0.0.1/';
    const scripts = ['question-bank.js', 'subject-groups.js', 'content-core.js', 'reviewed-bank.js', 'content-client.js'];
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url === origin) return route.fulfill({contentType:'text/html', body:'<!doctype html><meta charset="utf-8">'});
      const file = scripts.find(name => url === origin + name);
      if (!file) return route.abort();
      return route.fulfill({contentType:'application/javascript; charset=utf-8', path:path.join(root, file)});
    });
    await page.goto(origin);
    await page.addScriptTag({url:origin + scripts[0]});
    const imported = await page.evaluate(() => {
      const subjects = window.DAPCHIGI.subjects;
      const ids = subjects.flatMap(s => s.items.map(q => s.id + '~' + q.no));
      if (new Set(ids).size !== ids.length) throw Error('Duplicate imported question ID');
      if (!subjects.every(s=>s.compiledBankSchema===1)) throw Error('Nonstandard subject');
      return ids;
    });
    for (const name of scripts.slice(1)) await page.addScriptTag({url:origin + name});
    if (errors.length) throw errors[0];
    const ids = await page.evaluate(async () => {
      await window.SCHContent.ready;
      const originals = window.SCHContent.originals;
      const count = window.DAPCHIGI.subjects.reduce((n,s) => n + s.items.length, 0);
      if (!count || originals.size !== count) throw Error('Missing or duplicate restored question ID');
      return [...originals.keys()];
    });
    const rows = new Map();
    for (let i = 0; i < ids.length; i += 256) {
      const batch = await page.evaluate(async ({keys, fields}) => {
        const api = window.SCHContent;
        return JSON.stringify(await Promise.all(keys.map(async id => {
          const q = api.originals.get(id);
          const row = Object.fromEntries(fields.map(f => [f, q[f]]));
          // The review worker expands a missing crop to the source page.
          const src = window.DAPCHIGI.sourceDocuments?.[q.sourceDocument]?.pages?.[q.pdfPage - 1];
          if (!q.sourcePages?.length && src) row.sourcePages = [{src, page:q.pdfPage}];
          row.explanation = window.SCHContentCore.explanationOf(q);
          row.basis = await api.getHash(id);
          return [id, row];
        })));
      }, {keys:ids.slice(i, i + 256), fields});
      for (const [id, row] of JSON.parse(batch)) rows.set(id, row);
    }
    if (errors.length) throw errors[0];
    return {imported:new Set(imported), rows};
  } finally {
    await browser.close();
  }
}

async function audit(root) {
  const core = require(path.join(root, 'content-core.js'));
  const {imported, rows} = await browserInputs(root);
  const worker = require(path.join(root, 'tools/review-worker/start.cjs')).load();
  const differences = {};
  const affected = new Set();
  function mark(field, id) {
    affected.add(id);
    const entry = differences[field] ??= {count:0, examples:[]};
    entry.count++;
    if (entry.examples.length < 3) entry.examples.push(id);
  }
  for (const [id, row] of rows) {
    const q = worker.get(id);
    if (!q) { mark('missingInWorker', id); continue; }
    for (const field of fields) if (!isDeepStrictEqual(row[field], q[field])) mark(field, id);
    const text = core.explanationOf(q);
    if (row.explanation !== text) mark('explanation', id);
    if (row.basis !== await core.basis(q)) mark('basis', id);
  }
  for (const id of worker.keys()) if (!rows.has(id)) mark('missingInWeb', id);
  return {
    version:JSON.parse(fs.readFileSync(path.join(root, 'version.json'), 'utf8')).appVersion,
    imported:imported.size, web:rows.size, worker:worker.size, comparedFields:fields.length + 2,
    addedDuringLoad:[...rows.keys()].filter(id => !imported.has(id)).length,
    removedDuringLoad:[...imported].filter(id => !rows.has(id)).length,
    affected:affected.size, differences
  };
}

async function main() {
  const {values} = parseArgs({options:{
    root:{type:'string', default:path.resolve(__dirname, '..')},
    strict:{type:'boolean'}
  }});
  const result = await audit(path.resolve(values.root));
  console.log(JSON.stringify(result, null, 2));
  if (values.strict && (result.affected || result.addedDuringLoad || result.removedDuringLoad)) process.exitCode = 1;
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
