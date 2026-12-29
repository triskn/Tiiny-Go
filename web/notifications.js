// Only timestamps and local display preferences are stored in this browser.
(() => {
  'use strict';
  const ui=window.GoUI, prefs=ui.prefs;
  if(ui.guest)return;
  const $=id=>document.getElementById(id);
  const node=(tag,cls,value)=>{
    const e=document.createElement(tag);
    e.className=cls;
    if(value)e.textContent=value;
    return e;
  };
  const labels={
    title:'Task alerts', inside:'In-app alerts', system:'Phone notifications',
    insideText:'Get a checkmark in the list, a banner when a result is out of view and a badge when you return.',
    manager:'Open Tasks → Alerts on your paired phone to enable notifications on that device.',
    apple:'In Safari, use Share → Add to Home Screen. Launch Tiiny Go from the Home Screen and open Tasks → Alerts.',
    unavailable:'Background push is unavailable here. It needs trusted HTTPS and a supported browser. In-app alerts still work.',
    blocked:'Notifications are blocked. Allow them in browser or system settings, then try again.',
    explain:'When any shared task finishes, Pocket will use your browser’s push service. Internet access is required. Alerts contain no task text or results. Reconnect to Pocket to read them.',
    on:'Subscribed · Send a test to check delivery',
    enable:'Enable notifications', disable:'Turn off notifications',
    test:'Send test', close:'Close', wait:'Working…',
    accepted:'Push service accepted the test. Check your phone.',
    failed:'Push was rejected or unreachable. Check your connection and permissions, then try again.',
    retry:'Try again shortly.', unsubscribe:'Unable to confirm. Reconnect to Pocket and try again.',
    unsupported:'This browser’s push service is not supported.',
    denied:'Permission was not granted. Notifications remain off.'
  };
  const t=k=>labels[k];
  const dialog=node('dialog','');dialog.id='alerts';dialog.setAttribute('aria-labelledby','alerts-title');
  const top=node('header','sheet-head'),title=node('h2',''),close=node('button','icon-btn','×');
  title.id='alerts-title';close.onclick=()=>dialog.close();top.append(title,close);
  const content=node('div','sheet-body');dialog.append(top,content);
  const banner=node('button','');banner.id='completion-alert';banner.hidden=true;
  const update=node('span','');update.id='completion-status';update.setAttribute('role','status');
  banner.setAttribute('aria-live','polite');banner.setAttribute('aria-atomic','true');
  const dot=node('span','unread-dot');dot.hidden=true;
  const onPhone=()=>!api.manager&&window.isSecureContext&&'Notification' in window&&
    'serviceWorker' in navigator&&'PushManager' in window;
  const fromHome=()=>navigator.standalone||matchMedia('(display-mode: standalone)').matches;
  const ios=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
  const receive=()=>prefs.get('tiinyGo.banners')!=='off';
  let api,info={},status='',busy=false,initial=true,latest=0,latestId='',timer,openOnLoad=ui.fragment==='#tasks',generation=0;
  const store='tiinyGo.taskSeen';
  let seen=Number(prefs.get(store))||0;
  function unread(value){
    dot.hidden=!value;
    $('unfold').classList.toggle('new-results',value);
    document.querySelector('[data-filter=history]').classList.toggle('has-results',value);
  }
  function visibleRow(){
    if(!latestId||document.hidden||$('tasks').hidden||$('room').inert||
       $('workspace').classList.contains('drawer')||document.querySelector('dialog[open]'))return;
    const row=Array.from($('task-list').children).find(r=>r.dataset.id===latestId);
    if(!row)return;
    const rect=row.getBoundingClientRect(),feed=$('feed').getBoundingClientRect();
    return {rect,feed};
  }
  function markIfVisible(){
    if(seen>=latest)return;
    const bounds=visibleRow();
    if(!bounds)return;
    const {rect,feed}=bounds;
    if(Math.min(rect.bottom,feed.bottom)-Math.max(rect.top,feed.top)<28)return;
    seen=Math.max(seen,latest);
    if(seen)prefs.set(store,String(seen));
    unread(false);
  }
  function openTasks(){
    banner.hidden=true;
    if(dialog.open)dialog.close();
    // A click can race the authenticated refresh on resume. Keep the intent
    // until the app can safely navigate without discarding work.
    openOnLoad=!api.openTasks();
  }
  function button(label,style,action){
    const b=node('button',style,label);
    b.type='button';b.disabled=busy;b.onclick=action;
    return b;
  }
  function draw(){
    title.textContent=t('title');close.setAttribute('aria-label',t('close'));
    const toggle=node('input','');toggle.type='checkbox';toggle.checked=receive();
    toggle.onchange=()=>{prefs.set('tiinyGo.banners',toggle.checked?'':'off');if(!toggle.checked)banner.hidden=true;};
    const row=node('label','switch');row.append(toggle,node('span','',t('inside')));
    const box=node('section','push-info');
    content.replaceChildren(row,node('p','minor',t('insideText')),box);
    box.append(node('h3','',t('system')));
    let issue=api.manager?'manager':ios()&&!fromHome()?'apple':!onPhone()?'unavailable':
      Notification.permission==='denied'?'blocked':'';
    if(info.enabled&&!issue)box.append(node('p','push-ok',t('on')));
    box.append(node('p','sub',t(issue||'explain')));
    if(!issue||info.enabled){
      const group=node('div','dual');
      if(info.enabled){
        group.append(button(t('disable'),'secondary',()=>act('disable')));
        if(!issue)group.append(button(t('test'),'primary',()=>act('test')));
      }else group.append(button(t('enable'),'primary',()=>act('enable')));
      box.append(group);
    }
    const msg=busy?'wait':status||(info.lastError?'failed':'');
    if(msg){
      const note=node('p',msg==='accepted'||busy?'sub':'warning',t(msg));
      note.setAttribute('role','status');box.append(note);
    }
  }
  function indicator(){
    const control=$('alerts-open');
    control.dataset.enabled=String(!!info.enabled&&!info.lastError);
    if(info.enabled)control.title=t(info.lastError?'failed':'on'); else control.removeAttribute('title');
  }
  async function register(){
    // Request permission synchronously inside the user's click, including on iOS.
    const permission=await Notification.requestPermission();
    if(permission!=='granted')return 'denied';
    const reg=await navigator.serviceWorker.getRegistration('/');
    if(!reg?.active||!reg.pushManager)return 'unavailable';
    const config=await api.request('alerts');
    const raw=atob(config.publicKey.replace(/-/g,'+').replace(/_/g,'/'));
    const key=Uint8Array.from(raw,c=>c.charCodeAt(0));
    let sub=await reg.pushManager.getSubscription();
    const existing=sub?.options?.applicationServerKey;
    if(sub&&(!existing||new Uint8Array(existing).toString()!==key.toString())){
      await sub.unsubscribe();sub=null;
    }
    if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
    info=await api.request('alerts/subscribe',{endpoint:sub.endpoint});
    return '';
  }
  async function act(action){
    if(busy)return;
    busy=true;status='';draw();
    const current=generation;
    try{
      if(action==='enable')status=await register();
      if(action==='disable'){
        await api.request('alerts/disable',{});
        info={enabled:false};
        if(onPhone())try{
          const reg=await navigator.serviceWorker.getRegistration('/');
          await (await reg?.pushManager?.getSubscription())?.unsubscribe();
        }catch{/* Pocket has already removed the destination. */}
      }
      if(action==='test'){
        const result=await api.request('alerts/test',{});
        status=result.accepted?'accepted':'failed';
      }
    }catch(e){
      status=e.code==='slow'?'retry':e.code==='push_endpoint'?'unsupported':action==='disable'?'unsubscribe':
        action==='enable'&&!e.status?'unavailable':'failed';
    }finally{
      busy=false;
      if(current!==generation)info={};
      indicator();
      if(dialog.open)draw();
    }
  }
  function sync(state){
    if(!busy){
      const changed=!!info.enabled!==!!state.alerts?.enabled||!!info.lastError!==!!state.alerts?.lastError;
      info=state.alerts||{};
      indicator();if(dialog.open&&changed)draw();
    }
    const completed=state.tasks.filter(x=>x.finishedAt&&['done','failed','uncertain'].includes(x.status));
    const last=completed.reduce((n,x)=>Math.max(n,x.finishedAt),0);
    if(!seen){seen=last||state.now||Date.now();prefs.set(store,String(seen));}
    const fresh=completed.filter(x=>x.finishedAt>Math.max(seen,latest));
    latest=last;
    latestId=completed.find(t=>t.finishedAt===last)?.id||'';
    if(fresh.length&&receive()&&!document.hidden&&!document.querySelector('dialog[open]')){
      const success=fresh.every(x=>x.status==='done');
      banner.textContent=success?'Task complete · View results →':
        'Task needs attention · View tasks →';
      // The visible row already carries the outcome. Keep the announcement,
      // without covering the heading or moving the card under a fingertip.
      const visible=success&&fresh.length===1&&visibleRow();
      const inList=visible&&visible.rect.top>=Math.max(visible.feed.top,$('task-filters').getBoundingClientRect().bottom-1)&&
        visible.rect.bottom<=visible.feed.bottom+1;
      clearTimeout(timer);
      banner.hidden=!!inList;
      update.textContent=inList?t('title')+' · '+window.GoUI.t('done'):'';
      timer=setTimeout(()=>{banner.hidden=true;update.textContent='';},5600);
    }
    unread(last>seen);
    dot.setAttribute('aria-label','New results');
    dot.title=dot.getAttribute('aria-label');
    if(last>seen)requestAnimationFrame(markIfVisible);
    initial=false;
    if(openOnLoad)setTimeout(()=>{if(openOnLoad&&!initial)openTasks();},0);
  }
  function init(bindings){
    api=bindings;
    document.body.append(dialog,banner,update);$('tasks-nav').append(dot);
    banner.onclick=openTasks;
    $('feed').addEventListener('scroll',markIfVisible,{passive:true});
    $('task-filters').addEventListener('click',()=>requestAnimationFrame(markIfVisible));
    document.addEventListener('close',()=>requestAnimationFrame(markIfVisible),true);
    dialog.addEventListener('click',e=>{
      const r=dialog.getBoundingClientRect();
      if(e.target===dialog&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))dialog.close();
    });
    if(!api.manager&&navigator.serviceWorker){
      navigator.serviceWorker.addEventListener('message',e=>{
        if(e.data?.type==='open-tasks'){
          if(initial)openOnLoad=true;else openTasks();
        }
      });
    }
    document.addEventListener('visibilitychange',()=>{if(document.hidden)banner.hidden=true;});
  }
  window.GoAlerts={init,sync,open(){
    if(!dialog.open){status='';draw();dialog.showModal();}
  },reset(){
    generation++;info={};initial=true;latest=0;
    if(dialog.open)dialog.close();
    clearTimeout(timer);banner.hidden=true;update.textContent='';latestId='';unread(false);
  }};
})();
