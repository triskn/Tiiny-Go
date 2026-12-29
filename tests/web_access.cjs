'use strict';
// Browser tests run against synthetic HTTPS responses. No remote access or actual audio device.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(process.env.TIINY_WEB_ROOT||path.join(__dirname,'../web'));
const files = new Set(fs.readdirSync(root));
const origin = 'https://pocket.invalid';
const grant = 'q'.repeat(43), pairCode='r'.repeat(43),scope='w'.repeat(32);
const ownerPath='/owner/'+scope+'/api/';
const main='Qwen/Qwen4-35B-A3B', speech='Qwen/Qwen3-ASR-1.7B';
const out=process.env.TIINY_WEB_TEST_OUTPUT;
async function fixture(browser, {width=1180, height=780, night=false, base=origin}={}) {
  const ctx=await browser.newContext({viewport:{width,height},colorScheme:night?'dark':'light',
    isMobile:width<850,hasTouch:width<850,serviceWorkers:'block',locale:'en-US',reducedMotion:'reduce'});
  const page=await ctx.newPage();
  page.setDefaultTimeout(4500);
  const issues=[],posts=[],calls=[];
  // A generated test signal travels through the actual Web Audio pipeline.
  // No microphone is ever opened.
  await page.addInitScript(()=>{
    window.captures=[];
    if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{
      const audio=new AudioContext(),source=audio.createOscillator(),out=audio.createMediaStreamDestination();
      source.connect(out);source.start();
      captures.push(out.stream);
      out.stream.oninactive=()=>audio.close();
      return out.stream;
    };
  });
  let authorized=false, paired=false;
  const permissions={chat:true,tasks:true,voice:true,files:true};
  const state={device:{models:[main],loaded:[main,speech],ready:true,model:main,asrReady:true,online:true},
    phones:[],chats:[],tasks:[],pairing:null,modelCare:{enabled:true,cleanup:false,management:false,
      phase:'ready',models:[{kind:'chat',id:main,state:'ready'},{kind:'voice',id:speech,state:'ready'}]}};
  page.on('pageerror',e=>issues.push(e.message));
  page.on('console',m=>{if(/Refused to|Content Security Policy|securitypolicyviolation/i.test(m.text()))issues.push(m.text());});
  await ctx.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url()),p=u.pathname;
    if(u.origin!==base||u.search||[grant,pairCode].some(x=>req.url().includes(x)||req.headers().referer?.includes(x))){
      issues.push('Unexpected navigation or exposed code');return r.abort();
    }
    calls.push(p);
    if(p==='/manage'||p==='/'||files.has(p.slice(1)))return r.fulfill({
      path:path.join(root,p==='/manage'||p==='/'?'index.html':p.slice(1)),
      headers:{'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src blob:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'"}});
    const json=(v,status=200)=>r.fulfill({json:v,status});
    const owner=p.startsWith(ownerPath), api=owner?p.slice(ownerPath.length):p.slice(5);
    const post=req.method()==='POST';
    let payload;
    if(post){
      if(req.headers()['x-tiiny-go']!=='1')issues.push('Missing request header');
      if(api==='transcribe'){
        if(!(owner?authorized:paired)||req.headers()['content-type']!=='application/octet-stream')issues.push('Invalid speech request');
        if(req.postDataBuffer().length<9600)issues.push('Empty speech request');
        posts.push({p});
        return json({text:'Synthetic speech sample.'});
      }
      payload=req.postDataJSON();posts.push({p,payload});
    }
    if(post&&p==='/api/authorize'){
      authorized=payload.code===grant;
      return authorized?json({scope}):json({code:'owner_login'},401);
    }
    if(post&&p==='/api/pair'){
      paired=payload.code===pairCode;
      return paired?json({ok:true}):json({code:'invalid'},401);
    }
    if(base.includes('trycloudflare.com')){
      if(p==='/api/guest'){paired=true;return json({ok:true,id:'guest-1'});}
      return json({...state,now:Date.now(),client:{role:'guest',permissions,id:'guest-1',expiresAt:Date.now()+900000}});
    }
    if(owner?!authorized:!paired)return json({code:owner?'owner_login':'pair'},401);
    if(['overview','state'].includes(api))return json({...state,now:Date.now(),client:{role:owner?'owner':'phone',expiresAt:Date.now()+86400000}});
    if(post&&owner&&api==='pair/start'){
      const remote=payload.route==='tailscale';
      const target=remote?state.tailscale.url:origin;
      state.pairing={url:target+'/#pair='+pairCode,route:payload.route,expiresAt:Date.now()+300000,
        remember:payload.remember,fingerprint:remote?'A1:B2:C3':null};
      return json({ok:true});
    }
    if(post&&owner&&api==='pair/stop'){state.pairing=null;return json({ok:true});}
    if(owner&&api==='qr.svg')return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="202" height="202"/>'});
    if(post&&api==='logout'){if(owner)authorized=false;else paired=false;return json({ok:true});}
    issues.push('Unexpected API call '+api);return r.abort();
  });
  const loc=q=>page.locator(q);
  return {page,loc,state,posts,calls,permissions,
    go:(url)=>page.goto(base+url),
    show:q=>loc(q).waitFor({state:'visible'}),
    hide:q=>loc(q).waitFor({state:'hidden'}),
    click:q=>loc(q).click(),
    shot:async name=>{
      if(out)await page.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});
      assert(await page.evaluate(()=>document.querySelector('#entry').scrollWidth<=innerWidth+1));
    },
    done:async()=>{await ctx.close();assert.deepEqual(issues,[]);}
  };
}
async function dictation(f,expected){
  assert.equal(await f.page.evaluate(()=>captures.length),0);
  await f.loc('#voice-start').evaluate(button=>button.click());
  assert.equal(await f.page.evaluate(()=>captures.length),0);
  await f.click('#voice-start');
  await f.show('#voice[data-phase="recording"]');
  await f.page.waitForFunction(()=>document.querySelector('#voice-time').textContent==='00:01');
  await f.click('#voice-finish');
  await f.hide('#voice');
  assert.equal(await f.loc('#task-text').inputValue(),'Synthetic speech sample.');
  assert.equal(f.posts.at(-1).p,expected+'transcribe');
  assert(await f.page.evaluate(()=>captures.length===1&&captures[0].getTracks().every(t=>t.readyState==='ended')));
  await f.loc('#task-text').fill('');
}
async function run(browser) {
  for (const width of [320,390,1180]){
    const f=await fixture(browser,{width,height:width===320?568:820,night:width===390});
    f.state.tailscale={supported:true,configured:false,verified:false};
    await f.go('/manage#owner='+grant);await f.show('#workspace');
    await f.click('#device-open');await f.click('#route-tail');
    await f.hide('#tail-address');await f.hide('#route-instant');
    assert(await f.loc('#pair-start').isDisabled());
    assert.match(await f.loc('#tail-state').textContent(),/Waiting for Tailscale/);
    await f.shot('tailscale-wait-'+width);
    Object.assign(f.state.tailscale,{configured:true,url:'https://100.95.10.20:18444'});
    await f.click('#route-refresh');await f.show('#tail-address');
    assert.match(await f.loc('#tail-state').textContent(),/address detected/);
    assert(await f.loc('#pair-start').isEnabled());
    assert(await f.loc('#devices .sheet-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await f.shot('tailscale-ready-'+width);
    await f.click('#pair-start');await f.show('#pairing');await f.show('#fingerprint');
    assert.deepEqual(f.posts.at(-1),{p:ownerPath+'pair/start',payload:{remember:true,route:'tailscale'}});
    assert.equal(await f.loc('#pair-link').inputValue(),f.state.tailscale.url+'/#pair='+pairCode);
    assert.equal(await f.loc('#qr-route').textContent(),'Tailscale');
    await f.click('#pair-stop');await f.show('#new-pair');
    Object.assign(f.state.tailscale,{mapped:true,listening:true});
    await f.click('#route-refresh');
    await f.page.waitForFunction(()=>document.querySelector('#tail-state').textContent.includes('unverified'));
    await f.shot('tailscale-mapped-'+width);
    f.state.tailscale.failed=true;await f.click('#route-refresh');await f.hide('#tail-address');
    assert.match(await f.loc('#route-note').innerText(),/18444/);
    assert(await f.loc('#pair-start').isEnabled());
    await f.shot('tailscale-error-'+width);
    await f.click('#route-lan');await f.hide('#route-status');
    await f.done();
  }
  console.log('PASS Tailscale waiting, ready, pairing, failure and Wi-Fi fallback at 320, 390 and 1180px');
  const a=await fixture(browser);
  await a.go('/manage');await a.show('#owner-form');await a.shot('manager');
  assert.equal(a.calls.filter(x=>x.startsWith('/api/')).length,0);
  for(const invalid of ['https://elsewhere.invalid/manage#owner='+grant,origin+'/#pair='+grant,'short']){
    await a.loc('#owner-code').fill(invalid);await a.loc('#owner-code').press('Enter');
    await a.show('#owner-message');assert.equal(a.posts.length,0);
    assert.equal(await a.loc('#owner-code').inputValue(),'');
  }
  await a.loc('#owner-code').fill('s'.repeat(43));await a.click('#owner-submit');
  await a.show('#owner-message');assert.equal(a.posts.length,1);
  await a.loc('#owner-code').fill(origin+'/manage#owner='+grant);
  await a.loc('#owner-code').press('Enter');await a.show('#workspace');
  assert.equal(await a.loc('#version').textContent(),'v0.1.6-store.1');
  assert(a.calls.includes(ownerPath+'overview'));
  assert(!(await a.page.evaluate(()=>JSON.stringify(localStorage))).includes(grant));
  await a.click('#model-open');await a.show('#model-care');await a.hide('#models-enabled');
  assert.equal(await a.loc('#model-care .care-row').count(),2);
  await a.shot('manager-models');
  await a.hide('#models-prepare');await a.page.keyboard.press('Escape');
  await a.click('#device-open');await a.show('#owner-controls');await a.hide('#pair-routes');await a.shot('manager-pairing');
  await a.click('#pair-start');await a.show('#pairing');await a.hide('#fingerprint');
  assert.equal(await a.loc('#pair-qr').getAttribute('src'),ownerPath+'qr.svg');
  await a.click('#pair-stop');await a.show('#new-pair');
  await a.page.keyboard.press('Escape');
  await dictation(a,ownerPath);
  a.state.device.online=false;a.state.device.accessDenied=true;
  await a.page.reload();await a.show('#model-notice');
  assert.match(await a.loc('#model-notice').innerText(),/TiinyOS.*permission to use your models/);
  await a.hide('#owner-form');
  a.state.device.online=true;a.state.device.accessDenied=false;
  a.state.tailscale={configured:true,verified:false,url:'https://pocket.example.ts.net'};a.state.instant={status:'off',guests:[]};
  a.state.modelCare.management=true;
  await a.page.reload();await a.show('#workspace');
  await a.click('#device-open');await a.show('#route-tail');await a.show('#route-instant');
  await a.click('#route-tail');await a.show('#tail-address');
  assert.match(await a.loc('#tail-state').textContent(),/configured/);
  assert(!(await a.loc('#tail-state').evaluate(n=>n.classList.contains('available'))));
  await a.click('#route-instant');await a.show('#instant-setup');
  await a.page.keyboard.press('Escape');
  await a.click('#model-open');await a.show('#models-advanced');
  await a.page.keyboard.press('Escape');
  await a.click('#settings-open');await a.click('#manager-logout');await a.click('#confirm-accept');
  await a.show('#owner-form');
  assert.deepEqual(a.posts.at(-1),{p:ownerPath+'logout',payload:{}});
  assert.equal(await a.page.evaluate(()=>localStorage.getItem('tiinyGoOwnerPath')),null);
  await a.done();
  console.log('PASS manager form, scope, invalid input and grant, model controls, QR, route visibility, reload and sign-out');
  for(const route of ['/manage','/']){
    const b=await fixture(browser,{width:390,height:844,night:true});
    await b.go(route+'#owner='+grant);await b.show('#workspace');
    assert.equal(b.page.url(),origin+'/manage');assert.equal(b.posts.length,1);
    await b.show('#voice-start');await b.done();
  }
  console.log('PASS both owner fragments scrubbed, secure manager view on mobile');
  const c=await fixture(browser,{width:390,height:844});
  await c.go('/');await c.show('#pair-form');await c.shot('phone');
  await c.click('#unpaired a');await c.show('#owner-form');await c.shot('manager-phone');
  await c.click('#locked a');await c.show('#pair-form');
  await c.go('/#pair='+pairCode);await c.show('#workspace');
  assert.equal(c.page.url(),origin+'/');assert.deepEqual(c.posts,[{p:'/api/pair',payload:{code:pairCode}}]);
  await c.show('#voice-start');await c.shot('phone-chat');
  await c.click('#model-open');await c.show('#model-care');await c.hide('#models-enabled');
  await c.shot('phone-models');await c.page.keyboard.press('Escape');
  await dictation(c,'/api/');
  await c.click('#device-open');await c.show('#phone-controls');await c.hide('#owner-controls');await c.click('#logout');await c.click('#confirm-accept');await c.show('#pair-form');
  await c.page.evaluate(()=>document.documentElement.dataset.route='remote');
  await c.hide('#unpaired a');await c.show('#pair-form');
  await c.done();
  console.log('PASS mobile access, manager link, phone pairing, chat, read-only models and unpair');
  console.log('PASS synthetic audio through browser manager and phone dictation to editable drafts with no auto-send');
  const d=await fixture(browser,{width:320,height:568,night:true});
  await d.go('/manage');await d.show('#owner-form');await d.shot('compact-night');
  await d.loc('#owner-code').fill(grant);await d.click('#owner-submit');await d.show('#workspace');await d.done();
  const insecure=await fixture(browser,{base:'http://pocket.invalid'});
  await insecure.go('/manage#owner='+grant);await insecure.show('#owner-message');
  assert.equal(insecure.posts.length,0);assert(await insecure.loc('#owner-submit').isDisabled());
  await insecure.done();
  const g=await fixture(browser,{base:'https://fixture-only.trycloudflare.com',width:390,height:844});
  await g.go('/#guest='+pairCode);await g.show('#workspace');await g.show('#guest-status');
  await g.hide('#device-open');await g.done();
  console.log('PASS narrow dark UI, owner code, insecure origin refusal and guest isolation');
}
// Force the same refresh used on reconnect. Wait for both the response and paint.
async function refreshVoice(f) {
  // Reconnect cancels a pending poll. A response event can belong to that
  // cancelled request. Observe a completed read, then wait for the UI paint.
  const finished=f.page.waitForEvent('requestfinished',r=>/\/api\/(overview|state)$/.test(r.url()));
  await f.page.evaluate(()=>window.dispatchEvent(new Event('online')));
  const response=await (await finished).response();
  assert.equal(response.status(),200);
  assert.deepEqual((await response.json()).device,JSON.parse(JSON.stringify(f.state.device)));
  await f.page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
}
function setSpeech(f,status) {
  const ready=status==='ready',d=f.state.device;
  d.asrReady=ready;
  if(f.state.modelCare){
    d.asrModel=speech;
    d.loaded=ready?[main,speech]:[main];
    f.state.modelCare.models[1].state=status;
    f.state.modelCare.phase=ready?'ready':'off';
  }else d.asrHint=['loading','downloading'].includes(status)?'wait':
    ['unknown','unsupported'].includes(status)?'check':undefined;
}
async function voiceFixture(browser,role,status,options={}){
  const guest=role==='guest';
  const f=await fixture(browser,guest?{...options,base:'https://fixture-only.trycloudflare.com'}:options);
  if(guest){delete f.state.modelCare;delete f.state.device.loaded;}
  if(role==='owner')f.state.instant={fixedMinutes:30,status:'off',guests:[]};
  setSpeech(f,status);
  await f.go(guest?'/#guest='+pairCode:role==='owner'?'/manage#owner='+grant:'/#pair='+pairCode);
  await f.show('#workspace');
  await f.loc('#task-text').fill('Keep this draft');
  return f;
}
async function hint(f,pattern){
  await f.show('#task-feedback');
  assert.match(await f.loc('#feedback-message').textContent(),pattern);
  assert.equal(await f.loc('#task-text').inputValue(),'Keep this draft');
  assert(await f.page.evaluate(()=>{
    const box=document.getElementById('task-feedback'),rect=box.getBoundingClientRect();
    return rect.y>=0&&rect.bottom<=innerHeight+1&&rect.x>=0&&rect.right<=innerWidth+1&&
      box.scrollWidth<=box.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1;
  }),'Feedback must fit the viewport');
}
async function voiceHints(browser) {
  for(const width of [320,390,1180]){
    const f=await voiceFixture(browser,'guest','idle',{width,height:width===320?568:844,night:width===320});
    await f.show('#voice-start[data-care=attention]');
    await f.click('#voice-start');await hint(f,/Ask your host to load the speech model in TiinyOS/);
    assert(!((await f.loc('#workspace').innerText()).includes('Qwen3-ASR')));
    assert.equal(await f.loc('#voice-help').innerText(),'Type instead');
    await f.shot('guest-voice-'+width);
    await f.click('#voice-help');await f.hide('#task-feedback');
    assert(await f.loc('#task-text').evaluate(e=>document.activeElement===e));
    await f.click('#imports-open');await f.click('#import-choose-audio');
    await f.show('#import-error');assert.match(await f.loc('#import-error').textContent(),/Ask your host/);
    setSpeech(f,'loading');await refreshVoice(f);
    assert.match(await f.loc('#import-error').textContent(),/type while you wait/);
    setSpeech(f,'ready');await refreshVoice(f);await f.hide('#import-error');await f.click('#import-close');
    setSpeech(f,'idle');await refreshVoice(f);await f.click('#voice-start');
    for(const status of ['unknown','unsupported']){
      setSpeech(f,status);await refreshVoice(f);await hint(f,/host to check Voice Input/);
    }
    setSpeech(f,'loading');await refreshVoice(f);await hint(f,/type while you wait/);
    await f.show('#voice-start[data-care=working]');await f.shot('guest-preparing-'+width);
    await f.click('#guest-status');await f.show('#guest-features');
    assert.match(await f.loc('#guest-features').textContent(),/type while you wait/);
    setSpeech(f,'ready');await refreshVoice(f);
    assert.doesNotMatch(await f.loc('#guest-features').textContent(),/getting ready/);
    await f.page.keyboard.press('Escape');await f.hide('#task-feedback');await f.hide('#voice-start[data-care]');
    await f.loc('#voice-start').evaluate(b=>b.click());
    assert.equal(await f.page.evaluate(()=>captures.length),0);
    f.permissions.voice=false;await refreshVoice(f);await f.hide('#voice-start');
    await f.click('#imports-open');await f.hide('#import-choose-audio');await f.click('#import-close');
    assert.equal(f.posts.length,1);
    await f.done();
  }
  console.log('PASS guest voice guidance, editable draft, audio import, live recovery, permission loss and no auto-capture at 320, 390 and 1180px');
  for(const role of ['owner','phone']){
    const f=await voiceFixture(browser,role,'idle',role==='owner'?{}:{width:390,height:844,night:true});
    await f.click('#voice-start');await hint(f,/load Qwen3-ASR-1.7B/);
    await f.shot(role+'-voice');
    await f.click('#voice-help');await f.show('#model-care');await f.hide('#models-prepare');
    assert.match(await f.loc('#models-hint').textContent(),/load Qwen3-ASR-1.7B/);
    await f.page.keyboard.press('Escape');
    for(const [status,pattern] of [['loading',/is loading/],['downloading',/downloading/],
      ['missing',/Download Qwen3-ASR/],['unsupported',/supports speech recognition/],
      ['unknown',/Make sure it’s loaded/],['idle',/load Qwen3-ASR/]]){
      setSpeech(f,status);await refreshVoice(f);await hint(f,pattern);
    }
    if(role==='owner'){
      await f.click('#device-open');await f.click('#route-instant');await f.show('#guest-voice-note');
      assert.match(await f.loc('#guest-voice-note').innerText(),/load Qwen3-ASR/);
      assert.doesNotMatch(await f.loc('#guest-includes').innerText(),/voice/);
      assert(await f.loc('#instant-start').isEnabled());
      await f.shot('owner-guest-setup');
      f.state.device.ready=false;await refreshVoice(f);await f.hide('#guest-includes');
      f.state.device.ready=true;
      setSpeech(f,'ready');await refreshVoice(f);await f.hide('#guest-voice-note');
      assert.match(await f.loc('#guest-includes').innerText(),/voice/);
      await f.page.keyboard.press('Escape');
    }
    f.state.modelCare.management=true;setSpeech(f,'idle');await refreshVoice(f);
    await f.click('#voice-start');await hint(f,role==='owner'?/Load now/:/load Qwen3-ASR/);
    await f.click('#voice-help');await f.show('#model-care');
    if(role==='owner'){await f.show('#models-prepare');assert(await f.loc('#models-prepare').isEnabled());}
    else await f.hide('#models-prepare');
    await f.page.keyboard.press('Escape');await f.click('#dismiss');await refreshVoice(f);
    await f.hide('#task-feedback');assert.equal(f.posts.length,1);
    assert.equal(await f.page.evaluate(()=>captures.length),0);
    await f.done();
  }
  console.log('PASS owner and phone states, manual vs managed model loading, guest setup and dismissal');
}
// Inject deterministic recorder callbacks. The main suite separately runs the
// actual Web Audio recorder against a generated signal.
async function voiceInterruptions(browser){
  const f=await voiceFixture(browser,'guest','ready',{width:390,height:844,night:true});
  const {page,loc,click,show,hide}=f;
  await page.evaluate(()=>{
    const timer=window.setTimeout;
    window.setTimeout=(cb,ms,...args)=>timer(cb,ms===25000?50:ms,...args);
    window.recorder={bytes:9600,starts:0,stops:0};
    window.TiinyVoice={
      supported:()=>recorder.error!=='unsupported',
      start(options){
        recorder.starts++;
        queueMicrotask(()=>{
          if(recorder.error==='wait')return;
          if(recorder.error)options.onError('',recorder.error);
          else options.onReady();
        });
        return {cancel:()=>recorder.stops++,finish:async()=>new Uint8Array(recorder.bytes)};
      }
    };
  });
  for(const [error,pattern] of [['unsupported',/browser can’t record/],['denied',/browser settings/],
    ['input',/No audio input/],['wait',/didn’t start/],['interrupted',/Recording stopped/]]){
    await page.evaluate(reason=>recorder.error=reason,error);await click('#voice-start');
    await hint(f,pattern);await hide('#voice');await click('#dismiss');
  }
  await page.evaluate(()=>{recorder.error='';recorder.bytes=9598;});
  const start=async()=>{await click('#voice-start');await show('#voice[data-phase=recording]');};
  const finish=async()=>{await start();await click('#voice-finish');await hide('#voice');};
  await finish();await hint(f,/too short/);
  await page.evaluate(()=>recorder.bytes=9600);
  await start();await click('#voice-cancel');await hide('#voice');await hide('#task-feedback');
  await start();setSpeech(f,'idle');await refreshVoice(f);await hide('#voice');await hint(f,/Ask your host/);
  setSpeech(f,'ready');await refreshVoice(f);await hide('#task-feedback');
  await start();f.permissions.voice=false;await refreshVoice(f);await hide('#voice');await hide('#voice-start');
  f.permissions.voice=true;await refreshVoice(f);await show('#voice-start');
  f.state.tasks=[{status:'running'}];await refreshVoice(f);await click('#voice-start');
  await hint(f,/another request/);f.state.tasks=[];await refreshVoice(f);await hide('#task-feedback');
  f.state.device.online=false;setSpeech(f,'idle');await refreshVoice(f);await click('#voice-start');
  await show('#connection');await hide('#task-feedback');
  assert.match(await loc('#connection').innerText(),/host to check the connection and model access/);
  f.state.device.online=true;setSpeech(f,'ready');await refreshVoice(f);await hide('#task-feedback');
  assert.equal(f.posts.length,1);
  assert(await page.evaluate(()=>recorder.starts===recorder.stops));
  console.log('PASS browser support, mic denied, missing input, start timeout, interruption, short clip, cancel, mid-record model/permission loss, busy and offline');
  let response,requests=0,release;
  await page.route('**/api/transcribe',async r=>{
    requests++;
    const [status,code]=response;
    if(!status)return r.abort();
    if(code==='delay')await new Promise(done=>{release=done;});
    return r.fulfill({json:status===200?{text:code}:{code},status});
  });
  for(const [status,code,pattern] of [[422,'silence',/couldn’t hear/],[200,'  ',/couldn’t hear/],
    [429,'busy',/another request/],[503,'permission',/host to check speech recognition access/],
    [403,'permission',/isn’t enabled for this guest session/],[429,'full',/used all uploads/],
    [504,'asr_timeout',/took too long/],[0,'network',/connection dropped/],
    [502,'asr',/shorter clip/],[500,'synthetic_unknown',/shorter clip/],
    [503,'asr_unavailable',/host to check Voice Input/]]){
    const before=requests;
    response=[status,code];await finish();await hint(f,pattern);assert.equal(requests,before+1);
  }
  await refreshVoice(f);await hint(f,/host to check Voice Input/);
  setSpeech(f,'idle');await refreshVoice(f);await hint(f,/host to load/);
  setSpeech(f,'ready');await refreshVoice(f);await hide('#task-feedback');
  response=[200,'delay'];await start();
  const sent=page.waitForRequest('**/api/transcribe');await click('#voice-finish');await sent;
  await show('#voice[data-phase=upload]');await click('#voice-cancel');release();
  await hide('#voice');await refreshVoice(f);
  assert.equal(await loc('#task-text').inputValue(),'Keep this draft');
  response=[200,'New words.'];await finish();
  assert.equal(await loc('#task-text').inputValue(),'Keep this draft\nNew words.');
  await loc('#task-text').fill('x'.repeat(6000));await finish();
  assert.equal(await loc('#task-text').inputValue(),'x'.repeat(6000)+'\nNew words.');
  assert(await loc('#task-submit').isDisabled());
  assert.match(await loc('#feedback-message').innerText(),/6,000 characters/);
  assert.equal(f.posts.length,1,'No chat or task submissions from voice');
  response=[401,'expired'];await finish();await show('#guest-closed');await hide('#workspace');
  assert.equal(await loc('#task-text').inputValue(),'');
  await f.done();
  console.log('PASS silence, empty result, busy, access, timeout, network, unknown error, stale state, late response, editable success and expired guest');
  const host=await voiceFixture(browser,'owner','ready');
  await host.page.evaluate(()=>navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('','NotAllowedError');});
  await host.click('#voice-start');
  const live=process.env.TIINY_TEST_LIVE==='1';
  assert.equal(await host.loc('#version').textContent(),live?'v0.1.7':'v0.1.6-store.1');
  await hint(host,live?/System Settings.*Microphone.*Tiiny Go Live/:/browser settings/);
  await host.done();
  console.log('PASS host-specific microphone permission guidance');
}
async function guestFollowUp(browser){
  const f=await voiceFixture(browser,'guest','idle',{width:390,height:844});
  const model='Qwen3.5-9B-Turbo',title='What is the capital of China?';
  const room={id:'synthetic-chat',title,model,count:1,status:'done'};
  f.state.chats=[room];Object.assign(f.state.device,{models:[model],model});
  await f.page.route('**/api/chats/read',r=>r.fulfill({json:{chat:{...room,
    turns:[{id:'sample',model,text:title,result:'Beijing.',status:'done'}]}}}));
  await refreshVoice(f);
  await f.click('#unfold');await f.click('[data-chat="synthetic-chat"]');
  await f.show('#turn-sample .rich');
  await f.click('#voice-start');await f.show('#voice-help');await f.shot('guest-follow-up');
  assert.match(await f.loc('#turn-sample .rich').innerText(),/Beijing/);
  assert.match(await f.loc('#feedback-message').textContent(),/host to load/);
  assert(await f.loc('#task-submit').isDisabled());
  await f.click('#voice-help');await f.loc('#task-text').fill('And Japan?');
  assert(await f.loc('#task-submit').isEnabled());
  assert.equal(f.posts.length,1);
  await f.done();
  console.log('PASS guest follow-up in an existing chat with voice off and text available');
}
// A generated mono PCM WAV. No user file, playback or media device.
function wav(seconds){
  const n=seconds*16000,b=Buffer.alloc(44+n*2);
  b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);
  b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);
  b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);
  for(let i=0;i<n;i++)b.writeInt16LE(i%16<8?500:-500,44+i*2);
  return {name:'sample.wav',mimeType:'audio/wav',buffer:b};
}
async function audioImports(browser){
  const f=await voiceFixture(browser,'guest','ready',{width:390,height:844});
  const {page,show,click,loc,hide}=f;
  let uploads=0,code='full',allowed=0;
  await page.route('**/api/transcribe',r=>{
    uploads++;
    if(uploads<=allowed)return r.fulfill({json:{text:'First part'}});
    return r.fulfill({status:code==='full'?429:503,json:{code}});
  });
  async function upload(seconds){
    const picker=page.waitForEvent('filechooser');
    await click('#import-choose-audio');await (await picker).setFiles(wav(seconds));
    await show('#import-error');
  }
  await click('#imports-open');await upload(1);
  assert.equal(uploads,1);assert.match(await loc('#import-error').innerText(),/used all uploads/);
  allowed=2;await upload(21);
  assert.equal(uploads,3);assert.match(await loc('#import-error').innerText(),/part 2 of 2.*used all uploads/);
  assert.equal(await loc('#import-preview').inputValue(),'First part');await click('#import-close');
  code='asr_unavailable';await click('#imports-open');await upload(1);
  await refreshVoice(f);assert.match(await loc('#import-error').innerText(),/check Voice Input/);
  setSpeech(f,'idle');await refreshVoice(f);assert.match(await loc('#import-error').innerText(),/host to load/);
  setSpeech(f,'ready');await refreshVoice(f);await hide('#import-error');
  assert.equal(uploads,4);assert.equal(await loc('#task-text').inputValue(),'Keep this draft');
  await click('#import-close');await f.done();
  console.log('PASS audio import quota at first and second segments, partial recovery and stale ASR without auto-upload');
}
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,
    args:['--use-fake-device-for-media-stream','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
    if(!process.env.TIINY_VOICE_TEST_ONLY)await run(browser);
    await voiceHints(browser);
    await voiceInterruptions(browser);
    await guestFollowUp(browser);
    await audioImports(browser);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
