'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash, randomUUID, webcrypto } = require('node:crypto');
const { gzipSync } = require('node:zlib');

const release = '2.5.4';
const commit = 'cedbdc690bcc5295bc282d7e610e3c77fea4cdcf';
const baselineName = 'baseline-v2.5.4.json';
const baselineCount = 9662;
const baselineHash = 'c57da8d39edaf2c89d24106258a502dfaeb9f40d607c33aa8c86111d0c125b48';
// Git blob IDs from the deployed reference. Accept Git's Windows CRLF checkout.
const pinned = {
  'version.json': '8b1f2bba48f379d2e9dbf7f95ddd319b148d3adf',
  'data.js': '6e6771ae703d651e6f0592ebe0b37da95e6e804b',
  'subject-groups.js': '4783187175591b900773978da0c709b662c0cbcf',
  'content-core.js': 'c57bbf0cee0ff6980dbc1869631196924f5859a2',
  'reviewed-bank.js': '37db18fedd1fd881f071c3039709a832aa4012a1',
  'content-client.js': '73f6b0bc50f22733b0c861c648e01e2ca1d2c5a5',
};
function verifyOrigin(root) {
  for (const [name, expected] of Object.entries(pinned)) {
    const bytes = fs.readFileSync(path.join(root, name), 'utf8').replace(/\r\n/g, '\n');
    const header = 'blob ' + Buffer.byteLength(bytes) + '\0';
    if (createHash('sha1').update(header).update(bytes).digest('hex') !== expected) {
      throw Error('Historical freeze requires the file from ' + commit + ': ' + name);
    }
  }
}

// One v2.5.4 repair reads textContent from two adjacent, plain-text elements.
// A browser joins their text without a separator. Do not guess at HTML5 parsing
// for future imports; those should provide an explicit explanation field.
class SourceDOMParser {
  parseFromString(html, mime) {
    const parts = /^<p class="source-label">([^<&]*)<\/p><div class="source-explanation">([^<&]*)<\/div>$/u.exec(html);
    if (mime !== 'text/html' || !parts || html.includes('\u0000')) {
      throw Error('Unsupported source markup in a DOM-dependent restoration. Supply verified plain text.');
    }
    return {body: {textContent: (parts[1] + parts[2]).replace(/\r\n?/g, '\n')}};
  }
}

function readWebsite(root, {compiledPm, legacy = false} = {}) {
  const page = vm.createContext({
    structuredClone, TextEncoder, crypto: webcrypto, DOMParser: SourceDOMParser,
    localStorage: {getItem: () => null}, CustomEvent, dispatchEvent: () => true,
  });
  page.window = page;
  const input = legacy || compiledPm ? 'data.js' : 'question-bank.js';
  for (const name of [input, 'subject-groups.js', 'content-core.js', 'reviewed-bank.js', 'content-client.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, name), 'utf8'), page, {filename: name});
    if (name === 'data.js' && compiledPm) {
      if (compiledPm.schemaVersion !== 1 || compiledPm.subjectId !== 'pm' || !Array.isArray(compiledPm.items)) {
        throw Error('Invalid compiled preventive medicine artifact');
      }
      const subject = page.DAPCHIGI.subjects.find(s => s.id === 'pm');
      subject.items = structuredClone(compiledPm.items);
      subject.compiledBankSchema = 1;
    }
  }
  return {
    subjects: page.DAPCHIGI.subjects,
    views: Array.from(page.SCHSubjects.subjects, s => ({id: s.id, ids: Array.from(s.items, q => page.SCHContentCore.key(q.sid, q.no))})),
    sourceDocuments: page.DAPCHIGI.sourceDocuments,
    content: page.SCHContent,
  };
}

// Field ordering in an object is immaterial to content equality. Array order,
// scalar types and strings are exact (including whitespace and highlight anchors).
function canonicalJson(value) {
  return JSON.stringify(value, (_, field) => {
    if (field === undefined || typeof field === 'function' || typeof field === 'symbol' ||
        (typeof field === 'number' && !Number.isFinite(field))) {
      throw Error('Question field cannot be represented losslessly in JSON');
    }
    if (!field || typeof field !== 'object' || Array.isArray(field)) return field;
    return Object.fromEntries(Object.keys(field).sort().map(key => [key, field[key]]));
  });
}
const digest = value => createHash('sha256').update(canonicalJson(value)).digest('hex');

async function fingerprintWebsite(bank) {
  const records = [];
  const seen = new Set();
  for (const subject of bank.subjects) {
    const rows = await Promise.all(Array.from(subject.items, async q => {
      const id = subject.id + '~' + q.no;
      if (q.sid !== subject.id || seen.has(id) || bank.content.questions.get(id) !== q) {
        throw Error('Duplicate or inconsistent website question: ' + id);
      }
      seen.add(id);
      return [id, digest(q), await bank.content.getHash(id), q.gradingVersion ?? null, q.equivalentGradingVersion ?? null];
    }));
    records.push(...rows);
  }
  if (records.length !== bank.content.questions.size) throw Error('Unreachable question in website index');
  const sources = Object.fromEntries(Object.entries(bank.sourceDocuments).map(([id, doc]) => [id, digest(doc)]));
  return {
    schemaVersion: 1, release, sourceCommit: commit, count: records.length,
    columns: ['id', 'contentSha256', 'correctionBasis', 'gradingVersion', 'equivalentGradingVersion'],
    records, sources, views: bank.views.map(v => ({id: v.id, count: v.ids.length, orderSha256: digest(v.ids)})),
  };
}
function compileSubject(bank, sid) {
  const subject = bank.subjects.find(s => s.id === sid);
  if (!subject) throw Error('Unknown subject: ' + sid);
  return {schemaVersion: 1, subjectId: sid, items: subject.items};
}

function verifyHistorical(expected, current, views, admitted, revised = new Set()) {
  const historical = new Set(expected.records.map(r => r[0]));
  const extras = new Set();
  let i = 0;
  for (const row of current.records) {
    if (!historical.has(row[0])) {
      if (!admitted.has(row[0])) throw Error('Unadmitted addition: ' + row[0]);
      extras.add(row[0]);
      continue;
    }
    const old = expected.records[i++];
    if (old[0] !== row[0]) throw Error('Historical ID order changed or ID missing: ' + old[0] + ' / ' + row[0]);
    if (revised.has(row[0])) {
      if (old[2] !== row[2]) throw Error('Historical correction basis changed: ' + row[0]);
      continue;
    }
    const field = old.findIndex((value, index) => value !== row[index]);
    if (field >= 0) throw Error('Historical ' + expected.columns[field] + ' changed: ' + row[0]);
  }
  if (i !== expected.records.length) throw Error('Missing historical ID: ' + expected.records[i][0]);
  for (const id of admitted) {
    if (!extras.has(id)) throw Error('Admitted ID missing from additions or collides with historical ID: ' + id);
  }
  for (const [id, hash] of Object.entries(expected.sources)) {
    if (current.sources[id] !== hash) throw Error('Historical document changed or missing: ' + id);
  }
  const oldViews = new Map(expected.views.map(view => [view.id, view]));
  const historicalViews = views.filter(v => oldViews.has(v.id));
  if (historicalViews.length !== oldViews.size) throw Error('Historical subject view missing');
  historicalViews.forEach((v, index) => {
    const old = expected.views[index];
    const ids = v.ids.filter(id => historical.has(id));
    if (old.id !== v.id || old.count !== ids.length || digest(ids) !== old.orderSha256) {
      throw Error('Historical subject order or membership changed: ' + v.id);
    }
  });
  return extras.size;
}

function admittedIds(root) {
  const dir = path.join(root, 'content', 'intake');
  const extra = path.join(root, 'content', 'additions');
  const ids = new Set(fs.existsSync(extra) ? fs.readdirSync(extra).filter(n=>n.endsWith('.json')).map(n=>n.slice(0,-5)) : []);
  if (!fs.existsSync(dir)) return ids;
  for (const name of fs.readdirSync(dir).filter(name => name.endsWith('.json')).sort()) {
    const entry = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    if (typeof entry.sid !== 'string' || !Array.isArray(entry.items)) throw Error('Malformed intake manifest: ' + name);
    for (const item of entry.items) {
      if (item.no == null || String(item.no).length === 0) throw Error('Missing admitted question number: ' + name);
      const id = entry.sid + '~' + item.no;
      if (ids.has(id)) throw Error('Duplicate admitted ID: ' + id);
      ids.add(id);
    }
  }
  return ids;
}

// Give each question one line in Git so reviewers can identify affected IDs.
function printSnapshot(snap) {
  const {records, ...header} = snap;
  return JSON.stringify(header).slice(0,-1) + ',"records":[\n' + records.map(r => JSON.stringify(r)).join(',\n') + '\n]}\n';
}
function printSubject(subject) {
  return '{"schemaVersion":1,"subjectId":' + JSON.stringify(subject.subjectId) + ',"items":[\n' +
    Array.from(subject.items, q => JSON.stringify(q)).join(',\n') + '\n]}\n';
}
function assertPin(snapshot) {
  if (snapshot.count !== baselineCount || digest(snapshot) !== baselineHash) throw Error('Historical baseline digest mismatch');
}
function saveAtomic(file, data) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, data, {flag: 'wx'});
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, {force: true});
  }
}
function saveBaseline(file, snapshot) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, printSnapshot(snapshot), {flag: 'wx'});
    // Install a complete immutable file exclusively, including when two freezes overlap.
    try { fs.linkSync(temp, file); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      assertPin(JSON.parse(fs.readFileSync(file, 'utf8')));
    }
  } finally {
    fs.rmSync(temp, {force: true});
  }
}
async function run(action, source, output) {
  if (action === 'compile') throw Error('Use python tools/prepare_bank.py --write for the complete bank');
  if (!['freeze','check','export'].includes(action)) {
    throw Error('Usage: node tools/bank-build.cjs freeze|check|export [--source DIR] [--output DIR]');
  }
  if (action === 'freeze' || action === 'export') verifyOrigin(source);
  const bank = readWebsite(source, {legacy:action === 'freeze' || action === 'export'});
  const current = await fingerprintWebsite(bank);
  const pm = compileSubject(bank, 'pm');
  const dir = path.join(output, 'bank');
  const snapshotFile = path.join(dir, baselineName);
  const pmFile = path.join(dir, 'pm.json');
  let additions = 0;
  if (action === 'freeze' || action === 'export') {
    assertPin(current);
    fs.mkdirSync(dir, {recursive: true});
    if (action === 'export') {
      // Lossless regeneration of the release, including source metadata and view
      // order. Not a web asset. Only approved app JSON is read; no raw PDFs.
      const archive = {schemaVersion: 1, sourceCommit: commit, subjects: bank.subjects,
        views: bank.views, sourceDocuments: bank.sourceDocuments};
      saveAtomic(path.join(dir, 'restored-v2.5.4.full.json.gz'), gzipSync(JSON.stringify(archive)));
    } else {
      saveBaseline(snapshotFile, current);
      saveAtomic(pmFile, printSubject(pm));
    }
  } else {
    const expected = JSON.parse(fs.readFileSync(snapshotFile, 'utf8'));
    assertPin(expected);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    const revised = new Set(Object.keys(manifest.revisions));
    for (const id of revised) {
      if (!bank.content.originals.has(id) || !fs.existsSync(path.join(source, 'content/revisions', id, '0001.json')))
        throw Error('Unknown revision ' + id);
    }
    additions = verifyHistorical(expected, current, bank.views, admittedIds(source), revised);
    const load = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    const sha = value => createHash('sha256').update(value).digest('hex');
    const sources = load(path.join(dir, 'sources.json'));
    if (manifest.schemaVersion !== 1 || manifest.count !== current.count ||
        manifest.subjects.length !== bank.subjects.length ||
        sha(load(path.join(source, 'question-bank.js'))) !== manifest.bundleSha256 ||
        sha(sources) !== manifest.sourcesSha256 || digest(JSON.parse(sources)) !== digest(bank.sourceDocuments))
      throw Error('Standard question bank manifest mismatch');
    for (const [i, subject] of bank.subjects.entries()) {
      const meta = manifest.subjects[i], file = load(path.join(dir, subject.id + '.json'));
      if (subject.compiledBankSchema !== 1 || meta.id !== subject.id || meta.count !== subject.items.length ||
          meta.sha256 !== sha(file) || digest(JSON.parse(file)) !== digest(compileSubject(bank, subject.id)))
        throw Error('Compiled subject differs: ' + subject.id);
    }
  }
  return {historical: baselineCount, additions, total: current.count, subjects:bank.subjects.length, views:bank.views.length, preventiveMedicine: pm.items.length};
}
if (require.main === module) {
  const [action, ...args] = process.argv.slice(2);
  let source = path.resolve(__dirname, '..'), output;
  try {
    for (let i = 0; i < args.length; i += 2) {
      const value = args[i + 1];
      if (!value || value.startsWith('--')) throw Error('Missing argument for ' + args[i]);
      if (args[i] === '--source') source = path.resolve(value);
      else if (args[i] === '--output') output = path.resolve(value);
      else throw Error('Unknown option: ' + args[i]);
    }
    run(action, source, output || source).then(summary => console.log(JSON.stringify(summary))).catch(error => {
      console.error(error.message); process.exitCode = 1;
    });
  } catch (error) {
    console.error(error.message); process.exitCode = 1;
  }
}
module.exports = {readWebsite, fingerprintWebsite, compileSubject, verifyHistorical, digest, run, SourceDOMParser};
