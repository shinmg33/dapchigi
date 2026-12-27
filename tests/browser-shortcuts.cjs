const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
(async()=>{
 const browser=await chromium.launch({headless:true});
 try {
 const p=await browser.newPage({viewport:{width:1280,height:910},colorScheme:'dark',serviceWorkers:'block'});
 p.setDefaultTimeout(8500);const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const capture=name=>process.env.SCH_CAPTURE&&p.screenshot({path:path.join(process.env.SCH_CAPTURE,name+'.png')});
 await p.route('**/cloud-config.js',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD=null;'}));
 await p.route('https://generativelanguage.googleapis.com/**',r=>{
  if(!r.request().url().includes('streamGenerateContent'))return r.fulfill({json:{models:[]}});
  const answer='**공식 비교**\n압력은 $P = \\frac{F}{A}$, 산소는 \\(O_2\\)입니다.\n\\[\n\\frac{a_1 + b^2}{\\sqrt{x}} \\geq \\alpha\n\\]\n- $\\ce{CO2 + H2O <=> H2CO3}$\n- \\rightarrow $\\beta$ \n<img src=x onerror="throw Error(0)">\n$\\href{javascript:alert(1)}{X}$';
  const part=text=>'data: '+JSON.stringify({candidates:[{content:{parts:[{text}]}}]})+'\n\n';
  return r.fulfill({contentType:'text/event-stream',body:part(answer.slice(0,24))+part(answer.slice(24))});
 });
 await p.addInitScript(()=>{
  if(!localStorage.getItem('v2keys')){
   localStorage.setItem('dapchigi.gemini.v1',JSON.stringify({key:'test-credential-never-sent'}));
   localStorage.setItem('dapchigi.progress.v1',JSON.stringify({path:{1:{ok:true,picked:[2]}},path_cheonan1:{'pdf-0001':{ok:false,picked:[1]}},path_cheonan2:{'photo-001':{ok:true,picked:[1]}}}));
   localStorage.setItem('v2keys','yes');
  }
 });
 await p.goto(base+'?subject=path_cheonan1&question=pdf-0001');
 assert.equal(await p.locator('#subject').inputValue(),'path_cheonan');
 assert.equal(await p.locator('#list .card').getAttribute('data-sid'),'path_cheonan1');
 const counts=Object.fromEntries(require('../bank/manifest.json').subjects.map(s=>[s.id,s.count]));
 const cheonan=counts.path_cheonan1+counts.path_cheonan2;
 assert.equal(await p.locator('#subject option[value=path_cheonan]').innerText(),'천안 병리학 ('+cheonan+')');
 assert.equal(await p.locator('#subject option[value=path_bucheon]').innerText(),'부천 병리학 ('+counts.path+')');
 await p.locator('#toggleSettings').click();await p.locator('#openAccount').click();await p.locator('#progressDetails summary').click();
 for(const [campus,solved,total] of [['천안',2,cheonan],['부천',1,counts.path]]){
   const meter=p.locator('#subjectMeters li').filter({hasText:campus+' 병리학'});
   assert.equal((await meter.innerText()).replace(/\s+/g,' '),
     campus+' 병리학 '+solved+' / '+total+' '+(Math.floor(solved*1000/total)/10)+'%');
 }
 await p.locator('#closeAccount').click();await p.locator('#closeSettings').click();
 await p.goto(base+'?subject=ob&question=49');
 await p.locator('#hint kbd').first().waitFor();
 await capture('keys-v2');
 await p.keyboard.press('c');await p.locator('#chatInput').waitFor();
 await p.locator('#chatInput').fill('수식 테스트');await p.keyboard.press('Enter');
 await p.locator('.chat-msg.bot .katex').first().waitFor();
 assert.equal(await p.locator('.chat-msg.bot img,.chat-msg.bot a[href^=javascript]').count(),0);
 assert.equal(await p.locator('.chat-msg.bot .katex').count(),7);
 await capture('math-v2');await p.keyboard.press('Escape');
 await p.locator('#toggleSettings').click();await p.locator('#editKeys').click();
 await p.locator('#keyFields select').nth(4).selectOption('V');
 await p.locator('#keyFields select').nth(0).selectOption('A');
 await p.locator('#keySave').click();await p.reload();await p.locator('#q49').waitFor();
 await p.keyboard.press('c');assert(await p.locator('#chatPane').isHidden());
 await p.keyboard.press('v');await p.locator('#chatPane').waitFor();assert(await p.locator('#chatPane').isVisible());
 await p.keyboard.type('v21');assert.equal(await p.locator('#chatInput').inputValue(),'v21');await p.keyboard.press('Escape');
 await p.locator('body').evaluate(e=>document.activeElement.blur());
 await p.keyboard.press('a');await p.locator('#q49').waitFor({state:'detached'});
 assert.deepEqual(errors,[]); console.log('Pathology IDs, progress, C, key customization, typing and streamed KaTeX passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
