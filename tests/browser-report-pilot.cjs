// Run the preview in replay mode only, with an isolated browser and loopback-only requests.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const path = require('node:path');
const {chromium} = require('playwright');
const sample = require('../tools/report-pilot-example.json');

async function checkLayout(page, widths) {
  for (const width of widths) {
    await page.setViewportSize({width, height:width === 320 ? 568 : 844});
    const overflow = await page.evaluate(() => {
      const nodes = document.querySelectorAll('#topbar, #topbar .compact-row, #pilotChip, #pilotChip strong, #pilotDetail[open]');
      return [...nodes].filter(el => {
        const box = el.getBoundingClientRect();
        return box.left < -1 || box.right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1;
      }).map(el => el.id || el.className || el.tagName);
    });
    assert.deepEqual(overflow, [], 'Horizontal overflow at ' + width + 'px: ' + overflow.join(', '));
  }
}

async function test(browser, url) {
  const page = await browser.newPage({viewport:{width:390,height:844}, reducedMotion:'reduce',
    colorScheme:'light', serviceWorkers:'block'});
  page.setDefaultTimeout(12000);
  const errors = [], posts = [];
  let interrupt = false;
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const request = route.request();
    const target = new URL(request.url());
    if (target.origin !== url.origin) {
      errors.push('External request: ' + target.origin);
      return route.abort();
    }
    if (request.method() === 'POST') posts.push(target.pathname);
    if (interrupt && target.pathname === '/_report/state') {
      interrupt = false;
      return route.abort();
    }
    return route.continue();
  });
  const chip = page.locator('#pilotChip'), panel = page.locator('#pilotDetail');
  const stage = async (id, text) => {
    await page.locator('#pilotChip[data-stage="' + id + '"]').waitFor();
    assert.equal(await chip.locator('strong').textContent(), text);
    assert.ok((await page.locator('.rp-announcement').textContent()).includes(text));
  };
  await page.goto(url.href);
  await stage('ready','가상 제보 체험');
  assert.ok(!await page.evaluate(() => window.DAPCHIGI_CLOUD));
  await page.locator('article[data-sid="ob"][data-no="115"] .report-question').click();
  await panel.waitFor();
  assert.match(await page.locator('#rpMessage').textContent(), /late deceleraion/);
  assert.equal(await panel.locator('.rp-track').isVisible(), false);
  await page.keyboard.press('Escape');
  await page.locator('.report-question:focus').waitFor();
  await chip.press('Enter');
  await page.locator('#rpClose:focus').waitFor();
  assert.equal(await chip.getAttribute('aria-expanded'), 'true');
  await checkLayout(page,[320,390,720,830,1111,1280,390]);
  await page.getByRole('button',{name:'제보 과정 재생'}).click();
  await stage('received','접수 완료');
  assert.equal(await panel.locator('[aria-current="step"] b').textContent(), '접수');
  assert.equal(await chip.locator('.active').evaluate(el=>getComputedStyle(el).animationName),'none');
  await page.getByRole('button',{name:'접고 문제 풀기'}).click();
  await page.locator('#pilotChip[aria-expanded="false"]:focus').waitFor();
  await stage('review','AI 검토 중');
  await page.reload();
  await stage('write','수정안 작성 중');
  interrupt = true;
  await chip.click();
  await stage('error','연결 확인 중');
  await page.locator('#rpSync').waitFor();
  assert.equal(await panel.locator('.rp-reply').isVisible(), false);
  await checkLayout(page,[320,390,1111,1280]);
  await stage('draft','수정안 도착');
  assert.equal(await page.locator('#rpSync').isVisible(), false);
  assert.equal(await panel.locator('.rp-track .passed').count(), 4);
  for (const timestamp of await panel.locator('time').allTextContents()) assert.match(timestamp,/\d\d:\d\d:\d\d/);
  assert.equal(await panel.locator('del').textContent(), sample.before);
  assert.equal(await panel.locator('ins').textContent(), sample.after);
  assert.equal(await page.locator('#rpReply').textContent(), sample.reply);
  await page.emulateMedia({colorScheme:'dark'});
  await checkLayout(page,[320,390,720,830,1110,1111,1280]);
  await page.getByRole('button',{name:'다시 보기'}).click();
  await stage('received','접수 완료');
  await page.keyboard.press('Escape');
  await page.locator('#pilotChip:focus').waitFor();
  // The preview does not install a service worker. Simulate its widest badge for layout only.
  await page.evaluate(() => {
    document.getElementById('topbar').classList.add('has-update');
    const badge = document.getElementById('updateBadge');
    badge.hidden = false;
    badge.dataset.kind = 'questions';
    badge.textContent = '문항 업데이트 있음';
  });
  await stage('write','수정안 작성 중');
  await checkLayout(page,[320,390,720,830,961,1110,1111,1168,1280,1500]);
  await page.reload();
  await stage('draft','수정안 도착');
  assert.deepEqual(posts, ['/_report/start']);
  assert.deepEqual(errors, []);
}

(async () => {
  const server = spawn(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
    ['-X','utf8','-u','tools/report_pilot.py','--port','0'],
    {cwd:path.resolve(__dirname,'..'),stdio:['ignore','pipe','inherit']});
  let browser;
  try {
    const lines = createInterface({input:server.stdout});
    const [address] = await Promise.race([
      once(lines,'line',{signal:AbortSignal.timeout(15000)}),
      once(server,'exit')
    ]);
    lines.close();
    assert.equal(typeof address, 'string', 'Preview exited before announcing its URL');
    const url = new URL(address);
    assert.equal(url.hostname, '127.0.0.1');
    browser = await chromium.launch({channel:'chrome'});
    await test(browser,url);
    console.log('Report preview passed: replay, keyboard, polling recovery, mobile and desktop.');
  } finally {
    server.kill();
    await browser?.close();
  }
})().catch(error => {console.error(error);process.exitCode = 1;});
