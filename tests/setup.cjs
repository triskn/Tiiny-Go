'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const [origin,expected]=process.argv.slice(2);
assert.equal(new URL(origin).hostname,'127.0.0.1');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,
    args:['--disable-background-networking','--disable-sync','--disable-extensions','--no-proxy-server',
          '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  try{
    for(const width of [320,390,1180]){
      for(const colorScheme of ['light','dark']){
        const page=await browser.newPage({viewport:{width,height:width===320?568:844},colorScheme});
        await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
        const response=await page.goto(origin);
        assert.equal(response.status(),200);
        assert.equal(await page.locator('h1').innerText(),expected);
        assert.equal(await page.locator('form,input,script').count(),0);
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await page.close();
      }
    }
    console.log('PASS Store launch page in light and dark at 320, 390 and 1180px',expected);
  } finally {await browser.close();}
})().catch(e=>{console.error(e.name);process.exitCode=1;});
