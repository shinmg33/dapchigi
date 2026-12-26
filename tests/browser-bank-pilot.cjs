'use strict';
// Run two tools/dev.py previews: --port 8783 --legacy-bank and --port 8784.
// DAPCHIGI_BASE_URL and DAPCHIGI_PILOT_URL override their loopback /dapchigi/ URLs.
// Install the repo's Playwright dependency and Chrome. Each run uses fresh browser contexts.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {readWebsite, fingerprintWebsite, run} = require('../tools/bank-build.cjs');

const root = path.resolve(__dirname, '..');
const reviewedText = JSON.parse(fs.readFileSync(path.join(root,'content/proofreading.json'),'utf8')).edits;
const legacyURL = process.env.DAPCHIGI_BASE_URL || 'http://127.0.0.1:8783/dapchigi/';
const pilotURL = process.env.DAPCHIGI_PILOT_URL || 'http://127.0.0.1:8784/dapchigi/';
const practice = {picked:[], ok:true, self:true, excludeWrong:true, wrongCount:1, attempts:3,
  lastAttemptAt:1750000000000, gradingVersion:'pm-78-written-v1'};
const seeded = {
  'dapchigi.progress.v1': {pm:{78:practice}},
  'dapchigi.bookmarks.v1': {pm:{78:true}},
  'dapchigi.highlights.v1': {pm:{78:[{zone:'revised-stem',start:0,end:2,color:'yellow'}],
    118:[{zone:'learner-stem',start:167,end:178,color:'yellow'}]}},
  'dapchigi.notes.v1': {pm:{78:'seeded study note'}},
  'dapchigi.ainotes.v1': {pm:{78:'seeded tutor note'}},
};

// Observe calls with the real modules loaded; execute their original methods unchanged.
function observeSourceCalls() {
  const stats = window.__bankSourceCalls = {sourceQuestion:{pm:0,other:0}, apply:{pm:0,other:0}};
  function observe(name, method) {
    const original = window[name];
    window[name] = {...original, [method](q,...args) {
      stats[method][q.sid === 'pm' ? 'pm' : 'other']++;
      return original[method](q,...args);
    }};
  }
  observe('SCHContentCore','sourceQuestion');
  observe('SCHReviewedBank','apply');
}

// Computed inside Chromium, including native DOMParser and the real basis used by
// Firestore edits. Transfer only digests, never the full 27 MB question payload.
async function snapshotWebsite() {
  const encoder = new TextEncoder();
  async function hash(value) {
    const json = JSON.stringify(value, (_, v) => !v || typeof v !== 'object' || Array.isArray(v) ? v :
      Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])));
    const bytes = await crypto.subtle.digest('SHA-256',encoder.encode(json));
    return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('');
  }
  const records = [];
  for (const subject of window.DAPCHIGI.subjects) {
    for (let i=0; i<subject.items.length; i+=128) {
      const rows = await Promise.all(subject.items.slice(i,i+128).map(async q => {
        const id = window.SCHContentCore.key(q.sid,q.no);
        const original = window.SCHContent.originals.get(id);
        return [id, await hash(original), await window.SCHContent.getHash(id),
          original.gradingVersion ?? null, original.equivalentGradingVersion ?? null];
      }));
      records.push(...rows);
    }
  }
  const views = await Promise.all(window.SCHSubjects.subjects.map(async s => ({
    id:s.id, count:s.items.length, orderSha256:await hash(s.items.map(q=>window.SCHContentCore.key(q.sid,q.no))),
  })));
  return {records, views, compiled:window.DAPCHIGI.subjects.every(s=>s.compiledBankSchema === 1),
    stats:window.__bankSourceCalls};
}

async function checkPreview(browser, base, compiled, expected, pmCount) {
  const context = await browser.newContext({viewport:{width:900,height:900}, serviceWorkers:'block'});
  try {
    const page = await context.newPage();
    const errors = [], forbidden = [];
    page.setDefaultTimeout(20000);
    page.on('pageerror', e=>{errors.push(e.message);console.error('Preview page error:',e.stack);});
    page.on('requestfailed', r=>{ if(r.resourceType()==='script')console.error('Script load failed',r.url(),r.failure()); });
    page.on('request', request => {
      const route = decodeURIComponent(new URL(request.url()).pathname);
      if (/\.pdf$/i.test(route) || /\/(?:bank|content\/intake)\//.test(route)) forbidden.push(route);
    });
    await page.route('**/cloud-config.js*', route => route.fulfill({contentType:'text/javascript',body:'window.DAPCHIGI_CLOUD = null;'}));
    await page.route('**/content-client.js', async route => {
      const response = await route.fetch();
      assert.equal(response.status(),200);
      await route.fulfill({contentType:'text/javascript', body:'('+observeSourceCalls.toString()+')();\n'+await response.text()});
    });
    // Exercise every approved edit through the real card/reading/math renderers
    // without navigating to hundreds of documents or changing study data.
    await page.route('**/app.js', async route => {
      const response = await route.fetch();
      const source = await response.text();
      const anchor = '  function rerenderCard(item) {';
      assert.equal(source.split(anchor).length,2);
      await route.fulfill({contentType:'text/javascript',body:source.replace(anchor,`
      window.__proofreadCard = item => {
        const view = prefs.view;
        prefs.view = 'all';
        peeked.add(itemKey(item));
        try { return renderCard(item); } finally { peeked.delete(itemKey(item)); prefs.view = view; }
      };
`+anchor)});
    });
    await context.addInitScript(seed => {
      if (sessionStorage.getItem('sch-pilot-test-seeded')) return;
      for (const [key,value] of Object.entries(seed)) localStorage.setItem(key, JSON.stringify(value));
      sessionStorage.setItem('sch-pilot-test-seeded','yes');
    },seeded);
    const open = async (sid,no) => {
      const dest = new URL(base);
      dest.search = new URLSearchParams({subject:sid,question:no,view:'single',filter:'all',year:''});
      await page.goto(dest.href,{waitUntil:'domcontentloaded'});
      const card = page.locator('.card[data-sid="'+sid+'"][data-no="'+no+'"]');
      await card.waitFor();
      return card;
    };
    const pm78 = await open('pm','78');
    const snapshot = await page.evaluate(snapshotWebsite);
    assert.equal(snapshot.compiled,compiled);
    assert.equal(snapshot.records.length,expected.count);
    snapshot.records.forEach((row,i)=>assert.deepEqual(row,expected.records[i],row[0]));
    assert.deepEqual(snapshot.views,expected.views);
    for (const method of ['sourceQuestion','apply']) {
      assert.equal(snapshot.stats[method].pm,compiled ? 0 : pmCount,method);
      assert.equal(snapshot.stats[method].other,compiled ? 0 : expected.count-pmCount,method);
    }
    assert.equal(await pm78.locator('.choices .choice').count(),0);
    assert.equal(await pm78.locator('.bookmark-btn').getAttribute('aria-pressed'),'true');
    assert.equal(await pm78.locator('[data-hl-zone="revised-stem"] mark').first().textContent(),'흡연');
    assert.equal(await pm78.locator('[data-notebook="exclude"]').getAttribute('aria-pressed'),'true');
    const pm118 = await open('pm','118');
    assert.match(await pm118.locator('.stem-zone').textContent(), /secondary attack rate/);
    assert.equal(await pm118.locator('.stem-zone mark').textContent(),'attack rate');
    assert.equal(await pm118.locator('.stem-zone').getAttribute('data-hl-zone'),'learner-stem');
    assert.equal(await page.evaluate(()=>SCHContent.originals.get('pm~118').stem.includes('seconary')),true);
    const unapplied = await page.evaluate(edits=>{
      const counts = new Map();
      for (const e of edits) counts.set(e.id,(counts.get(e.id) || 0)+1);
      const missing = [];
      for (const [id, expected] of counts) {
        const card = window.__proofreadCard(SCHContent.questions.get(id));
        const total = [...card.querySelectorAll('[data-hl-zone]')].reduce((n,z)=>n+(z.proofreadRanges?.length || 0),0);
        if (total !== expected) missing.push(id+' '+total+'/'+expected);
      }
      return missing;
    },reviewedText);
    assert.deepEqual(unapplied,[]);
    const ns10 = await open('ns','10');
    assert.match(await ns10.locator('.stem-zone').textContent(), /감소됐고/);
    assert.doesNotMatch(await ns10.locator('.stem-zone').textContent(), /감소됬고/);
    const split = await open('pm','928-1');
    assert.equal(await split.locator('.choices .choice').count(),5);
    const beforeGrading = await page.evaluate(keys=>Object.fromEntries(keys.map(k=>[k,JSON.parse(localStorage.getItem(k))])),Object.keys(seeded));
    assert.deepEqual(beforeGrading,seeded);
    const ob = await open('ob','461');
    const choices = ob.locator('.choices .choice');
    assert.deepEqual(await choices.locator('.num').allTextContents(),['가','나','다','라']);
    assert.equal(await ob.locator('.source-diagram,.answer-line').count(),0);
    await choices.nth(2).click();
    await choices.first().click();
    await ob.locator('.letter-submit').click();
    await page.locator('#q461.done-ok').waitFor();
    assert.equal(await ob.locator('.answer-line').textContent(),'정답: 가, 다');
    const diagram = ob.locator('.source-diagram img').first();
    await diagram.scrollIntoViewIfNeeded();
    await diagram.evaluate(img => img.decode());
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')).pm),seeded['dapchigi.progress.v1'].pm);
    assert.deepEqual(forbidden,[]);
    assert.deepEqual(errors,[]);
  } finally {
    await context.close();
  }
}

async function main() {
  for (const url of [legacyURL,pilotURL]) assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(url).hostname),'Use an isolated local preview');
  assert.notEqual(legacyURL,pilotURL);
  await run('check',root,root);
  const expected = await fingerprintWebsite(readWebsite(root));
  const pmCount = JSON.parse(fs.readFileSync(path.join(root,'bank/pm.json'),'utf8')).items.length;
  const browser = await chromium.launch({channel:'chrome',headless:true});
  try {
    const frozen = readWebsite(root,{legacy:true});
    await checkPreview(browser,legacyURL,false,await fingerprintWebsite(frozen),
      frozen.subjects.find(s=>s.id==='pm').items.length);
    await checkPreview(browser,pilotURL,true,expected,pmCount);
    console.log('Chrome verified both previews:',expected.count,'question records, correction bases, view order and seeded study data;',pmCount,'PM rows. No legacy repair calls in the standard app.');
  } finally {
    await browser.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
