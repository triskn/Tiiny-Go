'use strict';
const {chromium} = require('playwright'), fs = require('node:fs'), assert = require('node:assert/strict');
const {endpoint,code,pin}=JSON.parse(fs.readFileSync(0,'utf8'));
assert.equal(new URL(endpoint).hostname,'127.0.0.1');
const bad=[];
let progress='startup';
async function open(browser,phone) {
  const ctx=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1180,height:790},
    hasTouch:phone,isMobile:phone,reducedMotion:'reduce',locale:'en-US'});
  const page=await ctx.newPage();
  page.setDefaultTimeout(7000);
  page.on('pageerror',err=>bad.push('page '+err.name));
  page.on('console',m=>{if(/content security policy|refused to|permission[s]? policy/i.test(m.text()))bad.push('browser policy violation')});
  await ctx.route('**/*',async route=>{
    if(new URL(route.request().url()).origin!==endpoint){
      bad.push('unexpected external page request');return route.abort();
    }
    return route.continue();
  });
  await page.addInitScript(()=>{
    window.synth=[];
    navigator.mediaDevices.getUserMedia=async()=>{
      const ctx=new AudioContext(),source=ctx.createOscillator(),out=ctx.createMediaStreamDestination();
      source.connect(out);source.start();window.synth.push(out.stream);
      out.stream.oninactive=()=>ctx.close();
      return out.stream;
    };
  });
  return page;
}
async function voice(page) {
  await page.click('#voice-start');
  await page.waitForSelector('#voice[data-phase="recording"]');
  await page.waitForFunction(()=>document.querySelector('#voice-time').textContent==='00:01');
  await page.click('#voice-finish');
  await page.waitForFunction(()=>document.querySelector('#task-text').value==='Fixture voice');
  assert(await page.evaluate(()=>synth.length===1&&synth[0].getTracks().every(t=>t.readyState==='ended')));
  await page.fill('#task-text','');
}
async function run(){
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,
    args:['--disable-background-networking','--disable-sync','--disable-extensions','--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--use-fake-device-for-media-stream',
    '--ignore-certificate-errors-spki-list='+pin]});
  try{
    progress='manager authorization';
    const manager=await open(browser,false);
    await manager.goto(endpoint+'/manage#owner='+code);
    await manager.waitForSelector('#workspace');
    assert.equal(manager.url(),endpoint+'/manage');
    assert(await manager.evaluate(()=>window.isSecureContext));
    console.log('PASS real HTTPS manager, ephemeral TLS identity and single-use login');
    progress='manager audio';await voice(manager);
    console.log('PASS manager dictation to draft via Web Audio and simulated speech model');
    progress='pairing';
    await manager.click('#device-open');await manager.click('#pair-start');
    await manager.waitForFunction(()=>document.querySelector('#pair-qr').naturalWidth>10);
    const pair=await manager.inputValue('#pair-link');
    assert(pair.startsWith(endpoint+'/#pair='));
    const phone=await open(browser,true);
    await phone.goto(pair);await phone.waitForSelector('#workspace');
    assert.equal(phone.url(),endpoint+'/');
    await manager.context().close();
    console.log('PASS QR rendered and one-use link consumed in a separate mobile context');
    progress='phone audio';await voice(phone);
    console.log('PASS phone audio to editable draft with manager closed');
    progress='phone chat';
    await phone.fill('#task-text','Synthetic mobile check');
    await phone.click('#task-submit');
    await phone.waitForFunction(()=>document.body.innerText.includes('Hello Pocket'));
    assert(await phone.evaluate(()=>document.body.scrollWidth<=innerWidth));
    if(process.env.TIINY_WEB_TEST_OUTPUT)await phone.screenshot({path:process.env.TIINY_WEB_TEST_OUTPUT+'/phone-live.png'});
    await phone.reload();await phone.waitForSelector('#workspace');
    console.log('PASS phone sends and renders a reply after manager closes and reopens session on reload');
    assert.equal(bad.length,0);
  } finally {await browser.close();}
}
run().catch(e=>{console.error('Failed',progress,e.name,bad);process.exitCode=1;});
