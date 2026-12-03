// Render the authored geometric library mark for PWA launchers.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path');
(async()=>{
 const root=path.resolve(__dirname,'..');
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{for(const size of [192,512]){
  const page=await browser.newPage({viewport:{width:size,height:size},deviceScaleFactor:1});
  await page.setContent('<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>'+fs.readFileSync(path.join(root,'icons/library.svg'),'utf8'));
  await page.locator('svg').screenshot({path:path.join(root,`icons/icon-${size}.png`)});await page.close();
 }}finally{await browser.close();}
})();
