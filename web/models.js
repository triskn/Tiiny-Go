// Model controls reflect the device's authorized snapshot. No client-side
// startup action, model download or model selection is triggered by polling.
'use strict';
window.setupModelCare = ({text,stack,button,icon,ask,open,run,recheck}) => {
  const ui=window.GoUI, {t}=ui, $=id=>document.getElementById(id);
  const pick=(key,id)=>t(key).replace('{model}',()=>id.split('/').pop());
  const status={ready:'careReady',missing:'careMissing',loading:'careLoading',idle:'careIdle',
    downloading:'careDownload',unsupported:'careUnsupported',checking:'careChecking',unknown:'careUnknown'};
  const problems={offline:'careOffline',busy:'careBusy',memory:'careMemory',failed:'careFailed',
    timeout:'careTimeout',permission:'careDenied',unsupported:'careUnsupportedHint',conflict:'careChanged'};
  const safeId=id=>typeof id==='string'&&id.length>0&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(id);
  let care,device,chat,voice,others,owner,tasks,model,offline,working,agent,issue='',signature='';
  const moving=()=>!!care&&(['checking','loading','unloading'].includes(care.phase)||
    care.models.some(x=>['loading','downloading'].includes(x.state)));
  const notice=button('','',null,open),message=text('span');
  notice.id='model-notice';notice.hidden=true;
  notice.setAttribute('aria-haspopup','dialog');
  message.setAttribute('role','status');
  const mark=text('span','care-indicator');
  mark.setAttribute('aria-hidden','true');
  notice.append(mark,message,icon('right'));
  $('connection').after(notice);

  function hint(row,detail=false){
    if(!care||!row)return '';
    if(offline)return t('lost');
    if(device.accessDenied)return t('modelAccess');
    if(!device.online||care.reason==='offline')return t('careOffline');
    if(care.phase==='unloading')return t('careUnloading');
    if(care.phase==='checking')return t('careCheck');
    if(row.state==='downloading')return pick('careDownloading',row.id);
    if(row.state==='missing')return pick('careGet',row.id)+(detail?' '+t(owner?'careAfterDownload':'carePhoneDownload'):'');
    if(row.state==='unsupported')return row.kind==='voice'?pick('voiceUnsupported',row.id):t('careUnsupportedHint');
    if(row.state==='loading'||care.phase==='loading'&&care.active===row.id)
      return pick(row.kind==='voice'?'voiceLoading':'careLoadingNow',row.id);
    if(row.state==='ready')return row.kind==='voice'?t('voiceCheck'):t('careCheck');
    if(care.reason==='memory'&&detail)return t('careMemory')+' '+t(owner&&others.length?'careMemoryReview':'careMemoryHint');
    if(Object.hasOwn(problems,care.reason))return t(problems[care.reason]);
    if(care.phase==='waiting')return t('careBusy');
    if(care.phase==='attention')return t('careFailed');
    if(row.kind==='voice'){
      if(row.state==='checking')return t('voiceCheck');
      if(row.state==='unknown')return pick('voiceUnknown',row.id);
      return pick(owner?'voiceManaged':'voiceManual',row.id);
    }
    return pick(owner?'careNotLoaded':'careLoadManual',row.id);
  }
  function sync(state,view={}){
    let next=state?.modelCare;
    // Until the first catalog read, the service reports an empty list. Keep
    // confirmed live capabilities available without guessing download state.
    if(!ui.guest&&Array.isArray(next?.models)&&!next.models.length){
      const d=state.device,waiting=next.phase==='checking'?'checking':'unknown';
      next={...next,models:[
        {id:d.model,kind:'chat',state:d.models.includes(d.model)?'ready':waiting},
        {id:d.asrModel||t('asr'),kind:'voice',state:d.asrReady?'ready':waiting}
      ]};
    }
    const valid=!ui.guest&&Array.isArray(next?.models)&&next.models.length===2&&
      next.models.every(x=>safeId(x?.id)&&Object.hasOwn(status,x.state))&&
      next.models.some(x=>x.kind==='chat')&&next.models.some(x=>x.kind==='voice');
    care=valid?next:null;
    if(care){
      // The model catalog and the capability endpoint refresh independently.
      // A working chat/ASR takes precedence over stale "loading" snapshots.
      const d=state.device;
      care={...care,models:care.models.map(row=>{
        const available=d.online&&(row.kind==='voice'?d.asrReady:d.models.includes(row.id));
        if(available)return {...row,state:'ready'};
        if(row.state==='ready')return {...row,state:'checking'};
        return care.phase==='loading'&&row.id===care.active&&row.state==='idle'?{...row,state:'loading'}:row;
      })};
      if(care.models.every(row=>row.state==='ready')&&
         ['loading','checking','attention'].includes(care.phase)&&!['conflict','permission'].includes(care.reason)){
        care={...care,phase:'ready',active:'',reason:''};
      }
    }
    const trigger=$('model-open');
    delete trigger.dataset.care;
    if(!care){
      message.textContent='';notice.hidden=true;
      device=chat=voice=others=null;owner=agent=false;issue=signature='';
      return false;
    }
    ({tasks,model,offline,working}=view);
    device=state.device;
    chat=care.models.find(x=>x.kind==='chat');voice=care.models.find(x=>x.kind==='voice');
    owner=care.management===true&&view.owner&&state.client.role==='owner'&&typeof care.enabled==='boolean'&&typeof care.cleanup==='boolean';
    // Never derive the unload set from /v1/models or the visible picker.
    others=owner&&Array.isArray(care.others)&&care.others.every(id=>safeId(id)&&id!==chat.id&&id!==voice.id)
      ? care.others.slice():[];
    agent=device.online&&device.ready===false&&device.models.includes(device.model);
    const missing=!device.models.includes(tasks?device.model:model);
    let note='';
    if(!offline){
      if(device.accessDenied)note=t('modelAccess');
      else if(!device.online)note=t('careOffline');
      else if(tasks&&agent)note=t('careAgent');
      else if(missing)note=!tasks&&device.models.length?t('modelUnavailable'):hint(chat);
      if(!note&&(moving()||care.phase==='attention'))trigger.dataset.care=moving()?'working':'attention';
    }
    // The live region changes only when the active page is blocked, never
    // for an unrelated voice model, a timestamp update or a successful load.
    if(message.textContent!==note)message.textContent=note;
    notice.hidden=!note;
    notice.dataset.tone=tasks&&agent?'tasks':moving()&&chat.state!=='missing'?'working':'attention';
    notice.disabled=working;
    notice.title=t(owner?'careManage':'careDetails');
    return !!note;
  }

  function rowFor(row,select){
    const loaded=device.models.includes(row.id);
    const primary=row.id===chat.id,isChat=row.kind==='chat',selectable=isChat&&loaded&&!tasks;
    const selected=isChat&&loaded&&row.id===(tasks?device.model:model);
    const line=selectable?button('care-row choice','',null,()=>select(row.id)):text('div','care-row');
    line.dataset.kind=isChat&&!primary?'alternative':row.kind;line.dataset.state=row.state;
    if(selectable){
      line.disabled=working||offline||!device.online;
      line.setAttribute('aria-pressed',String(selected));
    }
    const badge=text('span','care-badge');
    badge.append(icon(isChat?'chat':'mic'));
    const title=!isChat?'careVoice':primary&&!agent?'careChat':'chat';
    const info=stack(t(title),primary||!isChat?row.id.split('/').pop():row.id);
    info.lastChild.dir='auto';
    info.title=row.id;
    // A check marks the selected chat model. The status only answers
    // whether the model is ready, including when a task worker is paused.
    if(selected){
      const check=icon('check');
      check.classList.add('care-selected');
      info.firstChild.append(check);
    }
    const word=offline||!device.online?'offline':care.phase==='waiting'&&row.state==='idle'?'careWaiting':status[row.state];
    const label=text('span','care-state',t(word));
    if(word==='offline')line.dataset.state='offline';
    else if(['loading','downloading'].includes(row.state))label.prepend(text('i','spinner'));
    line.append(badge,info,label);
    return line;
  }
  function toggle(id,title,description,checked,disabled,change){
    const label=text('label','care-preference'),input=text('input');
    input.id=id;input.type='checkbox';input.autocomplete='off';input.checked=checked;input.disabled=disabled;
    input.setAttribute('role','switch');
    const info=stack(t(title),t(description));
    info.firstChild.id=id+'-label';info.lastChild.id=id+'-hint';
    input.setAttribute('aria-labelledby',id+'-label');input.setAttribute('aria-describedby',id+'-hint');
    input.onchange=()=>change(input.checked);
    label.append(info,input);
    return label;
  }
  function preferences(root,extra){
    // Keep the disclosure open during background refresh and preference
    // saves. When the sheet closes, the DOM and its transient state go away.
    const details=text('details','care-advanced');
    details.id='models-advanced';
    details.open=!!$('models-advanced')?.open;
    const summary=text('summary');
    summary.id='models-advanced-toggle';
    summary.append(icon('settings'),text('span','',t('careAdvanced')),icon('right'));
    details.append(summary);
    const group=text('div','care-preferences');
    const boot=care.boot==='enabled'?'careBoot':care.boot==='login'?'careLogin':'careApp';
    group.append(toggle('models-enabled','careAuto',boot,care.enabled,working||offline,
      enabled=>run('preferences',{enabled,cleanup:enabled&&care.cleanup})));
    group.append(toggle('models-auto-cleanup','careAutoCleanup','careSafe',care.enabled&&care.cleanup,
      !care.enabled||working||offline,cleanup=>run('preferences',{enabled:care.enabled,cleanup})));
    details.append(group);
    if(extra.length)otherModels(details,extra);
    if(others.length){
      const unload=button('secondary full',t('careUnload')+' ('+others.length+')',null,confirmCleanup);
      unload.id='models-cleanup';unload.disabled=working||offline||moving();
      unload.setAttribute('aria-haspopup','dialog');
      details.append(unload);
    }
    root.append(details);
  }
  function confirmCleanup(){
    if(!owner||!others.length||offline||working||moving())return;
    const ids=others.slice();
    ask(t('careConfirm'),t('careConfirmNote'),t('careUnload'),()=>run('cleanup',{models:ids}));
    const list=text('span','care-confirm');
    for(const id of ids)list.append(text('bdi','',id));
    $('confirm-body').append(list);
  }
  function otherModels(root,ids){
    const section=text('div','care-others');
    section.append(text('h3','',t('otherModels')));
    for(const id of ids){
      const role=/asr|transcribe/i.test(id)?'asr':/tts|supertonic/i.test(id)?'tts':/embed/i.test(id)?'embed':'other';
      const line=text('div','line');
      const info=stack(id,t(role));
      info.firstChild.dir='auto';
      line.append(icon(role==='asr'?'mic':role==='tts'?'speaker':'model'),info);
      section.append(line);
    }
    root.append(section);
  }
  function panel(body,select){
    if(!care)return false;
    const revision=JSON.stringify([ui.locale,owner,tasks,model,offline,working,issue,agent,care.phase,
      care.reason,care.active,care.models,others,care.enabled,care.cleanup,care.boot,
      device.models,device.loaded,device.online,device.accessDenied,device.asrReady]);
    if(revision===signature&&$('model-care'))return true;
    signature=revision;
    const focused=body.contains(document.activeElement)&&document.activeElement.id;
    const root=text('section');
    root.id='model-care';root.dataset.phase=care.phase;
    const needs=care.models.filter(x=>x.state!=='ready');
    const current=needs.find(row=>row.id===care.active)||needs[0];
    const rows=text('div','care-list');
    rows.append(rowFor(chat,select),rowFor(voice,select));
    root.append(rows);
    const status=offline?t('lost'):device.accessDenied?t('modelAccess'):!device.online?t('careOffline'):care.phase==='unloading'?t('careUnloading'):
      current?hint(current,true):care.phase==='checking'?t('careCheck'):
      care.phase==='waiting'?t('careActionBusy'):
      care.phase==='attention'&&Object.hasOwn(problems,care.reason)?t(problems[care.reason]):'';
    if(status){
      const note=text('p','care-note',status);
      note.id='models-hint';note.setAttribute('role','status');root.append(note);
    }
    if(owner&&(needs.length||care.phase==='attention'&&care.reason!=='conflict')){
      const load=button('soft-btn',t('carePrepare'),'refresh',()=>run('prepare',{}));
      load.id='models-prepare';load.disabled=working||offline||moving();
      root.append(load);
    }
    if(agent&&!offline&&tasks){
      const note=text('p','care-note',t('careAgent')+' '+t('careAgentDetail'));
      note.id='models-agent';root.append(note);
      if(recheck){
        const retry=button('soft-btn',t('careRecheck'),'refresh',recheck);
        retry.id='models-resume';retry.disabled=working;
        root.append(retry);
      }
    }
    if(issue){
      const error=text('p','warning',t(issue));
      error.id='models-error';error.setAttribute('role','alert');root.append(error);
    }
    const alternatives=[...new Set(device.models)].filter(id=>safeId(id)&&id!==chat.id&&id!==voice.id);
    if(alternatives.length){
      root.append(text('p','minor care-select',t(tasks?'taskModel':'careSelect')));
      const choices=text('div','care-list');
      choices.id='models-others';
      for(const id of alternatives)choices.append(rowFor({kind:'chat',id,state:'ready'},select));
      root.append(choices);
    }
    const extra=[...new Set([...(device.loaded||[]),...others])]
      .filter(id=>safeId(id)&&id!==chat.id&&id!==voice.id&&!device.models.includes(id));
    if(owner)preferences(root,extra);
    else if(extra.length)otherModels(root,extra);
    body.replaceChildren(root);
    if(focused)$(focused)?.focus({preventScroll:true});
    if(issue)$('models-error').scrollIntoView({block:'nearest'});
    return true;
  }
  return {sync,panel,moving,
    // Only show the hardware cue for a real transfer or load. The slower
    // catalog can still say "loading" after the live model is ready.
    activity(){
      if(!care||offline||!device?.online)return '';
      if(care.models.some(row=>row.state==='loading'))return t('careLoading');
      return care.models.some(row=>row.state==='downloading')?t('careDownload'):'';
    },
    canRun:(path,payload)=>!!owner&&!offline&&!working&&
      (path==='preferences'||!moving()&&(path==='prepare'||path==='cleanup'&&others.length>0&&
        JSON.stringify(payload.models)===JSON.stringify(others))),
    voice:()=>care?hint(voice,true):'',
    voicePending:()=>!!voice&&['checking','loading','downloading'].includes(voice.state),
    error(code){
      issue=!code?'':code==='busy'?'careActionBusy':code==='conflict'?'careChanged':
        code==='permission'?'modelAccess':code==='owner'?'accessError':code==='network'?'lost':'careSaveFailed';
    }
  };
};
