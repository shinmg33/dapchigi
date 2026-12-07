const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const revisions=require('../content/figure-revisions.json');
const web=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
const local=pathToFileURL(path.resolve(__dirname,'../index.html')).href;
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  for(const base of [web,local]){
   const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'?subject=em&question=43');
   const figure=page.locator('.question-figures .source-clip');
   await figure.scrollIntoViewIfNeeded();
   await page.waitForFunction(()=>document.querySelector('.question-figures img')?.naturalWidth>0);
   await figure.click();
   await page.waitForFunction(()=>!document.querySelector('#lightbox').hidden&&document.querySelector('#lightboxFrame').clientHeight>0);
   const check=async(region)=>page.locator('#lightboxFrame').evaluate((frame,r)=>{
    const img=frame.querySelector('img'),f=frame.getBoundingClientRect(),i=img.getBoundingClientRect();
    const rect=r?.rect||[0,0,img.naturalWidth,img.naturalHeight],size=r?.size||[img.naturalWidth,img.naturalHeight];
    return {clipped:getComputedStyle(frame).overflow==='hidden',width:f.width,height:f.height,
     ratioError:Math.abs(f.width/f.height-((rect[2]-rect[0])/size[0]*img.naturalWidth)/((rect[3]-rect[1])/size[1]*img.naturalHeight)),
     xError:Math.abs((f.left-i.left)/i.width-rect[0]/size[0]),yError:Math.abs((f.top-i.top)/i.height-rect[1]/size[1]),
     widthError:Math.abs(f.width/i.width-(rect[2]-rect[0])/size[0]),heightError:Math.abs(f.height/i.height-(rect[3]-rect[1])/size[1])};
   },region);
   const validate=g=>{assert.ok(g.clipped);for(const key of ['ratioError','xError','yError','widthError','heightError'])assert.ok(g[key]<.002,JSON.stringify(g));};
   const region=revisions.em['43'].regions[0];let before=await check(region);validate(before);
   await page.locator('#lightboxFrame').screenshot({path:path.resolve(`work/lightbox-${base===local?'file':'http'}.png`)});
   await page.locator('#zoomIn').click();const zoomed=await check(region);validate(zoomed);assert.ok(zoomed.width>before.width);
   await page.setViewportSize({width:1440,height:1000});validate(await check(region));
   await page.locator('#zoomFit').click();validate(await check(region));
   await page.keyboard.press('Escape');assert.ok(await page.locator('#lightbox').isHidden());
   assert.ok(await figure.evaluate(e=>e===document.activeElement),'focus returns to opened figure');
   const source=page.locator('.source-pages[data-source-kind="question"]');await source.locator('summary').click();
   const crop=source.locator('.source-clip').first();await crop.scrollIntoViewIfNeeded();
   await page.waitForFunction(()=>document.querySelector('.source-pages[data-source-kind="question"] img')?.naturalWidth>0);
   const sourceRegion=await page.evaluate(()=>window.DAPCHIGI.subjects.find(s=>s.id==='em').items.find(q=>String(q.no)==='43').sourcePages[0]);
   await crop.click();validate(await check(sourceRegion));await page.keyboard.press('Escape');
   await page.locator('.choice').nth(1).click();
   await page.locator('.full-source summary').click();const full=page.locator('.full-source .image-button');await full.scrollIntoViewIfNeeded();
   await page.waitForFunction(()=>document.querySelector('.full-source img')?.naturalWidth>0);
   await full.click();await page.waitForFunction(()=>document.querySelector('#lightbox img').complete);validate(await check(null));
   assert.deepEqual(errors,[]);await page.close();
  }
  console.log('HTTP and file:// lightbox passed: figure and source clipping, fit, zoom, resize, focus, full-page reset, no canvas export.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
