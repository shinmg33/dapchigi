const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const revisions=JSON.parse(fs.readFileSync(path.join(__dirname,'../content/figure-revisions.json'),'utf8'));
const clinical=JSON.parse(fs.readFileSync(path.join(__dirname,'../content/clinical-review.json'),'utf8'));
const choiceMedia=JSON.parse(fs.readFileSync(path.join(__dirname,'../content/choice-media.json'),'utf8'));
const currentRegions=(sid,no,r)=>choiceMedia[sid]?.[no]?.changes?.questionFigureRegions ?? clinical[sid]?.[no]?.changes?.questionFigureRegions ?? r.regions ?? [];
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const open=async(sid,no)=>{await page.goto(base+'?'+new URLSearchParams({subject:sid,question:no}));await page.locator('.stem-zone').waitFor();};
  let seen=0;
  for(const [sid,items] of Object.entries(revisions))for(const [no,r] of Object.entries(items)){
   await open(sid,no);
   const regions=currentRegions(sid,no,r);
   assert.equal(await page.locator('.question-figures .source-clip').count(),regions.length,`${sid}:${no}`);
   assert.equal(await page.locator('.explain,.answer-line').count(),0,'answers stay hidden');
   if(regions.length){
    await page.locator('.question-figures').scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>[...document.querySelectorAll('.question-figures img')].every(i=>i.complete&&i.naturalWidth>0));
    assert.ok(await page.locator('.question-figures img').evaluateAll(images=>images.every(i=>{
     const r=i.getBoundingClientRect();return Math.abs(r.width/r.height-i.naturalWidth/i.naturalHeight)<.002;
    })),'responsive crop must keep the full source image aspect ratio');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'no horizontal overflow');seen++;
   }
  }
  await open('em','43');
  await page.locator('.question-figures').scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('.question-figures img')?.naturalWidth>0);
  await page.locator('.question-figures').screenshot({path:path.resolve('work/solver-em43-mobile.png')});
  await page.locator('.question-figures button').click();
  await page.waitForFunction(()=>document.querySelector('#lightbox img')?.naturalWidth>0);
  const result=await page.locator('#lightbox img').evaluate((img,region)=>{
   const [x0,y0,x1,y1]=region.rect,sx=img.naturalWidth/region.size[0],sy=img.naturalHeight/region.size[1];
   const c=document.createElement('canvas');c.width=Math.round((x1-x0)*sx);c.height=Math.round((y1-y0)*sy);
   c.getContext('2d').drawImage(img,x0*sx,y0*sy,c.width,c.height,0,0,c.width,c.height);
   const {data}=c.getContext('2d').getImageData(0,0,c.width,c.height);
   // SpO2 rectangle in the upper-right of the monitor, not red blood-pressure digits below it.
   let red=0;for(let y=Math.floor(c.height*.37);y<c.height*.52;y++)for(let x=Math.floor(c.width*.61);x<c.width*.9;x++){
    const i=(y*c.width+x)*4;if(data[i]>160&&data[i+1]<100&&data[i+2]<100)red++;
   }
   return {width:c.width,height:c.height,red};
  },revisions.em['43'].regions[0]);
  assert.ok(result.width>300&&result.height<400,'zoom contains only the reviewed crop, not the full page');
  assert.ok(result.red>50,'source red rectangle survives rendering and zoom');
  await page.keyboard.press('Escape');
  await page.locator('.choice').nth(1).click();
  assert.equal(await page.locator('.result').innerText(),'정답');
  await page.setViewportSize({width:1440,height:1000});await open('ps','291');
  await page.locator('.question-figures').scrollIntoViewIfNeeded();
  await page.locator('.card').screenshot({path:path.resolve('work/solver-mask-desktop.png')});
  const expected=Object.entries(revisions).reduce((sum,[sid,items])=>sum+Object.entries(items).filter(([no,r])=>currentRegions(sid,no,r).length).length,0);
  assert.equal(seen,expected);assert.deepEqual(errors,[]);
  await open('rm','94');assert.deepEqual(await page.locator('.stem-table tr').nth(2).locator('td').allTextContents(),['완관절 신전근','4','3']);
  await page.locator('.stem-table').screenshot({path:path.resolve('work/solver-shared-table.png')});
  await page.locator('.choice').nth(1).click();assert.equal(await page.locator('.result').innerText(),'정답');
  await open('ob','12');assert.match(await page.locator('.choice').nth(0).innerText(),/4-1-1-1$/);
  console.log(`Figure review passed: 133 reviewed questions, ${seen} questions with source crops, hidden answers, mobile layout, shared patient context, cropped zoom and restored SpO2 rectangle.`);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
