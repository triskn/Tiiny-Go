(() => {
  'use strict';
  const ui=window.GoUI, {prefs,t,guest}=ui, access=window.TiinyInstant;
  // The URL selects a view. Only the server-issued cookie and scope grant access.
  const manager=!guest&&(location.pathname==='/manage'||ui.fragment.startsWith('#owner='));
  if(manager&&location.pathname!=='/manage')history.replaceState(null,'','/manage');
  const secure=location.protocol==='https:';
  const scopeKey='tiinyGoOwnerPath', validScope=/^[\w-]{32}$/, codePattern=/^[\w-]{43}$/;
  const $=id=>document.getElementById(id);
  const all=(q,root=document)=>[...root.querySelectorAll(q)];
  const phoneWidth=matchMedia('(max-width:850px)');
  const field=$('task-text'), feed=$('feed'), body=$('panel-body');
  const active=x=>x && (x.status==='running'||x.status==='queued');
  const person=()=>'en-US';
  const showDate=(n,time=true)=>new Date(n).toLocaleString(person(),{month:'short',day:'numeric',...(time?{hour:'2-digit',minute:'2-digit'}:{})});
  const text=(tag,style='',value='')=>{
    const el=document.createElement(tag);
    if(style) el.className=style;
    if(value) el.textContent=value;
    return el;
  };
  function label(el,title) {
    el.setAttribute('aria-label',title);
    el.title=title;
  }
  const glyphs={
    wifi:'M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0m-11 4a6 6 0 0 1 8 0m-4 4h.01',
    mesh:'M9 5a3 3 0 1 0 6 0 3 3 0 0 0-6 0ZM2 18a3 3 0 1 0 6 0 3 3 0 0 0-6 0Zm14 0a3 3 0 1 0 6 0 3 3 0 0 0-6 0ZM6.4 15.3l4.2-7.6m2.8 0 4.2 7.6M8 18h8',
    bulb:'M9 18h6m-5 3h4M8 15c0-2-3-3-3-7a7 7 0 0 1 14 0c0 4-3 5-3 7M12 15v-5m-2-1 2 2 2-2',
    globe:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM2.5 12h19M12 2.5c-5.3 4.5-5.3 14.5 0 19 5.3-4.5 5.3-14.5 0-19Z',
    external:'M5 19 18 6M7 6h11v11',
    blocks:'M3 3h7v7H3zM14 14h7v7h-7zM3 14h7v7H3zM17.5 2v9M13 6.5h9',
    bell:'M5 11a7 7 0 0 1 14 0v3l2 4H3l2-4zM10 21q2 2 4 0M12 2v2',
    plus:'M12 5v14M5 12h14',list:'M8 5h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h3m0-2h8v5H8zM7 14l2 2 4-4m2 2h2',
    settings:'M10 3l.5-1h3l.7 2.6 2.1 1.2 2.7-.7 1.7 2.8-1.9 2 .1 3.5 2 2-1.8 3-2.8-.6-2 1.1-.6 2.7h-3.4l-.8-2.7-2-1.1-2.6.7-1.8-3 1.9-2V10L3 8l1.7-3 2.7.8 2.1-1.2ZM15.4 12a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 0 1 6.8 0',
    model:'M12 2 2.5 7 12 12 21.5 7ZM2.5 12 12 17 21.5 12M2.5 17 12 22 21.5 17',
    speaker:'M3 9h4l5-5v16l-5-5H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14',
    auto:'M4 4h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM12 17v4M8 21h8',
    light:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z',
    dark:'M20.7 14.3A9 9 0 1 1 9.7 3.2a8 8 0 0 0 11 11.1Z',
    device:'M7 3h10q2 0 2 2v14q0 2-2 2H7q-2 0-2-2V5q0-2 2-2Zm3 14h4',
    menu:'M3 8h18M3 16h13',side:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Zm4 0v16',
    right:'M9 6l6 6-6 6',down:'M6 9l6 6 6-6',arrowDown:'M12 4v16m-7-7 7 7 7-7',
    chat:'M7 19l-4 2 1-5a9 9 0 1 1 3 3ZM8 10h8M8 14h5',
    search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
    dots:'M5 12h.2M12 12h.2M19 12h.2',translate:'M2 6h13M8 3v3m4 0Q10 14 3 18M5 10q2 4 6 6m1 5 5-12 5 12m-8-4h6',
    send:'M12 20V4m-7 7 7-7 7 7',mic:'M8.5 5.5a3.5 3.5 0 0 1 7 0v6a3.5 3.5 0 0 1-7 0zM5 11a7 7 0 0 0 14 0M12 18v4m-3 0h6',
    scan:'M3 8V5q0-2 2-2h3m8 0h3q2 0 2 2v3m0 8v3q0 2-2 2h-3M8 21H5q-2 0-2-2v-3M8 8h2v2H8zm6 0h2v2h-2zm-6 6h2v2H8zm6 0h2v2h-2z',
    stop:'M5 5h14v14H5Z',write:'M13 4H6q-3 0-3 3v11q0 3 3 3h11q3 0 3-3v-7M10 11 18 3q1-1 2 0l1 1q1 1 0 2l-8 8-4 1Z',
    shield:'M12 2 21 6V11Q20 19 12 22 4 19 3 11V6ZM8 12l3 3 5-6',
    spark:'M10 3q1 7 8 8-7 1-8 9-1-8-8-9 7-1 8-8ZM19 2v6m-3-3h6M19 16v5m-2.5-2.5h5',
    todo:'m2 6 2 2 4-4m-6 10 2 2 4-4m3-6h10m-10 8h10M11 20h7',
    close:'M6 6l12 12M18 6 6 18',check:'M4 12l5 5L20 6',
    copy:'M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2ZM4 16q-1 0-1-2V5q0-2 2-2h9q2 0 2 1',
    refresh:'M20 5v5h-5m4-2a8 8 0 1 0 .5 7',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
    trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',warn:'M12 4v10m0 5v.3'
  };
  function icon(name){
    const el=document.createElementNS('http://www.w3.org/2000/svg','svg');
    el.setAttribute('viewBox','0 0 24 24');el.classList.add('i');el.setAttribute('aria-hidden','true');
    const path=document.createElementNS(el.namespaceURI,'path');
    path.setAttribute('d',glyphs[name]);
    if(name==='dots') path.setAttribute('stroke-width','3');
    el.append(path);return el;
  }
  function button(cls,caption,symbol,action){
    const b=text('button',cls);b.type='button';
    if(symbol) b.append(icon(symbol));
    if(cls==='icon-btn') label(b,caption);else if(caption)b.append(text('span','',caption));
    b.onclick=action;
    return b;
  }
  function stack(title,note){
    const s=text('span','stack');
    s.append(text('strong','',title)); if(note)s.append(text('small','',note));
    return s;
  }
  function choice(title,note,symbol,action,selected=false){
    const b=button('choice','',symbol,action);
    b.append(stack(title,note));
    if(selected){b.classList.add('selected');b.append(icon('check'));b.setAttribute('aria-pressed','true');}
    return b;
  }
  function captions(){
    all('[data-t]').forEach(el=>{el.textContent=t(el.dataset.t);if(el.dataset.icon)el.prepend(icon(el.dataset.icon));});
    all('[data-label]').forEach(el=>label(el,t(el.dataset.label)));
    all('[data-placeholder]').forEach(el=>el.placeholder=t(el.dataset.placeholder));
    $('pair-qr').alt=t('pair')+' QR';
    $('term').textContent=t($('remember').checked?'keepHint':'tempHint');
  }
  let clockToast;
  function toast(s,scope=''){
    clearTimeout(clockToast);
    const el=$('toast'), target=document.querySelector('dialog[open]')||document.body;
    target.append(el);el.textContent=s;el.hidden=false;el.dataset.scope=scope;
    clockToast=setTimeout(()=>{el.hidden=true;document.body.append(el);},2400);
  }
  function clearDraftHint(){
    if($('toast').dataset.scope==='draft'){
      clearTimeout(clockToast);$('toast').hidden=true;
    }
  }
  let voiceReminder='';
  function setFeedback(s='',replay=false){
    voiceReminder='';
    $('voice-help').hidden=true;
    $('task-feedback').removeAttribute('data-preparing');
    $('feedback-message').textContent=s;
    $('task-feedback').hidden=!s;
    $('retry-task').hidden=!replay;
    label($('dismiss'),t(replay?'dismiss':'close'));
  }
  function flash(el,msg){el.hidden=!msg;el.textContent=msg;}
  async function copy(value,source){
    try{await navigator.clipboard.writeText(value);toast(t('copied'));}
    catch{
      if(source.select){source.hidden=false;source.select();}
      else {const sel=getSelection(),r=document.createRange();r.selectNodeContents(source);sel.removeAllRanges();sel.addRange(r);}
      toast(t('select'));
    }
  }

  const savedScope=prefs.get(scopeKey);
  let scope=manager&&validScope.test(savedScope)?savedScope:'';
  const prefix=()=>manager&&scope?'/owner/'+scope:'';
  const authPath=p=> (p==='authorize'?'':prefix())+'/api/'+p;
  const draftKey=manager?'tiinyGo.managerRoom':'tiinyGo.room';
  let state=null,room=prefs.get(draftKey),chat=null,model='',offline=false,masked=false;
  let working=false,pending=null,reading=null,watching=null,poll,follow=true,sideSignature='',taskSignature='';
  let ownerTimer,confirmAction=null,dialogKey='',dialogId='',taskRevision='',modelExplicit=false;
  const instant=manager?access.owner({copy,ask,perform:deviceAction,button,stack,now:()=>pocketNow(),showDate,refresh}):null;
  let guestId='',guestTimer,guestGeneration=0,guestClosed=false;
  // Cookie + per-tab id must agree, including on reload. An id is not an
  // authorization credential. Never persist the invitation or any content.
  const guestKey='tiinyGo.guestId';
  function pinGuest(id){
    guestId=id;
    try{if(id)sessionStorage.setItem(guestKey,id);else sessionStorage.removeItem(guestKey);}
    catch{ /* If storage is blocked, only this open page can continue. */ }
  }
  const validGuestId=id=>typeof id==='string'&&/^[\w-]{1,40}$/.test(id);
  const guestRequests=new Set();
  const allowed=key=>!guest||state?.client.permissions?.[key]===true;
  const drafts=new Map();
  let taskOptions={},taskFilter='all',tasksLoaded=false,clockOffset=0;
  // Keep the report's editable query with its draft, never with its permission.
  // Only taskOptions goes into the API payload.
  let reportDraft=null;
  const pocketNow=()=>Date.now()+clockOffset;
  const skillFor=id=>state?.skills?.find(s=>s.id===id);
  const isTasks=()=>room==='tasks';
  const last=()=>chat?.turns.at(-1);
  const isActive=()=>!!active(last());
  const modelCare=guest?null:window.setupModelCare({text,stack,button,icon,ask,
    open:()=>openPanel('models'),run:modelAction,recheck:()=>refresh(true)});
  const locked=()=>working||!!pending||dictation.active()||imports.active();
  const canSend=()=>state&&!offline&&!masked&&!locked()&&allowed(isTasks()?'tasks':'chat')&&(isTasks()?tasksLoaded&&(state.device.ready||!!taskOptions.runAt):state.device.models.includes(model)&&!isActive()&&(!room||room===chat?.id));
  const web=window.setupWebSearch({field,text,icon,showDate,updateComposer,provider:()=>guest?null:state?.webSearch?.provider});
  const motion=setupGoMotion($,ui);
  const dictation=window.setupDictation({
    motion,
    canRecord:()=>allowed('voice')&&!isActive()&&!offline&&!masked&&!locked()&&state,
    request,unpair,voiceIssue,showVoiceIssue,
    feedback:setFeedback,updateComposer,toast
  });
  const imports=window.setupImports({
    request,field,updateComposer,toast,feedback:setFeedback,explain,unpair,copy,icon,voiceIssue,voiceError,
    recheck:()=>refresh(true),
    canImport:()=>!!state&&allowed('files')&&!offline&&!masked&&!locked()&&!isActive()&&
      (isTasks()?tasksLoaded:!room||room===chat?.id),
    resetWeb:()=>{
      web.reset();
      if(isTasks()&&reportDraft){reportDraft=null;taskOptions={};paintTaskOptions();}
      clearDraftHint();
    }
  });

  function voicePending(){
    return state.device.asrHint==='wait'||modelCare?.voicePending();
  }
  function voiceIssue(){
    const d=state.device;
    if(d.accessDenied)return t('modelAccess');
    if(!d.online||offline)return t('voiceOffline');
    if(!d.asrReady){
      if(guest)return t(voicePending()?'guestVoicePending':d.asrHint==='check'?'guestVoiceCheck':'noASR');
      return modelCare.voice()||(d.asrModel?
        t('voiceManual').replace('{model}',()=>d.asrModel.split('/').pop()):t('noASR'));
    }
    if(state.tasks.some(active)||state.chats.some(active))return t('voiceBusy');
    return '';
  }
  function voiceError(e){
    // An endpoint failure after recording is not proof of a missing model.
    if(guest&&e.status===403)return t('guestVoiceDenied');
    if(guest&&e.code==='full')return t('guestUploadLimit');
    if(e.code==='asr_unavailable'){
      if(!state.device.online||!state.device.asrReady)return voiceIssue();
      if(!guest&&state.device.asrModel)
        return t('voiceUnknown').replace('{model}',()=>state.device.asrModel.split('/').pop());
    }
    const key={asr_unavailable:'voiceService',asr:'voiceFailed',permission:'voiceAccess',
      asr_timeout:'voiceTimeout',timeout:'voiceTimeout',aborted:'voiceTimeout',network:'voiceNetwork',
      busy:'voiceBusy',slow:'voiceBusy',audio:'shortAudio',silence:'silence',full:'tooMany'}[e.code];
    return t(key||'voiceFailed');
  }
  function showVoiceIssue(error){
    const d=state.device, service=error?.code==='asr_unavailable';
    if(error&&!service)return setFeedback(voiceError(error));
    // The existing connection notice already explains how to reconnect.
    if(!d.online||offline||d.accessDenied){
      if(voiceReminder)setFeedback();
      return;
    }
    const message=service?voiceError(error):voiceIssue();
    if(!message)return;
    if($('feedback-message').textContent!==message)setFeedback(message);
    // A cached "ready" snapshot cannot clear a failed transcription. Wait for
    // a real not-ready → ready transition or an explicit user action.
    voiceReminder=service&&d.asrReady?'service':'waiting';
    $('task-feedback').toggleAttribute('data-preparing',d.online&&!d.asrReady&&!!voicePending());
    const action=$('voice-help');
    action.hidden=!service&&d.asrReady;
    const caption=t(guest?'voiceType':'careDetails');
    if(action.textContent!==caption)action.textContent=caption;
    if(service)refresh(true);
  }
  $('voice-help').onclick=()=>{
    if(!state||masked||offline||locked())return;
    if(guest){setFeedback();field.focus();return;}
    openPanel('models');
  };
  function syncVoice(){
    const d=state.device, mic=$('voice-start');
    const unavailable=allowed('voice')&&!offline&&d.online&&!d.asrReady;
    if(unavailable)mic.dataset.care=voicePending()?'working':'attention';
    else delete mic.dataset.care;
    const caption=t(unavailable?'voiceHelp':'dictate');
    if(mic.title!==caption)label(mic,caption);
    if(!voiceReminder)return;
    if(!allowed('voice'))return setFeedback();
    if(voiceReminder==='service'&&d.online&&d.asrReady&&!offline&&!d.accessDenied)return;
    if(voiceIssue())return showVoiceIssue();
    setFeedback();
    if(!document.hidden&&!document.querySelector('dialog[open]'))toast(t('voiceRestored'));
  }
  function explain(e){
    if(e?.code==='permission')return t(guest?'failure':'modelAccess');
    const k={length:'tooLong',active:'busy',busy:'busy',slow:'busy',model:'modelUnavailable',full:'tooMany',chat_full:'chatFull',
      offline:'noService',stale:'stale',owner:'accessError',invalid:'invalidCode',expired:'invalidCode',pair:'expired',tail_unavailable:'tailUnavailable',
      skill:'skillMissing',schedule:'invalidTime',expired_schedule:'expiredTime',missed:'missed',
      web_query:'webInvalid',web_unavailable:'webUnavailable',web_empty:'webEmpty',web_limit:'webLimit',web_timeout:'webTimeout',
      capacity:'capacity',
      gone:'gone',retired:'gone',truncated:'cut',uncertain:'interrupted',timeout:'timeout',network:'lost',aborted:'timeout'}[e?.code];
    return t(k||'failure');
  }
  function options(payload,signal,audio=false){
    return {method:payload?'POST':'GET',credentials:'same-origin',cache:'no-store',redirect:'error',signal,
      ...(payload?{headers:{'X-Tiiny-Go':'1','Content-Type':audio?'application/octet-stream':'application/json'},body:audio?payload:JSON.stringify(payload)}:{})};
  }
  async function request(path,payload,controller=new AbortController(),id=guestId){
    const audio=path==='transcribe',file=path.startsWith('import/');
    const generation=guestGeneration;
    const closed=()=>guest&&generation!==guestGeneration;
    const opts=options(payload,controller.signal,audio||file);
    if(guest){
      const allowedPath=path==='guest'||path==='state'||path==='overview'||path==='logout'||
        (allowed('chat')&&/^chats\/(send|read|cancel|rename|delete)$/.test(path))||
        (allowed('tasks')&&path==='tasks')||(allowed('voice')&&audio)||
        (allowed('files')&&file);
      if(!allowedPath||path!=='guest'&&!validGuestId(id))throw Object.assign(Error('Unavailable'),{status:403});
      if(path!=='guest')opts.headers={...opts.headers,'X-Tiiny-Guest':id};
      guestRequests.add(controller);
    }
    const timer=setTimeout(()=>controller.abort(),file?85000:audio?35000:payload?16000:10000);
    try{
      const r=await fetch(authPath(path),opts);
      const value=await r.json();
      if(closed())throw Error('Closed');
      if(!r.ok)throw Object.assign(new Error('HTTP'),{status:r.status,code:value.code});
      return value;
    } catch(e) {
      if(closed())throw Object.assign(Error('Closed'),{code:'session_closed'});
      if(e.status)throw e;
      throw Object.assign(new Error('Connection'),{code:controller.signal.aborted?'aborted':'network'});
    } finally{clearTimeout(timer);guestRequests.delete(controller);}
  }
  function show(id){
    const ok=id==='workspace';
    $('entry').hidden=ok;$('workspace').hidden=!ok;
    for(const k of ['boot','locked','unpaired','guest-closed'])$(k).hidden=k!==id;
    $('boot-text').textContent=t(offline?'lost':'checking');
    $('boot-retry').hidden=!offline;
  }
  function hidePanel(){
    if($('panel').open)$('panel').close();
    if(dialogKey==='models')modelCare?.error();
    body.replaceChildren();dialogKey=dialogId=taskRevision='';
  }
  function clearCode(){
    clearInterval(ownerTimer);
    $('pair-link').value='';$('pair-link').hidden=true;$('pair-qr').removeAttribute('src');
    $('pairing').hidden=true;$('fingerprint').textContent='';
  }
  function conceal(){
    dictation.stop();
    modelCare?.sync(null);
    document.documentElement.classList.remove('model-loading');
    resetSignal();
    hidePanel();drawer(false);
    for(const d of all('dialog[open]'))d.close();
    confirmAction=null;clearCode();instant?.clear();$('phones').replaceChildren();
    for(const id of ['messages','task-list','recent-chats'])$(id).replaceChildren();
    $('task-options').hidden=true;
    $('web-fields').hidden=true;
    for(const chip of all('#task-options button')){chip.lastElementChild.textContent='';chip.removeAttribute('title');}
    $('room-title').firstElementChild.textContent='';
    sideSignature=taskSignature='';
    chat=null;document.title='Tiiny Go';
  }
  function unpair(note=''){
    if(guest){
      guestGeneration++;guestClosed=true;pinGuest('');clearInterval(guestTimer);
      for(const controller of guestRequests)controller.abort();
    }
    stopPoll();stopStream();imports.stop();conceal();drafts.clear();
    window.GoAlerts?.reset();web.reset();
    taskOptions={};reportDraft=null;taskFilter='all';tasksLoaded=false;clockOffset=0;
    state=chat=pending=null;modelExplicit=false;working=offline=masked=false;
    field.value='';$('pair-code').value=$('owner-code').value='';$('veil').hidden=true;
    setFeedback();prefs.set(draftKey,'');room='';
    if(manager&&scope&&prefs.get(scopeKey)===scope)prefs.set(scopeKey,'');
    showDeviceName('Tiiny',t('offline'));
    if(guest){
      model='';clearTimeout(clockToast);$('toast').hidden=true;
      for(const id of ['guest-clock','guest-until','toast','task-badge','model-label','confirm-title','confirm-body'])$(id).textContent='';
      $('guest-retry').hidden=true;$('guest-retry').onclick=null;
      guestNote(note==='guestInvalid'||note==='guestFailed'||note==='guestClosing'?note:'guestAgain');
      show('guest-closed');return;
    }
    scope='';show(manager?'locked':'unpaired');
    const message=manager?'owner-message':'pair-message';
    const issue=manager&&note===t('expired')?t('ownerExpired'):note;
    flash($(message),issue);
    if(issue&&secure)$(manager?'owner-code':'pair-code').focus();
  }
  function guestNote(key){
    $('guest-closed-note').dataset.t=key;$('guest-closed-note').textContent=t(key);
  }
  async function endGuest(id){
    // Clear locally first. The old id may only be used to retry this logout,
    // never to end a new guest's session if cookies changed in another tab.
    unpair('guestClosing');
    const generation=guestGeneration;
    try{await request('logout',{},new AbortController(),id);}
    catch(e){
      if(generation!==guestGeneration)return;
      if(e.status!==401){
        guestNote('guestUnconfirmed');$('guest-retry').hidden=false;
        $('guest-retry').onclick=()=>endGuest(id);return;
      }
    }
    if(generation===guestGeneration)guestNote('guestAgain');
  }
  function guestTick(){
    if(!state)return;
    const left=state.client.expiresAt-pocketNow();
    if(left<=0)return unpair();
    const text=access.clock(left);
    if($('guest-clock').textContent!==text)$('guest-clock').textContent=text;
    $('guest-status').classList.toggle('ending',left<300000);
  }
  function guestPanel(){
    const client=state.client,card=text('div','guest-card');
    card.append(icon('clock'),stack(access.guestName(client),t('expires')+' '+showDate(client.expiresAt)));
    const end=button('secondary full danger',t('guestLogout'),null,()=>{
      ask(t('guestLogoutAsk'),t('guestLogoutBody'),t('guestLogout'),()=>endGuest(client.id));
    });
    end.id='guest-logout';
    const features=text('p','sub');features.id='guest-features';
    body.append(card,text('h3','',t('guestFeatures')),features,
      text('p','sub',t('guestPrivacy')),text('p','sub',t('guestCloud')),end);
    guestFeatures();
  }
  function guestFeatures(){
    const {client:{permissions:p},device:d}=state;
    const features=access.grants({...p,chat:p.chat&&!!d.models.length,tasks:p.tasks&&d.ready,
      voice:p.voice&&d.asrReady});
    const note=!d.online?t('noService'):p.voice&&!d.asrReady?voiceIssue():'';
    const summary=[d.online&&features,note].filter(Boolean).join(' · ')||t('noModel');
    if($('guest-features').textContent!==summary)$('guest-features').textContent=summary;
  }
  async function authorize(code){
    if(working)return;
    if(!secure)return unpair(t('requireHttps'));
    const invalid=manager?'ownerInvalid':'invalidCode';
    if(!codePattern.test(code))return unpair(guest?'guestInvalid':t(invalid));
    const generation=guestGeneration;
    working=true;show('boot');stopPoll();
    try{
      const data=await request(manager?'authorize':guest?'guest':'pair',{code});
      if(guest){
        if(!data.ok||!validGuestId(data.id))return unpair('guestInvalid');
        pinGuest(data.id);
      }
      if(manager){
        if(!validScope.test(data.scope))throw new Error('Invalid session');
        scope=data.scope;prefs.set(scopeKey,scope);
      }
    }catch(e){
      if(generation===guestGeneration)unpair(guest?(e.status?'guestInvalid':'guestFailed'):t(e.status?invalid:'connectFailed'));
      return;
    }finally{if(generation===guestGeneration)working=false;}
    refresh(true);
  }
  function stopPoll(){clearTimeout(poll);reading?.abort();reading=null;}
  function stopStream(){
    watching?.controller.abort();
    if(watching?.frame)cancelAnimationFrame(watching.frame);
    watching=null;
  }
  // Group network bursts into one frame. A stream can be superseded by an
  // authenticated snapshot, a cancellation or a change of conversation.
  function queueTurn(current){
    if(current.frame)return;
    current.frame=requestAnimationFrame(()=>{
      current.frame=0;
      if(current.turn!==last()||masked||document.hidden||offline)return;
      paintTurn(current.turn);
      if(!active(current.turn))updateComposer();
      scrollIfNeeded();
    });
  }
  function schedule(wait){
    clearTimeout(poll);
    if(document.hidden||guestClosed||(!state&&!offline))return;
    const quick=offline||pending||state?.pairing||state?.tasks.some(active)||state?.chats.some(active);
    const inviting=state?.instant?.status==='starting'||state?.instant?.invite;
    poll=setTimeout(()=>refresh(),wait??((inviting||modelCare?.moving())&&!offline?1000:guest?(quick&&!offline?950:2500):quick?2000:7000));
  }
  function veil(){
    if(!state||manager)return;
    masked=true;conceal();
    $('veil').hidden=false;$('veil-msg').textContent=t(offline?'lost':'trying');
    $('veil-retry').hidden=!offline;
    $('guest-offline-end').hidden=!guest||!offline;
    $('main').inert=false;$('room').inert=true;$('toolbar').inert=true;
    $('side').inert=true;
  }
  function failedRead(e){
    if(e.status===401||guest&&e.status===403)return unpair(state||manager&&scope?t('expired'):'');
    offline=true;stopStream();dictation.stop();imports.suspend();
    if(!state)show('boot');
    else if(!manager)veil();
    else{clearCode();paintState();}
  }
  function watchTurn(turn){
    if(guest||!active(turn)||document.hidden||offline||masked||watching?.turn===turn)return;
    stopStream();
    const current=watching={controller:new AbortController(),turn};
    const timer=setTimeout(()=>current.controller.abort(),53000);
    (async()=>{
      try{
        const r=await fetch(authPath('chats/stream'),options({id:turn.id,chatId:room},current.controller.signal));
        if(watching!==current)return;
        if(r.status===401)return unpair(t('expired'));
        if(!r.ok||!r.body)throw Error('Unavailable');
        const reader=r.body.getReader(),decoder=new TextDecoder();
        let buffer='';
        while(watching===current){
          const part=await reader.read();
          if(part.done||watching!==current)break;
          buffer+=decoder.decode(part.value,{stream:true});
          const packets=buffer.split('\n\n');
          buffer=packets.pop();
          for(const packet of packets){
            if(!packet.startsWith('data: '))continue;
            const v=JSON.parse(packet.slice(6));
            for(const key of ['webQuery','webProvider','sources','searchedAt'])if(v[key]!=null)turn[key]=v[key];
            turn.result=(v.reset?'':turn.result)+v.delta;turn.status=v.status;turn.error=v.error;
            queueTurn(current);
            if(!active(turn))break;
          }
        }
      }catch{ /* Resume from a read of the durable turn. Never re-submit. */ }
      finally{
        clearTimeout(timer);
        if(watching===current){watching=null;schedule(active(turn)?520:60);}
      }
    })();
  }
  async function refresh(force=false){
    if(guestClosed||manager&&!scope||!secure)return;
    if(guest&&state&&state.client.expiresAt<=pocketNow())return unpair();
    if(working||document.hidden){schedule();return;}
    stopPoll();
    const current=reading=new AbortController(),startedAt=Date.now();
    try{
      const next=await request(isTasks()||guest&&!state?'state':'overview',null,current);
      if(current!==reading)return;
      if(guest){
        delete next.modelCare;
        const c=next.client,p=c?.permissions;
        if(c?.role!=='guest'||!guestId||c.id!==guestId||
           !Number.isFinite(c.expiresAt)||!Number.isFinite(next.now)||c.expiresAt<=next.now||
           !p||p.chat!==true&&p.tasks!==true)return unpair();
        if(p.chat!==true){next.chats=[];room='tasks';}
        if(p.tasks!==true)next.tasks=[];
      }
      if(!Array.isArray(next.chats)||!Array.isArray(next.device?.models)||next.client.role!==(manager?'owner':guest?'guest':'phone'))throw Error('State');
      const prev=state, wasMasked=masked;
      let selected=next.chats.find(c=>c.id===room);
      const was=prev?.chats.find(c=>c.id===room);
      let detail;
      if(selected && (force||!chat||(!watching&&(selected.updatedAt!==was?.updatedAt||selected.count!==chat.turns.length||selected.status!==last()?.status||active(selected))))){
        detail=(await request('chats/read',{chatId:room},current)).chat;
        if(current!==reading)return;
      }
      if(!selected&&room&&!isTasks()&&!pending){
        imports.stop();
        drafts.delete(room);stopStream();web.reset();chat=null;room='';prefs.set(draftKey,'');field.value=drafts.get('')||'';
        if(prev)toast(t('gone'));
      }
      if(detail){stopStream();chat=detail;}
      if(chat&&selected)chat.title=selected.title;
      if(!modelExplicit && (!model||!prev||!prev.device.models.includes(model)||!next.device.models.includes(model))){
        const preferred=chat?.model||prefs.get('tiinyGo.model');
        model=next.device.models.includes(preferred)?preferred:next.device.models[0]||'';
      }
      state=next;offline=masked=false;tasksLoaded=isTasks();
      if(Number.isFinite(next.now))clockOffset=next.now-(guest?startedAt:Date.now());
      if(guest&&!prev){
        guestTimer=setInterval(guestTick,500);guestTick();
        if(guestClosed)return;
      }
      $('veil').hidden=true;$('side').inert=$('toolbar').inert=$('room').inert=false;
      show('workspace');
      if(pending){
        const found=isTasks()?state.tasks.some(x=>x.id===pending.id):chat?.turns.some(x=>x.id===pending.id);
        if(found){
          if(isTasks())resetTaskDraft();
          pending=null;field.value='';web.reset();setFeedback();
        }
        else {setFeedback(t('unknown'),true);}
      }
      paintState();
      // Audio import hints depend on the just-synchronized model snapshot.
      imports.update(next,true);
      if(detail||!prev||wasMasked||force||!room)paintRoom();
      window.GoAlerts?.sync(state);
      if(manager&&prev){
        const joined=prev.pairing&&!next.pairing&&next.phones?.some(p=>!prev.phones?.some(o=>o.id===p.id));
        const admitted=prev.instant?.invite&&next.instant?.guests?.some(p=>!prev.instant.guests?.some(o=>o.id===p.id));
        if(joined)toast(t('paired'));
        if($('devices').open&&(pairingRoute==='instant'?admitted:joined))signalJoined();
      }
      if(isActive())watchTurn(last());
    }catch(e){
      if(current!==reading)return;
      if(e.code==='gone'){go('');return;}
      failedRead(e);
    }finally{
      if(reading===current){reading=null;schedule();}
    }
  }

  // Navigation keeps unsent drafts only in this tab. A saved ID can only reopen an authorized chat.
  function drawer(open){
    $('workspace').classList.toggle('drawer',open&&phoneWidth.matches);
    $('main').inert=open&&phoneWidth.matches;
    $('unfold').setAttribute('aria-expanded',String(open));
    if(open)$('fold').focus();
  }
  function go(target,{transfer=false,replace=false}={}){
    if(!state||locked()||!allowed(target==='tasks'?'tasks':'chat'))return;
    if(target==='tasks'&&isTasks()){drawer(false);hidePanel();return;}
    if(target===room&&room){drawer(false);hidePanel();return;}
    const old=field.value;
    if(!old)transfer=false;
    if(transfer&&!replace&&old!==drafts.get(target)&&(drafts.get(target)||(target==='tasks'&&Object.keys(taskOptions).length))){
      ask(t('replace'),t('replaceText'),t('replaceOK'),()=>go(target,{transfer,replace:true}));return;
    }
    clearDraftHint();stopStream();stopPoll();drawer(false);hidePanel();setFeedback();web.reset();
    if(transfer&&target==='tasks'&&replace){taskOptions={};reportDraft=null;}
    if((!transfer||isTasks())&&old&&target!==room)drafts.set(room,old);
    else drafts.delete(room);
    room=target;chat=null;follow=true;modelExplicit=false;tasksLoaded=false;
    if(isTasks()){$('empty').hidden=true;feed.scrollTop=0;}
    field.value=transfer?old:drafts.get(target)||'';
    drafts.delete(target);prefs.set(draftKey,room);
    const preferred=state.chats.find(c=>c.id===room)?.model||prefs.get('tiinyGo.model');
    model=state.device.models.includes(preferred)?preferred:state.device.models[0]||'';
    $('messages').replaceChildren();$('task-list').replaceChildren();taskSignature=sideSignature='';
    paintState();paintRoom();refresh(true);
    if(!room&&!phoneWidth.matches)field.focus();
  }
  function navRow(c){
    const el=text('div','recent-item'+(c.id===room?' active':''));
    const b=button('',c.title,null,()=>go(c.id));
    b.title=c.title;b.dataset.chat=c.id;
    if(active(c))b.prepend(text('i','pulse'));
    el.append(b,button('icon-btn',t('chatOptions'),'dots',()=>openPanel('options',c.id)));
    return el;
  }
  function showDeviceName(username,status){
    const name=typeof username==='string'&&username.trim()||'Tiiny';
    for(const el of all('.device-name')){
      if(el.textContent!==name)el.textContent=name;
      el.title=name;
    }
    label($('device-open'),name+' · '+status+' · '+t('devices'));
  }
  function paintState(){
    const d=state.device,connected=d.online&&!offline;
    const status=t(offline?'offline':connected?'online':'noService');
    const shown=isTasks()?d.model:model;
    const short=shown?.split('/').pop()||t('models');
    $('model-label').textContent=short;
    label($('model-open'),t('models')+' · '+short);
    $('device-dot').classList.toggle('online',connected);
    if(guest){
      $('guest-until').textContent=t('expires')+' '+new Date(state.client.expiresAt).toLocaleTimeString(person(),{hour:'2-digit',minute:'2-digit'});
      $('guest-info').hidden=$('guest-status').hidden=false;
      $('tasks-nav').hidden=!allowed('tasks');
      for(const node of all('.nav.new,#search-open,.recent,#recent-chats'))node.hidden=!allowed('chat');
      $('mode-open').hidden=!allowed('chat')||!allowed('tasks');
      $('imports-open').hidden=!allowed('files');
      $('import-choose-audio').hidden=!allowed('voice')||!allowed('files');
      $('import-audio').disabled=$('import-choose-audio').hidden;
    }
    const queue=state.tasks.filter(active).length;
    flash($('task-badge'),queue?String(queue):'');
    $('tasks-nav').classList.toggle('active',isTasks());
    document.querySelector('.nav.new').classList.toggle('active',!room);
    const sig=JSON.stringify([room,ui.locale,state.chats]);
    if(sig!==sideSignature){
      sideSignature=sig;
      const rows=state.chats.map(navRow);
      $('recent-chats').replaceChildren(...(rows.length?rows:[text('p','minor',t('noChats'))]));
    }
    const blocked=modelCare?.sync(state,{owner:manager&&validScope.test(scope),tasks:isTasks(),model,offline,working});
    const activity=modelCare?.activity()||'';
    document.documentElement.classList.toggle('model-loading',!!activity);
    const side=$('side-status');
    if(side.textContent!==(activity||status)||!side.childElementCount)
      side.replaceChildren(text('i','dot'+(connected?' online':'')),activity||status);
    showDeviceName(d.username,activity?status+' · '+activity:status);
    const taskNote=d.ready?'':d.models.includes(d.model)?t('careAgent'):t('noTaskModel');
    const note=blocked?'':offline?t('lost'):d.accessDenied?t('modelAccess'):!d.online?t('noService'):isTasks()?taskNote:
      !d.models.length?t('noModel'):!d.models.includes(model)?t('modelUnavailable'):'';
    $('connection-message').textContent=note;$('connection').hidden=!note;
    if($('devices').open)renderDevices();
    $('tasks-loading').hidden=!isTasks()||tasksLoaded||offline;
    if(isTasks()&&tasksLoaded)renderTasks();
    if(dialogKey==='schedule')updatePocketTime();
    if(dialogKey==='options'&&!state.chats.some(c=>c.id===dialogId))hidePanel();
    if(dialogKey==='models')modelPanel();
    if(guest&&dialogKey==='guestSession')guestFeatures();
    syncVoice();
    dictation.check(d,allowed('voice'));
    paintTaskOptions();
    updateComposer();
  }
  function updateComposer(){
    const len=Array.from(field.value).length;
    const loading=!!room&&!isTasks()&&!chat&&!pending;
    field.readOnly=locked()||loading;
    imports.update(masked||offline?null:state);
    const report=isTasks()&&reportDraft;
    web.update({daily:isTasks()&&taskOptions.repeat==='daily',masked,report});
    if(report&&!masked&&web.query()!==undefined)report.query=$('web-query').value;
    $('report-hint').hidden=!report||masked||web.query()!==undefined;
    const meeting=isTasks()&&taskOptions.skillId===meetingId;
    field.placeholder=t(meeting?(!allowed('voice')?'meetingText':'meetingPlaceholder'):isTasks()?'taskPlaceholder':!room?'placeholder':'follow');
    field.setAttribute('aria-invalid',String(len>6000));
    $('task-count').textContent=len+'/6000';$('task-count').hidden=len<5300;
    $('task-count').classList.toggle('danger',len>6000);
    const incompleteSearch=web.query()===''||!!report&&web.query()===undefined;
    $('task-submit').disabled=!canSend()||!field.value.trim()||len>6000||incompleteSearch||promptOnly();
    label($('task-submit'),t(isTasks()?'sendTask':'send'));
    $('task-submit').hidden=isActive();
    $('cancel-reply').hidden=!isActive();
    $('cancel-reply').disabled=working||offline;
    $('voice-start').hidden=isActive()||!allowed('voice');
    $('voice-start').disabled=offline||field.readOnly;
    $('mode-open').disabled=locked();
    $('retry-task').disabled=working||offline||!!pending?.webQuery&&pending.webQuery!==web.query();
    $('skills-open').disabled=$('schedule-open').disabled=field.readOnly||!tasksLoaded;
    for(const starter of all('[data-starter]'))starter.disabled=field.readOnly||!tasksLoaded;
    for(const chip of all('#task-options button'))chip.disabled=field.readOnly;
    const selected=!room&&currentPrompt();
    all('[data-example]').forEach(b=>{
      b.disabled=field.readOnly;
      b.setAttribute('aria-pressed',String(selected?.key===b.dataset.example));
    });
    $('task-text').style.height='auto';
    if(!field.hidden)field.style.height=field.scrollHeight+2+'px';
  }
  function paintRoom(){
    $('room').classList.toggle('welcome',!room);
    $('messages').hidden=!room||isTasks();
    $('tasks').hidden=!isTasks();
    $('room-head').hidden=!chat;
    $('room-title').firstElementChild.textContent=chat?.title||'';
    $('mode-icon').replaceChildren(icon(isTasks()?'list':'chat'));
    $('mode-label').textContent=t(isTasks()?'tasks':'chat');
    $('quick-tasks').hidden=!!room||!allowed('tasks');
    $('quick-new').hidden=!room||!allowed('chat');
    $('quick-new').classList.toggle('to-chat',isTasks());
    $('suggestions').hidden=!!room;
    $('task-actions').hidden=!isTasks();
    if(chat){
      // Guest access reads snapshots. Reuse the actual article nodes so a
      // polling update does not erase selections, focus or code scroll offsets.
      const list=$('messages');
      let cursor=list.firstElementChild;
      for(const turn of chat.turns){
        const previous=$('turn-'+turn.id);
        const reuse=previous?.parentNode===list&&previous._prompt===turn.text;
        const node=reuse?previous:turnNode(turn);
        if(reuse)paintTurn(turn,node);
        if(node!==cursor)list.insertBefore(node,cursor);
        cursor=node.nextElementSibling;
      }
      while(cursor){const next=cursor.nextElementSibling;cursor.remove();cursor=next;}
    }else if(room&&!isTasks()&&!pending){
      const loading=text('span','loading-turn');
      loading.setAttribute('role','status');
      loading.setAttribute('aria-label',t('checking'));
      loading.append(activityPixels());
      $('messages').replaceChildren(loading);
    }
    updateComposer();scrollIfNeeded();
  }
  let scrollFrame=0;
  function scrollIfNeeded(){
    if(scrollFrame)return;
    scrollFrame=requestAnimationFrame(()=>{
      scrollFrame=0;
      const selection=window.getSelection();
      if(selection&&!selection.isCollapsed&&feed.contains(selection.anchorNode))follow=false;
      if(follow&&!isTasks())feed.scrollTop=feed.scrollHeight;
      $('bottom').hidden=!room||isTasks()||feed.scrollHeight-feed.clientHeight-feed.scrollTop<52;
    });
  }
  function edit(value,task){
    const put=()=>{
      if(task){
        taskOptions=task.skillId?{skillId:task.skillId}:{};
        reportDraft=reportType(task)?{query:task.webQuery,prompt:task.text}:null;
        paintTaskOptions();
      }
      hidePanel();web.reset();field.value=value;setFeedback();updateComposer();
      if(task?.runAt)toast(t('reuseHint'));
      field.focus();field.setSelectionRange(value.length,value.length);
    };
    if(locked())return;
    if((field.value.trim()&&field.value!==value)||(task&&Object.keys(taskOptions).length))ask(t('replace'),t('replaceText'),t('replaceOK'),put);
    else put();
  }
  function activityPixels(){
    const dots=text('span','activity-pixels');
    dots.setAttribute('aria-hidden','true');
    dots.append(text('i'),text('i'),text('i'));
    return dots;
  }
  // Follow only the last branch of a formatted reply. Don't insert text or
  // change child indices, selections, code scroll or the parser checkpoint.
  function streamTip(block){
    if(!block||block.tagName==='HR')return null;
    if(block.matches('ul,ol,blockquote'))return streamTip(block.lastElementChild);
    if(block.tagName==='LI'&&block.lastChild?.matches?.('ul,ol'))return streamTip(block.lastChild);
    if(block.classList.contains('code-box'))return block.querySelector('.code-head > span');
    if(block.classList.contains('table-wrap')){
      const table=block.firstElementChild;
      const row=table.tBodies[0]?.lastElementChild||table.tHead?.lastElementChild;
      let cell=row?.lastElementChild;
      while(cell?.previousElementSibling&&!cell.firstChild)cell=cell.previousElementSibling;
      return cell;
    }
    return block;
  }
  function turnNode(turn){
    const node=text('article','turn');
    node.id='turn-'+turn.id;
    node._prompt=turn.text;
    const question=text('div','question',turn.text);question.dir='auto';
    const answer=text('div','answer'),logo=text('img');logo.src='/mark.svg';logo.alt='';
    const content=text('div'),note=text('div','minor turn-note');
    note.setAttribute('role','status');
    content.append(text('strong','who','Tiiny Go'),text('div','rich'),note,text('div','answer-tools'));
    answer.append(logo,content);node.append(question,answer);
    paintTurn(turn,node);return node;
  }
  function paintTurn(turn,node=$('turn-'+turn.id)){
    if(!node)return;
    const signature=[turn.status,turn.result,turn.error,turn.model,turn.searchedAt,turn.webQuery,ui.locale,turn.webProvider,
      turn.sources?JSON.stringify(turn.sources):''];
    if(node._shown&&signature.every((v,i)=>v===node._shown[i]))return;
    const part=node.querySelector('.rich'),note=node.querySelector('.turn-note'),tools=node.querySelector('.answer-tools');
    const live=active(turn);
    node.dataset.status=turn.status;
    part.classList.toggle('typing',!!live);
    if(live)window.TiinyFormat.stream(part,turn.result||'',ui.locale);
    else{
      node.querySelector('.web-sources,.web-meta')?.remove();
      const sources=web.result(turn,part);
      if(sources)note.after(sources);
    }
    // The first packet can contain only Markdown delimiters. Keep the cue
    // until there's a rendered block, outside the formatter's patch tree.
    const tip=live?streamTip(part.lastElementChild):null;
    if(tip!==node._tip){
      node._tip?.removeAttribute('data-stream-tip');
      tip?.setAttribute('data-stream-tip','');
      node._tip=tip;
    }
    const waiting=live&&!part.firstChild;
    if(waiting!==node.classList.contains('awaiting')){
      node.classList.toggle('awaiting',waiting);
      const byline=node.querySelector('.who');
      if(waiting)byline.append(activityPixels());
      else byline.querySelector('.activity-pixels')?.remove();
    }
    const searching=turn.webQuery&&turn.status==='running'&&!turn.searchedAt;
    const info=live?waiting?t(searching?'webWaiting':turn.status):'':turn.error?explain({code:turn.error}):turn.status==='done'?'':t(turn.status);
    flash(note,info);tools.hidden=live;
    node._shown=signature;
    if(live)return;
    tools.replaceChildren();
    if(turn.result)tools.append(button('icon-btn',t('copy'),'copy',()=>copy(turn.result,part)));
    tools.append(button('icon-btn',t('edit'),'write',()=>edit(turn.text)),text('span','ellipsis',turn.model.split('/').pop()));
  }
  const prompts=['summary','todo','translate','ideas','writing'].map(key=>({
    key, prefix:t(key+'Prompt')+'\n\n'
  }));
  const currentPrompt=()=>prompts.find(p=>field.value.startsWith(p.prefix));
  const promptOnly=()=>field.value.trim()===currentPrompt()?.prefix.trim();
  function example(k){
    if(locked())return;
    clearDraftHint();
    const known=currentPrompt();
    const original=known?field.value.slice(known.prefix.length):field.value;
    field.value=(known?.key===k?'':t(k+'Prompt')+'\n\n')+original;
    updateComposer();field.focus();field.setSelectionRange(field.value.length,field.value.length);
    if(field.value&&!original)toast(t(['ideas','writing'].includes(k)?k+'Hint':'exampleHint'),'draft');
    setFeedback();
  }
  const meetingId='meeting-action-items';
  const reportLabels=new Map(['brief','industry'].map(key=>[t(key+'Draft'),key]));
  const reportType=task=>task.webQuery&&reportLabels.get(task.text);
  function tomorrowMorning(){
    const date=new Date(pocketNow());
    date.setDate(date.getDate()+1);date.setHours(9,0,0,0);
    return date;
  }
  function startTask(key){
    if(guest||!isTasks()||!tasksLoaded||locked()||masked)return;
    if(key==='schedule')return openPanel('schedule');
    if(key==='meeting'){
      if(!skillFor(meetingId))return setFeedback(t('skillMissing'));
      // Keep pasted notes, never put them into an external search by default.
      const choose=()=>{
        if(!isTasks()||!tasksLoaded||locked()||masked)return;
        if(reportDraft&&field.value.startsWith(reportDraft.prompt))
          field.value=field.value.slice(reportDraft.prompt.length).trimStart();
        reportDraft=null;web.reset();
        applyOptions({skillId:meetingId});
        field.focus();
      };
      if(reportDraft||taskOptions.runAt||web.query()!==undefined||taskOptions.skillId&&taskOptions.skillId!==meetingId)
        return ask(t('meeting'),t(reportDraft?'meetingFromReport':'meetingReset'),t('useMeeting'),choose);
      return choose();
    }
    if(!state.webSearch?.provider)return setFeedback(t('webUnavailable'));
    openPanel(key);
  }
  function reportPanel(key){
    const provider=state.webSearch.provider;
    const input=text('textarea'),title=text('label','run-label',t('webQuery'));
    input.rows=1;
    input.id=title.htmlFor='starter-query';input.autocomplete='off';input.spellcheck=false;
    input.dir='auto';input.enterKeyHint='done';input.setAttribute('autocorrect','off');
    if(key==='brief')input.value=t('briefQuery');
    else input.placeholder=t('industryQuery');
    const time=text('div','starter-time');
    time.append(icon('clock'),text('span','',t('starterTime')));
    const consent=text('label','switch'),allow=text('input');
    allow.type='checkbox';allow.id='starter-consent';allow.autocomplete='off';
    consent.append(allow,text('span','',t('starterWeb').replace('{provider}',()=>provider)));
    const error=text('p','danger minor');
    error.id='starter-error';error.setAttribute('role','alert');input.setAttribute('aria-describedby',error.id);
    const put=()=>{
      if(dialogKey!==key||!isTasks()||!tasksLoaded||masked||locked()||!allow.checked)return;
      if(!web.prepare(provider,input.value.trim()))return flash(error,t('webChange'));
      field.value=t(key+'Draft');
      reportDraft={prompt:field.value,query:input.value.trim()};
      applyOptions({runAt:+tomorrowMorning(),repeat:'daily',timezone:localZone()});
    };
    const create=button('primary full',t('makeDraft'),'write',()=>{
      if(field.value.trim()||Object.keys(taskOptions).length||web.query()!==undefined)
        ask(t('replace'),t('replaceTask'),t('replaceOK'),put);
      else put();
    });
    create.id='starter-apply';
    const check=()=>{
      const q=input.value.trim(),valid=web.valid(q);
      create.disabled=!allow.checked||!valid;
      flash(error,!valid&&input.value?t(web.credential(q)?'webCredential':'webInvalid'):'');
      input.setAttribute('aria-invalid',String(!error.hidden));
    };
    input.oninput=()=>{
      input.style.height='auto';input.style.height=input.scrollHeight+2+'px';
      allow.checked=false;check();
    };
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();allow.focus();}};
    allow.onchange=check;check();
    body.append(text('p','sub',t(key+'Intro')),title,input,error,time,consent,text('p','minor',t('starterReview')),create);
  }

  // Only the composer owns an unsent plan. Accepted and historical runs are immutable.
  function resetTaskDraft(){
    taskOptions={};reportDraft=null;taskFilter='all';feed.scrollTop=0;
  }
  const skillName=s=>s.name;
  const skillDescription=s=>s.description;
  const localZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
  function when(task,full=false){
    const zone=task.timezone||localZone();
    const parts={month:'short',day:'numeric',hourCycle:'h23',hour:'2-digit',minute:'2-digit'};
    if(full||new Date(task.runAt).getFullYear()!==new Date(pocketNow()).getFullYear())parts.year='numeric';
    let date;
    try{date=new Date(task.runAt).toLocaleString(person(),{...parts,timeZone:zone});}
    catch{return showDate(task.runAt);}
    if(full||zone!==localZone())date+=' · '+zone;
    return task.repeat==='daily'?t('daily')+' · '+date:date;
  }
  function paintTaskOptions(){
    const {skillId,runAt}=taskOptions,skill=skillFor(skillId);
    $('task-options').hidden=!isTasks()||masked||!(skillId||runAt);
    if(!isTasks()||masked)return;
    for(const [id,value] of [['skill-chip',skillId&&(skill?skillName(skill):skillId)],['time-chip',runAt&&when(taskOptions)]]){
      const chip=$(id);
      chip.hidden=!value;
      chip.lastElementChild.textContent=chip.title=value||'';
    }
    $('skill-chip').classList.toggle('danger',!!skillId&&tasksLoaded&&!skill);
    $('time-chip').classList.toggle('danger',!!runAt&&runAt<=pocketNow());
    $('skills-open').setAttribute('aria-pressed',String(!!skillId));
    $('schedule-open').setAttribute('aria-pressed',String(!!runAt));
  }
  function applyOptions(options){
    taskOptions=options;
    hidePanel();setFeedback();paintTaskOptions();updateComposer();
  }
  function skillPanel(){
    const skills=state.skills||[],list=text('div','skill-list');
    const select=id=>{
      const options={...taskOptions};
      if(id)options.skillId=id;else delete options.skillId;
      applyOptions(options);
    };
    const none=choice(t('noSkill'),'','list',()=>select(''),!taskOptions.skillId);
    none.dataset.skill='';
    body.append(text('p','sub',t('skillHelp')),none);
    if(taskOptions.skillId&&!skillFor(taskOptions.skillId))body.append(text('p','warning',t('skillMissing')));
    const query=text('input');query.type='search';query.placeholder=t('skillSearch');label(query,t('skillSearch'));
    if(skills.length>6)body.append(query);
    query.oninput=()=>{
      list.replaceChildren();
      const term=query.value.trim().toLowerCase();
      for(const s of skills){
        if(term&&![s.name,s.description,s.id].join(' ').toLowerCase().includes(term))continue;
        const item=choice(skillName(s),skillDescription(s),'blocks',()=>select(s.id),taskOptions.skillId===s.id);
        item.dataset.skill=s.id;
        if(s.source)item.querySelector('strong').append(text('small','skill-provider',s.source));
        list.append(item);
      }
      if(!list.childElementCount)list.append(text('p','sub',t(term?'nothing':'noSkills')));
    };
    query.oninput();body.append(list);
    const tools=text('div','actions prompt-tools');
    for(const key of ['summary','todo','translate']){
      const item=button('',t(key),key==='summary'?'spark':key,()=>{hidePanel();example(key);});
      item.dataset.prompt=key;item.setAttribute('aria-pressed',String(currentPrompt()?.key===key));
      tools.append(item);
    }
    body.append(text('h3','',t('promptTools')),text('p','minor',t('promptHelp')),tools);
  }
  // datetime-local has no offset. Interpret it in the browser zone and keep that
  // IANA zone with the epoch for recurring tasks, even across DST changes.
  function localInput(date){
    const two=n=>String(n).padStart(2,'0');
    return date.getFullYear()+'-'+two(date.getMonth()+1)+'-'+two(date.getDate())+'T'+two(date.getHours())+':'+two(date.getMinutes());
  }
  function updatePocketTime(){
    $('pocket-time').textContent=t('pocketTime')+' · '+when({runAt:pocketNow()},true);
  }
  function schedulePanel(){
    const fieldLabel=text('label','run-label',t('runTime')),input=text('input');
    input.id=fieldLabel.htmlFor='run-at';input.type='datetime-local';input.required=true;
    const region=localZone(),now=pocketNow();
    input.min=localInput(new Date(now+60000));
    input.value=localInput(new Date(taskOptions.runAt||now+10*60000));
    const quick=text('div','quick-times'),repeats=text('div','seg'),error=text('p','warning');
    const hint=text('p','minor',t('dailyHint'));
    let repeat=taskOptions.repeat||'once';
    input.oninput=()=>{error.hidden=true;input.removeAttribute('aria-invalid');};
    for(const [key,minutes] of [['inTen',10],['inHour',60],['tomorrow',0]]){
      quick.append(button('',t(key),null,()=>{
        const date=minutes?new Date(pocketNow()+minutes*60000):tomorrowMorning();
        input.value=localInput(date);input.oninput();
      }));
    }
    function select(key){
      repeat=key;
      for(const b of repeats.children){
        b.classList.toggle('selected',b.dataset.repeat===key);
        b.setAttribute('aria-pressed',String(b.dataset.repeat===key));
      }
      hint.hidden=repeat!=='daily';
    }
    repeats.setAttribute('role','group');label(repeats,t('repeat'));
    for(const key of ['once','daily']){
      const b=button('',t(key==='once'?'runOnce':key),null,()=>select(key));
      b.dataset.repeat=key;repeats.append(b);
    }
    select(repeat);
    error.hidden=true;error.setAttribute('role','alert');
    const save=button('primary full',t('setTime'),'check',()=>{
      const date=new Date(input.value);
      if(!Number.isFinite(+date)||localInput(date)!==input.value||region!==localZone()||+date<=pocketNow()){
        flash(error,t(+date<=pocketNow()?'expiredTime':'invalidTime'));
        input.setAttribute('aria-invalid','true');input.focus();return;
      }
      applyOptions({...taskOptions,runAt:+date,repeat,timezone:region});
      if(!field.value.trim()){toast(t('addTaskText'),'draft');field.focus();}
    });
    save.id='schedule-save';
    const controls=text('div','dual');
    if(taskOptions.runAt){
      const clear=button('secondary',t('clearTime'),null,()=>applyOptions(taskOptions.skillId?{skillId:taskOptions.skillId}:{}));
      clear.id='schedule-clear';controls.append(clear);
    }
    controls.append(save);
    const current=text('p','minor');current.id='pocket-time';
    body.append(fieldLabel,input,quick,current,text('h3','',t('repeat')),repeats,hint,error,controls);
    updatePocketTime();
  }
  const taskStatus=task=>t(({running:'working',cancelled:'planCancelled'})[task.status]||task.status);
  const taskGroup=task=>active(task)?'active':task.status==='scheduled'?'scheduled':'history';
  const taskTime=task=>task.finishedAt||task.startedAt||task.createdAt;
  function taskSkill(task){
    const skill=skillFor(task.skillId);
    return skill?skillName(skill):task.skillId;
  }
  const revision=j=>[j.id,j.status,j.finishedAt,j.runAt,j.errorCode,j.scheduleError,taskSkill(j),j.searchedAt,j.webQuery];
  function renderTasks(){
    const rev=JSON.stringify([ui.locale,taskFilter,state.tasks.map(revision)]);
    if(rev===taskSignature)return;
    taskSignature=rev;
    for(const b of all('[data-filter]'))b.setAttribute('aria-pressed',String(b.dataset.filter===taskFilter));
    const rank={active:0,scheduled:1,history:2};
    const filtered=state.tasks.filter(j=>taskFilter==='all'||taskGroup(j)===taskFilter);
    filtered.sort((a,b)=>rank[taskGroup(a)]-rank[taskGroup(b)]||
      (a.status==='scheduled'?a.runAt-b.runAt:taskTime(b)-taskTime(a)));
    $('empty').hidden=!!filtered.length;
    $('empty').querySelector('strong').textContent=t(state.tasks.length?'emptyFilter':'empty');
    $('empty').querySelector('p').textContent=state.tasks.length?'':t('emptyHint');
    // Use the previous visible rows as the baseline. Navigation clears this
    // list, so opening a workspace or browsing history never replays a check.
    const inFlight=new Set(all('#task-list > [data-status=running],#task-list > [data-status=queued]').map(row=>row.dataset.id));
    const items=filtered.map(j=>{
      const row=button('row','',null,()=>openPanel('task',j.id));
      row.dataset.status=j.status;row.dataset.id=j.id;row.setAttribute('aria-haspopup','dialog');
      const status=text('span','status');
      status.append(j.status==='running'?activityPixels():icon(({done:'check',queued:'clock',scheduled:'clock',cancelled:'close'})[j.status]||'warn'));
      if(j.status==='done'&&taskFilter==='all'&&inFlight.has(String(j.id))&&!document.hidden&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
        row.classList.add('just-completed');
        const settle=event=>{
          if(event.target===row)row.classList.remove('just-completed');
        };
        row.addEventListener('animationend',settle);
        row.addEventListener('animationcancel',settle);
      }
      const prompt=prompts.find(p=>j.text.startsWith(p.prefix));
      const report=reportType(j);
      const title=report?t(report)+' · '+j.webQuery:j.text.slice(prompt?.prefix.length||0).trim()||j.text,desc=stack(title);
      desc.firstChild.dir='auto';desc.firstChild.className='task-title';
      const meta=text('small','task-meta');
      meta.append(text('span','task-state',taskStatus(j)),text('span','',showDate(taskTime(j))));
      if(j.status==='scheduled')meta.lastChild.textContent=t('nextRun')+' · '+when(j);
      desc.append(meta);
      if(j.skillId||j.webQuery){
        const skill=text('small','task-skill');
        if(j.skillId)skill.append(icon('blocks'),text('span','ellipsis',taskSkill(j)));
        if(j.webQuery){
          skill.append(icon('globe'),text('span','web-tag',t('webSearch')));
          if(!report&&!j.skillId)skill.append(text('span','ellipsis',j.webQuery));
        }
        desc.append(skill);
      }
      if(j.scheduleError)desc.append(text('small','danger',t(j.scheduleError==='full'?'noRepeat':'noRepeatTime')));
      row.append(status,desc,icon('right'));return row;
    });
    $('task-list').replaceChildren(...items);
    if(dialogKey==='task')taskPanel();
  }
  function taskPanel(){
    const j=state.tasks.find(x=>x.id===dialogId);
    if(!j){hidePanel();return;}
    const rev=JSON.stringify([ui.locale,revision(j)]);
    if(taskRevision===rev)return;
    taskRevision=rev;
    const planned=j.status==='scheduled';
    body.replaceChildren(text('p','sub',taskStatus(j)+(planned?'':' · '+showDate(taskTime(j)))));
    if(j.runAt)body.append(text('p','run-note',t(planned?'nextRun':'plannedFor')+' · '+when(j,true)));
    if(j.skillId){
      const tag=text('p','task-skill',taskSkill(j));tag.prepend(icon('blocks'));body.append(tag);
    }
    if(j.scheduleError)body.append(text('p','warning',t(j.scheduleError==='full'?'noRepeat':'noRepeatTime')));
    if(planned){
      const cancel=button('secondary danger full',t('cancelSchedule'),'close',()=>{
        ask(t(j.repeat==='daily'?'cancelDaily':'cancelOnce'),t('cancelHint'),t('cancelSchedule'),async()=>{
          cancel.disabled=true;
          try{
            const {task}=await request('tasks/cancel',{id:j.id});
            if(task?.id!==j.id||task.status!=='cancelled')throw Error('receipt');
            if(dialogKey==='task'&&dialogId===j.id)hidePanel();
            toast(t('planCancelled'));
          }catch(e){
            if(e.code==='active')toast(t('tooLate'));else handleError(e);
          }finally{cancel.disabled=false;if(state)await refresh();}
        });
      });
      cancel.id='cancel-schedule';body.append(cancel);
    }
    const rich=j.result?text('div','rich'):null;
    const sources=web.result(j,rich);
    if(j.result){
      const title=text('div','titlebar');
      title.append(text('h3','',t('result')),button('text-btn',t('copy'),'copy',()=>copy(j.result,rich)));
      body.append(title,rich);
      const norm=s=>s.normalize('NFKC').toLowerCase();
      const terms=j.text.normalize('NFKC').match(/(?:[A-Z]{1,6}-?\d[A-Z0-9-]{2,20}|\d{1,2}:\d{2}|\b(?:cancell?ed|deferred|postponed|paused|pending)\b)/gi)||[];
      const lost=[...new Set(terms)].filter(a=>!norm(j.result).includes(norm(a))).slice(0,5);
      if(lost.length)body.append(text('p','warning',t('review')+' '+lost.join(' · ')));
    }else if(active(j))body.append(text('p','sub',t(j.webQuery&&j.status==='running'&&!j.searchedAt?'webWaiting':'taskHint')));
    else if(j.status==='failed'||j.status==='uncertain'){
      body.append(text('p','warning',explain({code:j.errorCode||j.status})));
    }
    if(sources)body.append(sources);
    const det=text('details');det.open=!j.result;
    det.append(text('summary','',t('source')),text('p','source',j.text));body.append(det);
    if(!active(j)){
      const controls=text('div','dual');
      const reuse=button('secondary',t('reuse'),'write',()=>edit(j.text,j));reuse.id='task-reuse';
      controls.append(reuse);
      if(manager&&!planned)controls.append(button('secondary danger',t('delete'),'trash',()=>ask(t('delTask'),t('delTaskHint'),t('delete'),async()=>{
        await request('tasks/delete',{id:j.id});hidePanel();toast(t('deleted'));await refresh();
      })));
      body.append(controls);
    }
  }
  function uuid(){
    if(crypto.randomUUID)return crypto.randomUUID();
    const a=crypto.getRandomValues(new Uint8Array(16));a[6]=64|(a[6]&15);a[8]=128|(a[8]&63);
    const id=Array.from(a,b=>b.toString(16).padStart(2,'0')).join('');
    return [id.slice(0,8),id.slice(8,12),id.slice(12,16),id.slice(16,20),id.slice(20)].join('-');
  }
  async function send(packet){
    if(working||offline||masked||!state||dictation.active()||imports.active()||!allowed(isTasks()?'tasks':'chat'))return;
    const task=isTasks();
    const prev=room;
    if(!packet){
      if(!canSend()||field.value.trim()===''||promptOnly())return;
      const value=field.value.trim();
      if(Array.from(value).length>6000)return setFeedback(t('tooLong'));
      packet={id:uuid(),text:value};
      const query=web.query();
      if(task&&reportDraft&&query===undefined)return $('web-toggle').focus();
      if(query==='')return $('web-query').focus();
      if(query)packet.webQuery=query;
      if(task){
        if(taskOptions.skillId&&!skillFor(taskOptions.skillId))return setFeedback(t('skillMissing'));
        if(taskOptions.runAt&&taskOptions.runAt<=pocketNow())return setFeedback(t('expiredTime'));
        Object.assign(packet,taskOptions);
      }else Object.assign(packet,{chatId:room||uuid(),parent:last()?.id||'',lang:ui.locale,model});
    }
    if(guest&&(packet.webQuery||packet.runAt||packet.repeat||packet.timezone))return;
    if(packet.webQuery&&packet.webQuery!==web.query())return setFeedback(t('webChange'),!!pending);
    const generation=guestGeneration;
    stopPoll();stopStream();working=true;setFeedback();updateComposer();
    try{
      const reply=await request(task?'tasks':'chats/send',packet);
      if((reply.turn||reply.task)?.id!==packet.id)throw Error('receipt');
      if(!state)return;
      pending=null;field.value='';web.reset();drafts.delete(prev);setFeedback();
      if(task){
        resetTaskDraft();
        state.tasks=[reply.task,...state.tasks.filter(a=>a.id!==packet.id)];
        if(!masked)toast(t(reply.task.status==='scheduled'?'scheduledOK':'submitted'));
      }else{
        room=packet.chatId;prefs.set(draftKey,room);
        if(!masked){
          if(!chat)chat={id:room,title:packet.text.slice(0,48),turns:[],model};
          if(!chat.turns.some(x=>x.id===packet.id))chat.turns.push(reply.turn);
          follow=true;
        }
      }
      if(!masked){paintState();paintRoom();if(!task)watchTurn(last());}
    }catch(e){
      if(generation!==guestGeneration)return;
      if(e.status===401)return unpair(t('expired'));
      if(!e.status||e.status>=500&&e.status!==503){
        pending=packet;if(!task){room=packet.chatId;prefs.set(draftKey,room);}
        setFeedback(t('unknown'),true);
      }else{
        // A rejected retry for a new chat has no stored conversation to reopen.
        // Keep the unsent draft in the composer when dropping the provisional ID.
        if(pending&&!task&&!packet.parent&&!chat){
          room='';prefs.set(draftKey,'');field.value=field.value||packet.text;
        }
        pending=null;setFeedback(explain(e));
      }
    }finally{
      if(generation===guestGeneration){
        working=false;updateComposer();
        if(state)refresh();
      }
    }
  }
  async function stopReply(){
    if(!isActive()||working||!state)return;
    const id=last().id,generation=guestGeneration;
    working=true;updateComposer();
    try{
      const result=await request('chats/cancel',{id,chatId:room});
      if(last()?.id===id){
        stopStream();Object.assign(last(),result.turn);paintTurn(last());
      }
    }catch(e){handleError(e);}
    finally{if(generation===guestGeneration){working=false;updateComposer();if(state)refresh(true);}}
  }

  function handleError(e){
    if(e.code==='session_closed'||guestClosed)return;
    if(e.status===401)unpair(t('expired'));
    else if($('devices').open)flash($('device-error'),explain(e));
    else toast(explain(e));
  }
  function ask(title,description,accept,fn){
    $('confirm-title').textContent=title;$('confirm-body').textContent=description;
    $('confirm-accept').textContent=accept;confirmAction=fn;$('confirm').showModal();
  }
  async function modelAction(path,payload){
    if(!manager||guest||!validScope.test(scope)||state?.client.role!=='owner'||locked()||masked||offline||document.hidden)return;
    if(!modelCare.canRun(path,payload)){
      modelCare.error('conflict');modelPanel();return;
    }
    stopPoll();working=true;modelCare.error();paintState();
    try{
      await request('models/'+path,payload);
    }catch(e){
      if(e.status===401)return unpair(t('expired'));
      modelCare.error(e.code||'failed');
    }finally{
      working=false;
      if(state)await refresh();
    }
  }
  function modelPanel(){
    const select=id=>{
      if(working||pending||isTasks()||!state?.device.models.includes(id))return;
      model=id;modelExplicit=true;prefs.set('tiinyGo.model',id);hidePanel();paintState();
    };
    if(modelCare?.panel(body,select))return;
    body.replaceChildren();
    const d=state.device;
    body.append(text('p','sub',t(isTasks()?'taskModel':'modelHelp')),text('h3','',t('chatModels')));
    if(!d.models.length)body.append(text('p','sub',t('noModel')));
    for(const id of d.models){
      const item=choice(id,t('textModel'),'model',()=>select(id),id===(isTasks()?d.model:model));
      item.disabled=isTasks()||working||!!pending;
      body.append(item);
    }
    const rest=guest?[]:(d.loaded||[]).filter(a=>!d.models.includes(a));
    if(rest.length)body.append(text('h3','',t('otherModels')));
    for(const id of rest){
      const role=/asr|transcribe/i.test(id)?'asr':/tts|supertonic/i.test(id)?'tts':/embed/i.test(id)?'embed':'other';
      const line=text('div','line');
      line.append(icon(role==='asr'?'mic':role==='tts'?'speaker':'model'),stack(id,t(role)));
      body.append(line);
    }
  }
  function segment(name,pairs,value,action){
    const el=text('div','seg');el.setAttribute('role','group');label(el,t(name));
    for(const [key,word] of pairs){
      const b=button(value===key?'selected':'',word,name==='theme'?key:null,()=>action(key));
      b.setAttribute('aria-pressed',String(key===value));el.append(b);
    }
    body.append(text('h3','',t(name)),el);
  }
  function settingsPanel(){
    body.replaceChildren();
    segment('theme',['auto','light','dark'].map(x=>[x,t(x)]),ui.theme,value=>{
      prefs.set('tiinyGo.theme',ui.theme=value);ui.appearance();settingsPanel();
    });
    body.append(text('h3','',t('privacy')),text('p','sub',t('shared')),text('p','sub',t('policy')),text('p','sub',t('context')));
    if(state.webSearch?.provider)body.append(text('p','sub',t('webPrivacy')));
    if(!manager){
      body.append(text('h3','',t('install')),text('p','sub',t('installHelp')));
      if(installEvent)body.append(button('soft-btn full',t('install'),'plus',async()=>{
        const askInstall=installEvent;installEvent=null;
        try{await askInstall.prompt();}catch{toast(t('failure'));}
        settingsPanel();
      }));
    }
    if(manager){
      const exit=button('secondary full danger',t('managerExit'),null,()=>{
        ask(t('managerConfirm'),t('managerDetail'),t('managerExit'),()=>deviceAction('logout'));
      });
      exit.id='manager-logout';body.append(exit);
    }
    body.append(text('p','minor','Tiiny Go  ·  '+$('version').textContent));
  }
  function openPanel(key,id=''){
    if(!state||locked()&&key!=='guestSession'||masked)return;
    if(guest&&!(key==='guestSession'||key==='models'||(key==='mode'&&allowed('chat')&&allowed('tasks'))||
      (allowed('chat')&&['rename','search','options'].includes(key))||
      (allowed('tasks')&&['skills','task'].includes(key))))return;
    drawer(false);body.replaceChildren();
    dialogKey=key;dialogId=id;taskRevision='';
    $('panel').dataset.type=key;
    const title=({task:'taskDetails',options:'chatOptions',skills:'pocketSkills'})[key]||key;
    $('panel-title').textContent=t(title);
    if(key==='guestSession')guestPanel();
    if(key==='task')taskPanel();
    if(key==='brief'||key==='industry')reportPanel(key);
    if(key==='skills')skillPanel();
    if(key==='schedule')schedulePanel();
    if(key==='mode'){
      body.append(choice(t('chat'),t('chatHint'),'chat',()=>{
        if(!isTasks())return hidePanel();go('',{transfer:true});
      },!isTasks()),choice(t('tasks'),t('taskModeHint'),'list',()=>{
        if(isTasks())return hidePanel();go('tasks',{transfer:true});
      },isTasks()));
    }
    if(key==='settings')settingsPanel();
    if(key==='models')modelPanel();
    if(key==='search'){
      const query=text('input');query.placeholder=t('searchHint');query.autocomplete='off';
      label(query,t('search'));query.setAttribute('type','search');query.autofocus=true;
      const list=text('div','search-list');
      query.oninput=()=>{
        const a=state.chats.filter(c=>c.title.toLowerCase().includes(query.value.toLowerCase().trim()));
        list.replaceChildren(...(a.length?a.map(navRow):[text('p','sub',t('nothing'))]));
      };
      body.append(query,list);query.oninput();
    }
    if(key==='options'||key==='rename'){
      const item=state.chats.find(c=>c.id===id)||chat;
      if(!item||item.id!==id)return hidePanel();
      if(key==='options'){
        const del=choice(t('delete'),'','trash',()=>ask(t('delchat'),t('delchatHint'),t('delete'),async()=>{
          await request('chats/delete',{chatId:id});
          drafts.delete(id);hidePanel();
          if(id===room){field.value='';go('');}else await refresh();
          toast(t('deleted'));
        }));
        del.classList.add('danger');del.disabled=!!active(item)||offline;
        body.append(text('p','sub',item.title),choice(t('rename'),'','write',()=>openPanel('rename',id)),del);
      }else{
        const title=text('input');title.maxLength=80;title.value=item.title;title.autofocus=true;label(title,t('title'));
        const save=button('primary full',t('save'),'',async()=>{
          if(!title.value.trim())return;
          save.disabled=true;
          try{
            const result=await request('chats/rename',{chatId:id,title:title.value.trim()});
            if(chat?.id===id)chat.title=result.chat.title;
            if(dialogKey==='rename'&&dialogId===id)hidePanel();
            await refresh(true);
          }catch(e){handleError(e);}finally{save.disabled=false;}
        });
        title.oninput=()=>{save.disabled=!title.value.trim();};
        title.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)save.click();};
        body.append(title,save);
      }
    }
    if(!$('panel').open)$('panel').showModal();
    body.scrollTop=0;
  }
  let pairingRoute='lan';
  function renderRoute(valid){
    const tail=state.tailscale;
    const supported=tail?.supported||tail?.configured;
    $('route-tail').hidden=!supported;
    $('route-instant').hidden=!state.instant;
    $('pair-routes').hidden=!supported&&!state.instant;
    if((pairingRoute==='instant'&&!state.instant)||(pairingRoute==='tailscale'&&!supported))pairingRoute='lan';
    const remote=pairingRoute==='tailscale',ready=!!tail?.configured&&!offline;
    const visiting=pairingRoute==='instant';
    for(const [id,selected] of [['route-lan',!remote&&!visiting],['route-tail',remote],['route-instant',visiting]]){
      $(id).classList.toggle('selected',selected);
      $(id).setAttribute('aria-pressed',String(selected));
      $(id).disabled=working||!!valid&&!selected&&id!=='route-instant'&&id!==(state.pairing.route==='tailscale'?'route-tail':'route-lan');
    }
    instant.update({instant:state.instant,open:visiting,offline,working,src:authPath('instant/qr.svg')});
    $('phones-title').hidden=$('phones').hidden=visiting;
    $('route-status').hidden=!remote;
    const status=offline?'lost':!ready?'tailWait':tail.failed?'tailFailed':
      tail.mapped?'tailMapped':tail.listening?'tailListening':tail.supported?'tailDetected':'tailReady';
    $('tail-state').textContent=t(status);
    $('tail-state').classList.toggle('available',ready&&tail.verified===true);
    $('route-refresh').disabled=working;
    $('route-note').textContent=t(!remote?'lanGuide':!ready?'tailHelp':tail.failed?'tailRetry':'tailGuide');
    $('tail-address').hidden=!(remote&&ready&&!tail.failed&&tail.url);
    $('tail-url').textContent=$('tail-address').hidden?'':tail.url;
    $('pair-start').disabled=working||offline||remote&&!ready;
    const caption=remote?'tailPair':'pair';
    if($('pair-start').dataset.t!==caption){
      $('pair-start').dataset.t=caption;
      $('pair-start').replaceChildren(icon('scan'),t(caption));
    }
    const fingerprint=remote?tail?.fingerprint:state.fingerprint;
    $('cert').hidden=visiting||!!valid||!fingerprint;
    $('cert').querySelector('code').textContent=fingerprint||'';
  }
  let signalTimer;
  function resetSignal(){
    clearTimeout(signalTimer);
    $('pair-signal').hidden=true;
    delete $('pair-signal').dataset.stage;
  }
  function signalJoined(){
    const signal=$('pair-signal');
    clearTimeout(signalTimer);
    signal.hidden=false;
    signal.dataset.stage='joined';
    signalTimer=setTimeout(resetSignal,2400);
  }
  function renderDevices(){
    const {device,client,pairing,phones}=state;
    const online=!offline&&device.online;
    const selected=device.models.includes(model)?model:device.models[0];
    const name=selected?.split('/').pop();
    const voiceLabel=t(device.asrReady?'voiceReady':voicePending()?'voicePending':'voiceOff');
    $('device-model').textContent=online?[name,voiceLabel].filter(Boolean).join(' · '):t(offline?'lost':device.accessDenied?'modelAccess':'noService');
    $('device-state').textContent=t(online?'online':'offline');
    $('device-state').classList.toggle('connected',online);
    $('phone-controls').hidden=manager;$('owner-controls').hidden=!manager;
    if(!manager){
      const remote=client.route==='tailscale';
      $('session-info').textContent=(remote?'Tailscale':t('lan'))+' · '+t('expires')+' '+showDate(client.expiresAt);
      $('remote-bookmark').hidden=!remote;
      return;
    }
    const valid=pairing&&!offline&&pairing.expiresAt>pocketNow();
    if(valid&&pairingRoute!=='instant')pairingRoute=pairing.route||'lan';
    renderRoute(valid);
    const note=$('guest-voice-note'), includes=$('guest-includes');
    const ready=online&&device.asrReady;
    const help=online&&!ready?voiceIssue():'';
    note.hidden=!help;
    if(note.textContent!==help)note.textContent=help;
    includes.hidden=!online||!device.ready||!device.models.includes(device.model);
    includes.textContent=t(ready?'guestAll':'guestText');
    const inviting=pairingRoute==='instant'?!$('instant-invite').hidden:!!valid;
    const signal=$('pair-signal');
    if(inviting){
      if(signal.dataset.stage!=='waiting'){
        resetSignal();signal.hidden=false;signal.dataset.stage='waiting';
      }
    }else if(signal.dataset.stage!=='joined'||offline)resetSignal();
    $('new-pair').hidden=!!valid||pairingRoute==='instant';
    if(!valid||pairingRoute==='instant')clearCode();
    else if($('pair-link').value!==pairing.url){
      clearCode();$('pair-link').value=pairing.url;
      $('pair-qr').hidden=false;$('pair-qr').src=prefix()+'/api/qr.svg';
      $('pairing').hidden=false;
      $('fingerprint').hidden=!pairing.fingerprint;
      $('fingerprint').textContent=pairing.fingerprint||'';
      const remote=pairingRoute==='tailscale';
      $('qr-route').replaceChildren(icon(remote?'mesh':'wifi'),t(remote?'tail':'lan'));
      $('scan-note').textContent=t(!pairing.fingerprint?'scanSecure':remote?'scanTail':'scanNote');
      const tick=()=>{
        const left=Math.ceil((pairing.expiresAt-pocketNow())/1000);
        if(left<=0){clearCode();$('new-pair').hidden=false;refresh();return;}
        const countdown=Math.floor(left/60)+':'+String(left%60).padStart(2,'0');
        $('expires').textContent=t(pairing.remember?'long':'short')+' · '+t('qrExpiry')+' '+countdown;
      };
      tick();ownerTimer=setInterval(tick,1000);
    }
    $('phones').replaceChildren(...(phones||[]).map(p=>{
      const line=text('div','phone'),name=p.name||t('phone');
      const title=name+' · '+(p.route==='tailscale'?'Tailscale':t('lan'));
      line.append(stack(title,t('expires')+' · '+showDate(p.expiresAt)),button('text-btn danger',t('remove'),null,()=>{
        ask(t('revoke'),t('revokeText'),t('remove'),()=>deviceAction('revoke',{id:p.id}));
      }));return line;
    }));
    if(!phones?.length)$('phones').append(text('p','sub',t('none')));
  }
  async function deviceAction(path,data={}){
    if(guest||!state||working||path.startsWith('instant/')&&(!manager||offline))return;
    stopPoll();working=true;flash($('device-error'),'');renderDevices();
    try{
      if(path==='instant/renew'&&!state.instant?.fixedMinutes){
        // Serialize cancel + create for older installations. Never retry a
        // failed cancellation or duplicate an invitation after a disconnect.
        await request('instant/cancel',{});
        instant.clear();
        if(!state||!$('devices').open||offline||document.hidden)return;
        await request('instant/start',data);
      }else await request(path,data);
      if(path==='logout')return unpair();
    }catch(e){
      if(path.startsWith('instant/')&&e.status!==401&&e.code!=='network')flash($('device-error'),access.failure(e.code));
      else handleError(e);
    }
    finally{working=false;if(state)await refresh();}
  }
  // Activity may end off-screen. Resume with an authorized read, never a replay.
  function leave(){
    stopPoll();stopStream();dictation.stop();instant?.clear();veil();
  }
  function resume(){
    if(state||!$('boot').hidden)refresh(true);
  }
  function fit(){
    const viewport=window.visualViewport,h=viewport?.height||innerHeight;
    document.body.style.setProperty('--height',h+'px');
    document.body.style.setProperty('--top',(viewport?.offsetTop||0)+'px');
    document.body.classList.toggle('small',h<455);
    updateComposer();scrollIfNeeded();
  }
  let installEvent=null;
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;});
  if(guest){
    document.documentElement.dataset.guest='';
    for(const node of all('[data-action=devices],#settings-open,#alerts-open,#schedule-open,#task-starters,[data-filter=scheduled]'))node.hidden=true;
    $('guest-status').onclick=$('guest-info').onclick=()=>openPanel('guestSession');
    $('guest-offline-end').onclick=()=>{
      const id=guestId;
      if(id)ask(t('guestLogoutAsk'),t('guestLogoutBody'),t('guestLogout'),()=>endGuest(id));
    };
  }
  all('[data-icon]:not([data-t])').forEach(el=>el.prepend(icon(el.dataset.icon)));
  if(!manager)$('device-symbol').replaceChildren(icon('device'));
  captions();fit();
  all('[data-action=new]').forEach(el=>el.onclick=()=>{if(!room&&field.value.trim())ask(t('replace'),t('replaceText'),t('new'),()=>go(''));else go('');});
  all('[data-action=devices]').forEach(el=>el.onclick=()=>{
    if(guest||!state||working)return;
    drawer(false);flash($('device-error'),'');renderDevices();$('devices').showModal();
    $('devices').querySelector('.sheet-body').scrollTop=0;refresh();
  });
  for(const d of all('dialog')){
    d.addEventListener('click',e=>{
      if(e.target!==d)return;
      const r=d.getBoundingClientRect();
      if(e.clientX<r.left||e.clientY<r.top||e.clientX>r.right||e.clientY>r.bottom)d.close();
    });
  }
  all('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
  $('devices').onclose=()=>{if(!$('devices').open){clearCode();instant?.clear();resetSignal();}};
  $('panel').onclose=()=>{if(!$('panel').open)hidePanel();};
  $('confirm').onclose=()=>{if(!$('confirm').open)confirmAction=null;};
  $('confirm-accept').onclick=async()=>{
    const fn=confirmAction;confirmAction=null;$('confirm').close();
    try{await fn?.();}catch(e){handleError(e);}
  };
  $('route-lan').onclick=()=>{pairingRoute='lan';flash($('device-error'),'');renderDevices();};
  $('route-tail').onclick=()=>{pairingRoute='tailscale';flash($('device-error'),'');renderDevices();refresh();};
  $('route-instant').onclick=()=>{pairingRoute='instant';flash($('device-error'),'');renderDevices();refresh();};
  $('route-refresh').onclick=()=>{flash($('device-error'),'');refresh();};
  $('tail-copy').onclick=()=>copy($('tail-url').textContent,$('tail-url'));
  $('pair-start').onclick=()=>deviceAction('pair/start',{remember:$('remember').checked,route:pairingRoute});
  $('remember').onchange=()=>$('term').textContent=t($('remember').checked?'keepHint':'tempHint');
  $('pair-stop').onclick=()=>deviceAction('pair/stop');
  $('pair-qr').onerror=()=>{if($('pair-link').value){$('pair-qr').hidden=true;$('pair-link').hidden=false;}};
  $('link-copy').onclick=()=>copy($('pair-link').value,$('pair-link'));
  $('logout').onclick=()=>ask(t('revoke'),t('revokeText'),t('logout'),()=>deviceAction('logout'));
  $('boot-retry').onclick=$('refresh').onclick=$('reconnect').onclick=$('veil-retry').onclick=resume;
  if(!guest){
    const form=$(manager?'owner-form':'pair-form');
    const input=$(manager?'owner-code':'pair-code');
    const prefix=manager?'#owner=':'#pair=';
    if(!secure){input.disabled=true;form.querySelector('button').disabled=true;}
    form.onsubmit=e=>{
      e.preventDefault();
      let raw=input.value.trim();input.value='';
      if(!codePattern.test(raw)){
        try{
          const url=new URL(raw);
          const allowed=url.pathname==='/'||manager&&url.pathname==='/manage';
          raw=url.origin===location.origin&&allowed&&!url.username&&!url.password&&!url.search&&
            url.hash.startsWith(prefix)?url.hash.slice(prefix.length):'';
        }catch{raw='';}
      }
      authorize(raw);
    };
    window.addEventListener('pagehide',()=>{input.value='';});
  }
  $('fold').onclick=()=>phoneWidth.matches?drawer(false):$('workspace').classList.add('fold');
  $('unfold').onclick=()=>phoneWidth.matches?drawer(true):$('workspace').classList.remove('fold');
  $('shade').onclick=()=>drawer(false);
  $('room-title').onclick=()=>openPanel('options',room);
  $('search-open').onclick=()=>openPanel('search');
  $('model-open').onclick=()=>openPanel('models');
  $('mode-open').onclick=()=>openPanel('mode');
  $('settings-open').onclick=()=>openPanel('settings');
  $('quick-tasks').onclick=$('tasks-nav').onclick=()=>go('tasks');
  for(const starter of all('[data-starter]'))starter.onclick=()=>startTask(starter.dataset.starter);
  $('skills-open').onclick=$('skill-chip').onclick=()=>openPanel('skills');
  $('schedule-open').onclick=$('time-chip').onclick=()=>openPanel('schedule');
  $('alerts-open').onclick=()=>window.GoAlerts?.open();
  for(const b of all('[data-filter]'))b.onclick=()=>{
    taskFilter=b.dataset.filter;feed.scrollTop=0;
    if(tasksLoaded)renderTasks();
  };
  $('task-form').onsubmit=e=>{e.preventDefault();send();};
  $('retry-task').onclick=()=>{if(pending)send(pending);};
  $('dismiss').onclick=()=>{
    if(!pending)return setFeedback();
    ask(t('confirm'),t('warning'),t('edit'),()=>{
      pending=null;web.reset();setFeedback();
      if(!isTasks()&&!chat){room='';prefs.set(draftKey,'');}
      paintState();paintRoom();refresh(true);
    });
  };
  $('cancel-reply').onclick=stopReply;
  field.oninput=()=>{
    clearDraftHint();
    if(isTasks()&&reportDraft&&!field.value.trim()){
      reportDraft=null;taskOptions={};web.reset();paintTaskOptions();
    }
    setFeedback(Array.from(field.value).length>6000?t('tooLong'):'');updateComposer();
  };
  field.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing&&!e.shiftKey&&(e.ctrlKey||e.metaKey||matchMedia('(pointer:fine)').matches)){
      e.preventDefault();send();
    }
  };
  all('[data-example]').forEach(b=>b.onclick=()=>example(b.dataset.example));
  feed.addEventListener('wheel',e=>{if(e.deltaY<0)follow=false;},{passive:true});
  feed.onscroll=()=>{
    const distance=feed.scrollHeight-feed.scrollTop-feed.clientHeight;
    if(!isTasks())follow=distance<12;
    $('bottom').hidden=!room||isTasks()||distance<52;
  };
  $('bottom').onclick=()=>{follow=true;scrollIfNeeded();};
  document.addEventListener('keydown',e=>{
    if(!state||masked||document.querySelector('dialog[open]'))return;
    if(e.key==='Escape')drawer(false);
    if(!(e.ctrlKey||e.metaKey))return;
    if(e.key.toLowerCase()==='k'){e.preventDefault();openPanel('search');}
    if(e.shiftKey&&e.key.toLowerCase()==='o'){e.preventDefault();$('quick-new').click();}
  });
  window.visualViewport?.addEventListener('resize',fit);
  window.visualViewport?.addEventListener('scroll',fit);
  window.addEventListener('resize',fit);
  phoneWidth.addEventListener?.('change',()=>drawer(false));
  document.addEventListener('visibilitychange',()=>document.hidden?leave():resume());
  window.addEventListener('pagehide',()=>{imports.stop();leave();});
  window.addEventListener('pageshow',e=>{if(e.persisted)resume();});
  window.addEventListener('offline',()=>{if(state){stopPoll();failedRead({});schedule();}});
  window.addEventListener('online',resume);
  window.addEventListener('storage',e=>{
    if(manager&&e.key===scopeKey&&scope===e.oldValue&&!e.newValue)return unpair();
    if(manager&&e.key===scopeKey&&validScope.test(e.newValue)&&!working){
      if(dialogKey==='models'){
        confirmAction=null;
        if($('confirm').open)$('confirm').close();
        hidePanel();modelCare?.sync(null);
      }
      imports.stop();scope=e.newValue;refresh(true);
    }
  });
  function launch(fragment){
    if(!secure)return unpair(t('requireHttps'));
    if(guest&&fragment){
      unpair();guestClosed=false;
      if(!fragment.startsWith('#guest='))return unpair('guestInvalid');
    }else if(guest){
      try{guestId=sessionStorage.getItem(guestKey)||'';}catch{guestId='';}
      if(!validGuestId(guestId))return unpair();
    }
    const token=manager?'#owner=':guest?'#guest=':'#pair=';
    if(fragment.startsWith(token))authorize(fragment.slice(token.length));
    else if(manager&&!scope)unpair();
    else refresh(true);
  }
  window.addEventListener('hashchange',()=>{
    const fragment=location.hash;
    if(!fragment)return;
    history.replaceState(null,'',location.pathname);
    if(!guest&&!manager&&fragment.startsWith('#owner=')){
      location.replace('/manage'+fragment);return;
    }
    launch(fragment);
  });
  if(!manager&&!guest&&window.isSecureContext&&navigator.serviceWorker){
    navigator.serviceWorker.register('/home.js',{scope:'/'}).catch(()=>{ /* Bookmarks remain available. */ });
  }
  window.GoAlerts?.init({request,toast,openTasks:()=>{
    if(!state||masked||locked()||offline||document.hidden||document.querySelector('dialog[open]'))return false;
    taskFilter=state.tasks.some(j=>['done','failed','uncertain'].includes(j.status))?'history':'all';
    go('tasks');
    if(tasksLoaded){renderTasks();feed.scrollTop=0;refresh(true);}
    return true;
  },manager});
  show('boot');launch(ui.fragment);ui.fragment='';
})();

// One bounded renderer for the home ribbon, speech, and static QR backdrops.
// The audio tap already provides 20 level samples/s. Never sample a mic here.
function setupGoMotion($,ui){
  'use strict';
  const idle={level(){},voiceLayout(){},voiceClosed(){}};
  if(!window.ResizeObserver)return idle;
  const root=document.documentElement,hero=$('ribbon'),voice=$('voice'),plot=$('voice-wave');
  const logo=$('landing').querySelector('.wordmark'),pixels=$('brand-pixels');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const {sin,cos,abs,PI,exp,min,max,round}=Math;
  const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
  const bell=x=>exp(-x*x);
  const frames=new Map(),levels=new Float32Array(44);
  const dark=()=>root.dataset.theme==='dark';
  let frame=0,intro=0,elapsed=0,duration=0,dots=[],last=0,dirty=true;
  let pointer=-1,hoverUntil=0,sweepUntil=0,voiceSince=0,release=0;
  const colors=()=>dark()
    ? ['#997dff','#429eff','#47e2ff','#9883ff','#ff97dd','#b389ff','#5994ff','#41dcff']
    : ['#8866ff','#187aff','#00b5ff','#7264ff','#fa89c3','#9360ff','#206dff','#00bafd'];
  const animate=()=>!document.hidden&&!reduced.matches;
  const visible=node=>frames.get(node)?.w>0&&frames.get(node)?.h>0;
  const inline=()=>root.classList.contains('voice-home');
  function schedule(){
    if(!frame&&!document.hidden)frame=requestAnimationFrame(paint);
  }
  function refresh(){
    dirty=true;
    schedule();
  }
  function resetLogo(){
    pixels.hidden=true;
    logo.style.removeProperty('opacity');
    dots=[];
  }
  function finishIntro(){
    resetLogo();
    intro=-1;
  }

  // Sample the original vector paths once. The final frame is the real SVG.
  function startLogo(){
    if(!window.Path2D||!$('logotype')||duration<500)return;
    const ctx=pixels.getContext('2d');
    if(!ctx)return;
    const grid=document.createElement('canvas');
    grid.width=65;grid.height=15;
    const mask=grid.getContext('2d');
    if(!mask)return;
    mask.scale(grid.width/1086,grid.height/241);
    for(const path of $('logotype').querySelectorAll('path'))mask.fill(new Path2D(path.getAttribute('d')),'evenodd');
    const bitmap=mask.getImageData(0,0,grid.width,grid.height).data;
    const w=logo.clientWidth,h=logo.clientHeight;
    if(!w||!h)return;
    pixels.width=(w+108)*2;pixels.height=(h+68)*2;
    pixels.style.width=(w+108)+'px';pixels.style.height=(h+68)+'px';
    ctx.scale(2,2);
    for(let i=0;i<bitmap.length/4;i++){
      const a=bitmap[4*i+3]/255;
      if(a<.15)continue;
      const u=(i%grid.width+.5)/grid.width,v=(Math.floor(i/grid.width)+.5)/grid.height;
      const dx=sin(i*87.3)*50,dy=cos(i*71.4)*31;
      dots.push({x:54+u*w,y:34+v*h,dx,dy,a,u,d:w/grid.width});
    }
    pixels.hidden=false;
  }
  function logoFrame(t){
    if(!dots.length)return;
    if(t>=.58){resetLogo();return;}
    const c=pixels.getContext('2d'),ink=dark()?'#f7f7f9':'#18181a';
    c.clearRect(0,0,pixels.width,pixels.height);
    const reveal=smooth((t-.39)/.19);
    logo.style.opacity=String(reveal);
    for(const p of dots){
      const phase=smooth((t-.10*p.u)/.40),s=p.d*(.62+.4*phase);
      c.globalAlpha=p.a*(1-reveal)*(.35+.65*phase);
      c.fillStyle=p.u<.66?ink:p.u<.81?'#00a9ff':'#2879ff';
      c.fillRect(p.x+p.dx*(1-phase)-s/2,p.y+p.dy*(1-phase)-s/2,s,s);
    }
  }
  function resizeSurface(canvas,w,h){
    const ctx=canvas.getContext('2d');
    if(!ctx||!w||!h){frames.delete(canvas);return;}
    const ratio=min(2,devicePixelRatio||1,2400/w);
    canvas.width=round(w*ratio);canvas.height=round(h*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    frames.set(canvas,{ctx,w,h});
  }
  function wave(canvas,now,mix=0){
    const surface=frames.get(canvas);
    if(!surface)return;
    const {ctx,w,h}=surface,qr=canvas.classList.contains('pair-wave');
    const home=canvas===hero,muted=reduced.matches,night=dark();
    const palette=colors(),ramp=ctx.createLinearGradient(0,0,w,0);
    palette.forEach((c,i)=>ramp.addColorStop(i/7,c));
    ctx.clearRect(0,0,w,h);
    const small=w<=620,cols=min(350,round(w/(small?3.6:4.05)));
    const rows=qr||mix>0||small?20:26;
    const shift=!home||intro<0?0:.73*(1-elapsed)**2;
    const sweep=home&&now<sweepUntil&&!muted?1-(sweepUntil-now)/760:-1;
    const hover=home&&!muted?smooth((hoverUntil-now)/540):0;
    const volume=muted?0:levels[0];
    const fold=(u,b)=>.47+(.44+.56*sin(u*PI)**2)*
      (.195*sin(u*11.8+1.35+b*.85+shift)+.096*sin(20*u-1.35-b*.32)+.03*cos(u*24+b*1.3));
    const track=home&&!qr;
    const gap=surface.gap||0;
    const edge=u=>gap?smooth((abs(u-.5)-gap)/.11):1;
    const spark=(u)=>sweep<0?0:bell((u+.22-sweep*1.44)*8);
    const progress=intro>0&&track ? .38+.62*smooth((elapsed-.24)/.69) : 1;
    for(const u of [.19,.36,.58,.8]){
      if(edge(u)<.4)continue;
      const x=u*w,y=h*(.5+(fold(u,0)-.5)*(1-mix)),r=min(h*.47,w*.23,y,h-y);
      const g=ctx.createRadialGradient(x,y,0,x,y,r),color=palette[round(u*7)];
      g.addColorStop(0,color+(night?'32':'16'));g.addColorStop(1,color+'00');
      ctx.fillStyle=g;ctx.globalAlpha=progress;
      ctx.fillRect(x-r,y-r,2*r,2*r);
    }
    ctx.fillStyle=ramp;
    for(let i=0;i<=cols;i++){
      const u=i/cols,visibility=edge(u);
      if(!visibility)continue;
      const flash=spark(u)+hover*bell((u-pointer)*11);
      const energy=muted?0:levels[round(abs(u-.5)*2*(levels.length-1))];
      const envelope=(.25+.75*sin(u*PI)**2);
      const amp=muted ? .19*envelope : (.026+.29*energy+.06*volume)*envelope;
      const signal=.5+amp*(sin(25*u+energy*2.6)*.48+cos(41*u)*.21);
      const f=sin(u*11+shift),depth=cos(u*16+shift);
      for(let j=0;j<=rows;j++){
        const b=2*j/rows-1,z=1-abs(b);
        const base=fold(u,b)+b*(.088+.042*sin(15*u+.3));
        const arc=(base-.5)*(1-mix)+(signal-.5+b*amp*.61)*mix;
        const y=(.5+arc*progress-.064*flash*(.92+b*.35))*h;
        const x=u*w+6*b*depth*(1-mix);
        const size=(small?1:1.08)*(.9+1.2*z+.5*flash+.24*mix);
        ctx.globalAlpha=min(1,visibility*(.115+.70*z*z+.24*flash+.07*mix)*(.86+.14*f)*(night?1.16:1));
        ctx.fillRect(x-size/2,y-size/2,size,size);
      }
    }
    for(let i=1;i<=cols*.69;i++){
      const u=(i*.61803399)%1,v=sin(i*71.07);
      const s=i%14===0?3.5:i%4===0?2:1.25;
      ctx.globalAlpha=edge(u)*(.13+.32*abs(cos(i*17.49)))*(1-.6*mix);
      ctx.fillRect(w*u,h*(.5+(fold(u,0)-.5)*(1-mix)*progress+v*.23-.06*spark(u)),s,s);
    }
    ctx.globalAlpha=1;
  }
  function paint(now){
    frame=0;
    if(document.hidden)return;
    const home=visible(hero),record=voice.open&&voice.dataset.phase==='recording';
    const behind=document.querySelector('dialog[open]')&&!inline();
    if(home&&!intro){
      if(!animate()||voice.open||behind)finishIntro();
      else{
        intro=now||.01;
        const seen='tiinyGo.welcomeMotion';
        duration=ui.prefs.get(seen)?300:1000;
        ui.prefs.set(seen,'1');
        try { startLogo(); } catch { resetLogo(); }
      }
    }
    if(!animate()||!home||behind){
      if(intro>0)finishIntro();
      sweepUntil=hoverUntil=release=0;
    }
    if(intro>0){
      elapsed=min(1,(now-intro)/duration);
      if(elapsed===1)finishIntro();
    }
    const playing=intro>0||now<hoverUntil||now<sweepUntil||now<release;
    if(dirty||!playing||now-last>=32){
      if(dirty){
        for(const node of frames.keys())if(node.classList.contains('pair-wave'))wave(node,now);
      }
      if(home&&(!behind||dirty)){
        if(intro>0)logoFrame(elapsed);
        const mix=record&&inline()?(reduced.matches?1:smooth((now-voiceSince)/245)):
          release>now?smooth((release-now)/230):0;
        wave(hero,now,mix);
      }
      if(record&&!inline())wave(plot,now,1);
      dirty=false;last=now;
    }
    if(playing)schedule();
  }
  // A single observer owns backing-store sizes. Speech samples never read layout.
  const sizes=new ResizeObserver(entries=>{
    let heroChanged=false;
    for(const {target,contentRect:box} of entries){
      const w=round(box.width),h=round(box.height);
      if(target===hero)heroChanged=true;
      if(target.tagName==='CANVAS')resizeSurface(target,w,h);
    }
    if(heroChanged&&visible(hero)){
      const f=frames.get(hero);
      f.gap=getComputedStyle(hero).position==='absolute'?(logo.clientWidth/2+10)/f.w:0;
    }
    if(voice.open)voiceLayout();
    refresh();
  });
  for(const node of [hero,plot,$('dock'),...document.querySelectorAll('.pair-wave')])sizes.observe(node);
  function reset(){
    document.body.classList.toggle('motion-paused',document.hidden);
    cancelAnimationFrame(frame);frame=hoverUntil=sweepUntil=release=0;
    if(intro>0)finishIntro();
    if(!document.hidden)refresh();
  }
  document.addEventListener('visibilitychange',reset);
  window.addEventListener('pagehide',reset);
  reduced.addEventListener?.('change',reset);
  new MutationObserver(refresh).observe(root,{attributes:true,attributeFilter:['data-theme']});
  const landing=$('landing');
  function interact(e){
    if(!animate()||!visible(hero)||voice.open||e.pointerType==='touch'&&e.type==='pointermove')return;
    const r=hero.getBoundingClientRect();
    if(e.clientY<r.top||e.clientY>r.bottom)return;
    pointer=(e.clientX-r.left)/r.width;
    hoverUntil=performance.now()+540;schedule();
  }
  $('room').addEventListener('pointermove',interact,{passive:true});
  $('room').addEventListener('pointerdown',interact,{passive:true});
  $('task-text').addEventListener('focus',()=>{
    if(animate()&&visible(hero)&&!voice.open){
      finishIntro();sweepUntil=performance.now()+760;schedule();
    }
  });

  // Retain showModal, focus management, the privacy hint and the same two
  // controls in both layouts. A short viewport or an existing chat always
  // uses the compact sheet with its own instance of the same wave.
  function voiceLayout(){
    if(!voice.open)return;
    const top=landing.querySelector('h1').getBoundingClientRect().top;
    const box=$('task-form').getBoundingClientRect(),r=hero.getBoundingClientRect();
    const bottom=box.bottom,room=bottom-top;
    const v=window.visualViewport,offset=v?.offsetTop||0;
    const useHome=r.height>=76&&r.top>=offset-2&&box.width>245&&room>=208&&
      bottom<=offset+(v?.height||innerHeight)+1;
    root.classList.toggle('voice-home',useHome);
    if(useHome){
      for(const [k,value] of Object.entries({x:box.left,y:top,w:box.width,h:room,dock:min(152,box.height)})){
        voice.style.setProperty('--take-'+k,value+'px');
      }
      const sheet=voice.querySelector('.sheet-body');
      if(sheet.scrollHeight>sheet.clientHeight+1)root.classList.remove('voice-home');
    }
    if(voice.dataset.phase==='recording'){
      if(!voiceSince)voiceSince=performance.now();
      release=0;
    }else if(voice.dataset.phase==='upload')endMeter();
    else release=0;
    if(intro>0)finishIntro();
    sweepUntil=hoverUntil=0;
    refresh();
  }
  // A delayed transcript must never replay the recording shape on close.
  function endMeter(){
    if(!voiceSince)return;
    release=inline()&&animate()?performance.now()+230:0;
    levels.fill(0);voiceSince=0;
  }
  function voiceClosed(){
    endMeter();
    root.classList.remove('voice-home');
    refresh();
  }
  function level(value){
    if(!animate())return;
    levels.copyWithin(1,0,levels.length-1);
    levels[0]=min(1,max(0,Number(value)||0));
    schedule();
  }
  window.visualViewport?.addEventListener('resize',voiceLayout);
  window.visualViewport?.addEventListener('scroll',voiceLayout);
  window.addEventListener('resize',voiceLayout);
  return {voiceLayout,voiceClosed,level};
}
