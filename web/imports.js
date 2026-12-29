// Temporary, user-selected files only. No microphone, playback or persistent storage.
'use strict';
window.setupImports = ({request,field,updateComposer,toast,feedback,canImport,explain,unpair,resetWeb,copy,icon,voiceIssue,voiceError,recheck}) => {
  const ui=window.GoUI;
  const words={
    open:'Import a file',button:'Import',review:'Review text',
    docs:'Extract text',audio:'Transcribe audio',
    docTypes:'PDF, DOCX, TXT, MD, CSV · 10 MB',
    audioTypes:'M4A, MP3, WAV & more · 10 min · 30 MB',
    note:'Files go to the agent for processing. Audio goes to the model gateway. Review the text before adding it to your draft.',
    reading:'Reading file…',extract:'Extracting text on Pocket…',
    decoding:'Preparing audio…',progress:'Transcribing audio · {0} of {1}',
    stay:'Keep this page open. Cancelling stops further uploads. Pocket may finish processing data already sent.',
    edit:'Editable preview',copy:'Copy',restore:'Restore full text',
    add:'Add to draft',added:'Added to your draft. Review before sending.',
    count:'{0} characters · {1} available',
    full:'Your draft is full. Copy this text or close and shorten your draft.',
    choose:'Shorten the text or choose an excerpt.',
    from:'From',to:'to',excerpt:'Preview range',
    invalidRange:'Choose a valid range of up to {0} characters.',
    partial:'Stopped at part {0} of {1}. Only earlier results are shown.',
    skipped:'No speech detected in {0} of the segments.',
    format:'Choose a supported file type below.',
    empty:'The file is empty. Choose another file.',
    fileRead:'Couldn’t read this file. Save it locally and try again.',
    unavailable:'This browser doesn’t support file import.',
    audioUnavailable:'Can’t decode this audio or read its duration. Try an MP3 or WAV file.',
    audioLength:'Choose a recording between 0.3 seconds and 10 minutes.',
    audioSize:'Choose an audio file up to 30 MB.',
    silence:'No speech detected. Choose a recording with clear speech.',
    document_invalid:'Can’t read this document. Check its format or save it as TXT.',
    document_empty:'No text found. Run text recognition on scanned pages first.',
    document_encrypted:'Remove password protection before importing.',
    document_too_long:'Split this document into files of up to 100,000 characters.',
    document_too_large:'This document is too large or complex. Split it into files under 10 MB.',
    document_unavailable:'Pocket can’t process this document right now. Try a TXT file.'
  };
  if(ui.guest)words.note='Choosing a file sends its contents through Cloudflare to Pocket. Avoid sensitive files. Review the text before adding it.';
  const say=(key,...values)=>words[key].replace(/\{(\d+)\}/g,(_,i)=>values[i]);
  const $=id=>document.getElementById('import-'+id);
  const open=document.getElementById('imports-open'),dialog=document.createElement('dialog');
  const clip='M20.5 11.5 11 21a6.36 6.36 0 0 1-9-9l10-10a4.24 4.24 0 0 1 6 6l-10 10a2.12 2.12 0 0 1-3-3L14 6.5';
  const fileIcon='M6 2h8l5 5v13q0 2-2 2H6q-2 0-2-2V4q0-2 2-2ZM14 2v6h5M8 12h7M8 16h5';
  const soundIcon='M2 10v4m4-8v12m4-15v18m4-14v10m4-12v14m4-9v4';
  function glyph(d){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.classList.add('i');
    const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',d);
    svg.append(path);return svg;
  }
  open.append(glyph(clip),document.createElement('span'));
  open.setAttribute('aria-controls','imports');
  dialog.id='imports';dialog.setAttribute('aria-labelledby','import-title');
  // Only static markup. All names, messages and extracted text are inserted as plain text.
  dialog.innerHTML=`
    <div class="sheet-head"><h2 id="import-title"></h2><button type="button" id="import-close" class="icon-btn"></button></div>
    <div class="sheet-body">
      <p id="import-error" class="warning" role="alert" hidden></p>
      <div id="import-pick">
        <button type="button" id="import-choose-document" class="import-choice">
          <span class="import-mark"></span><span class="stack"><strong data-i="docs"></strong><small data-i="docTypes"></small></span>
        </button>
        <button type="button" id="import-choose-audio" class="import-choice">
          <span class="import-mark"></span><span class="stack"><strong data-i="audio"></strong><small data-i="audioTypes"></small></span>
        </button>
        <input hidden id="import-document" type="file" accept=".pdf,.docx,.txt,.md,.csv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown,text/csv">
        <input hidden id="import-audio" type="file" accept=".m4a,.mp3,.wav,.aac,.ogg,.opus,.flac,audio/mp4,audio/mpeg,audio/wav,audio/aac,audio/ogg,audio/flac">
        <div class="import-note minor"><span data-i="note"></span></div>
      </div>
      <div id="import-work" hidden>
        <div class="line"><bdi id="import-name" class="ellipsis"></bdi><small id="import-size"></small></div>
        <div id="import-busy" hidden>
          <div role="status"><span class="spinner"></span><span id="import-status"></span></div>
          <progress id="import-progress" aria-labelledby="import-status" hidden></progress>
          <p class="minor" data-i="stay"></p>
          <button type="button" id="import-cancel" class="secondary full"></button>
        </div>
        <div id="import-result" hidden>
          <p id="import-skipped" class="minor" hidden></p>
          <div class="line">
            <label for="import-preview" data-i="edit"></label>
            <button type="button" id="import-copy" class="text-btn"><span data-i="copy"></span></button>
          </div>
          <textarea id="import-preview" rows="6" dir="auto" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-describedby="import-count"></textarea>
          <div class="line">
            <small id="import-count"></small>
            <button type="button" id="import-restore" class="text-btn" data-i="restore" hidden></button>
          </div>
          <div id="import-range" hidden>
            <p class="minor" id="import-guide"></p>
            <div id="import-limits">
              <label for="import-start" data-i="from"></label>
              <input type="number" id="import-start" min="1" inputmode="numeric" autocomplete="off">
              <label for="import-end" data-i="to"></label>
              <input type="number" id="import-end" min="1" inputmode="numeric" autocomplete="off">
              <button type="button" id="import-excerpt" class="soft-btn" data-i="excerpt"></button>
            </div>
          </div>
          <button type="button" id="import-add" class="primary full" data-i="add"></button>
        </div>
      </div>
    </div>`;
  document.body.append(dialog);
  $('close').append(icon('close'));
  $('copy').prepend(icon('copy'));
  dialog.querySelector('.import-note').prepend(icon('shield'));
  for(const [kind,path] of [['document',fileIcon],['audio',soundIcon]]){
    const button=$('choose-'+kind),input=$(kind);
    button.firstElementChild.append(glyph(path));button.append(icon('right'));
    button.onclick=()=>pick(kind);
    input.onchange=()=>{
      const file=input.files[0];
      input.value='';
      if(!session||session.picker!==kind)return;
      session.picker='';
      if(!file)return;
      if(session.parked||document.hidden)session.selection={file,kind};
      else processFile(session,file,kind);
    };
    input.addEventListener('cancel',event=>{
      event.stopPropagation();
      if(session?.picker===kind)session.picker='';
    });
  }

  const preview=$('preview'),start=$('start'),end=$('end');
  let session=null,state=null,locale='';
  function update(next,verified=false){
    state=next;
    if(locale!==ui.locale){
      locale=ui.locale;
      open.lastChild.textContent=say('button');
      open.title=say('open');open.setAttribute('aria-label',open.title);
      $('close').setAttribute('aria-label',ui.t('close'));
      $('cancel').textContent=ui.t('cancel');
      for(const node of dialog.querySelectorAll('[data-i]'))node.textContent=say(node.dataset.i);
    }
    open.disabled=!state||!!session||field.readOnly||!canImport();
    // Returning from a native Files picker can trigger a background + re-auth cycle.
    // A pending selection stays in memory until an authorized foreground update.
    if(verified&&session&&session.client!==state.client.id)return stop();
    if(verified&&session&&(!canUse('document')||session.kind==='audio'&&!canUse('audio')))return stop();
    if(verified&&session?.audioHint&&!(session.audioHint==='service'&&state.device.online&&state.device.asrReady)){
      const nextIssue=audioIssue();
      if(nextIssue!==$('error').textContent)warn(nextIssue);
      session.audioHint=!!nextIssue;
    }
    if(verified&&session?.parked&&state&&!document.hidden){
      session.parked=false;
      if(session.snapshot){
        preview.value=session.snapshot.text;$('name').textContent=session.snapshot.name;
        session.snapshot=null;
      }
      if(!dialog.open)dialog.showModal();
      const selected=session.selection;
      session.selection=null;
      if(selected)processFile(session,selected.file,selected.kind);
    }
  }
  function warn(message=''){
    $('error').textContent=message;$('error').hidden=!message;
    dialog.querySelector('.sheet-body').scrollTop=0;
  }
  function stop(){
    if(!session)return;
    const old=session;session=null;
    old.abort.abort();old.selection=old.full=old.snapshot=null;
    if(dialog.open)dialog.close();
    for(const node of dialog.querySelectorAll('input,textarea'))node.value='';
    for(const key of ['name','size','status','count','skipped'])$(key).textContent='';
    warn();updateComposer();
  }
  open.onclick=()=>{
    if(session||!state||field.readOnly||!canImport()||document.hidden)return;
    if(!dialog.showModal||!window.File?.prototype.arrayBuffer)return feedback(say('unavailable'));
    session={abort:new AbortController(),client:state.client.id};
    $('title').textContent=say('open');
    $('pick').hidden=false;$('work').hidden=true;
    warn();dialog.showModal();updateComposer();
  };
  $('cancel').onclick=$('close').onclick=stop;
  dialog.addEventListener('cancel',event=>{event.preventDefault();stop();});
  dialog.addEventListener('close',()=>{if(!dialog.open&&!session?.parked)stop();});
  function suspend(){
    if(!session||session.parked)return;
    const previewing=!$('work').hidden&&!$('result').hidden;
    if(!previewing&&!session.picker&&!session.selection){
      if(!session.parts?.length)return stop();
      // An interrupted transfer is never replayed. Only completed text can be
      // recovered after this same client reauthenticates in the foreground.
      session.interrupted=true;
      session.abort.abort();
      showPreview(session.parts.join('\n'));
      warn(say('partial',session.part,session.total));
    }
    session.parked=true;
    if(!$('work').hidden&&!$('result').hidden){
      session.snapshot={text:preview.value,name:$('name').textContent};
      preview.value='';$('name').textContent='';
    }
    if(dialog.open)dialog.close();
  }
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden||!session||session.parked)return;
    if(session.picker||session.selection)suspend();
    else stop();
  });
  const audioContext=window.OfflineAudioContext||window.webkitOfflineAudioContext;
  function audioIssue(){
    if(!audioContext)return say('audioUnavailable');
    return state?voiceIssue():ui.t('voiceOffline');
  }
  function pick(kind){
    if(!session||session.parked||!canUse(kind))return;
    session.kind=kind;
    const issue=kind==='audio'?audioIssue():'';
    session.audioHint=!!issue;
    warn(issue);
    if(issue)return;
    session.picker=kind;
    $(kind).click();
  }
  function canUse(kind){
    return !ui.guest||state?.client.permissions?.files===true&&(kind!=='audio'||state.client.permissions.voice===true);
  }

  function separator(){return field.value&&!/\s$/.test(field.value)?'\n':'';}
  function remaining(){return Math.max(0,6000-Array.from(field.value).length-separator().length);}
  function count(){
    const length=Array.from(preview.value).length,room=remaining();
    $('count').textContent=say('count',length,room);
    $('copy').disabled=!preview.value;
    $('add').disabled=!preview.value.trim()||length>room;
    $('restore').hidden=!session.full;
    $('range').hidden=!!room&&length<=room;
    $('limits').hidden=!room;
    $('guide').textContent=say(room?'choose':'full');
    start.max=end.max=length;start.value=1;end.value=Math.min(length,room);
  }
  preview.oninput=count;
  $('copy').onclick=()=>copy(preview.value,preview);
  start.oninput=()=>{
    if(start.validity.valid&&start.value)end.value=Math.min(Number(end.max),start.valueAsNumber+remaining()-1);
  };
  $('excerpt').onclick=()=>{
    const a=start.valueAsNumber,b=end.valueAsNumber,room=remaining();
    if(!Number.isInteger(a)||!Number.isInteger(b)||a<1||b<a||b>Number(end.max)||b-a+1>room){
      $('guide').textContent=say('invalidRange',room);return;
    }
    session.full??=preview.value;
    preview.value=Array.from(preview.value).slice(a-1,b).join('');
    preview.scrollTop=0;count();
  };
  $('restore').onclick=()=>{
    preview.value=session.full;session.full=null;preview.scrollTop=0;count();
  };
  $('add').onclick=()=>{
    if(!session||!state||document.hidden||!dialog.open)return;
    const value=preview.value;
    if(!value.trim()||Array.from(value).length>remaining())return count();
    resetWeb();
    field.value+=separator()+value;
    stop();feedback();field.scrollTop=field.scrollHeight;
    toast(say('added'),'draft');
  };

  const MiB=1024*1024,RATE=16000;
  const fail=code=>{throw Object.assign(new Error('Import'),{code});};
  function guard(job){
    if(job!==session||!dialog.open||document.hidden||job.abort.signal.aborted)fail('aborted');
  }
  function showPreview(value,skipped=0){
    $('busy').hidden=true;$('result').hidden=false;
    $('title').textContent=say('review');
    $('skipped').hidden=!skipped;
    $('skipped').textContent=skipped?say('skipped',skipped):'';
    preview.value=value;preview.scrollTop=0;count();
  }
  async function processFile(job,file,kind){
    if(!canUse(kind))return stop();
    const audio=kind==='audio',ext=/\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase();
    if(!(audio?['m4a','mp3','wav','aac','ogg','opus','flac']:['txt','md','csv','docx','pdf']).includes(ext))return warn(say('format'));
    if(!file.size)return warn(say('empty'));
    if(file.size>(audio?30:10)*MiB)return warn(say(audio?'audioSize':'document_too_large'));
    const issue=audio?audioIssue():'';
    if(issue){job.audioHint=true;return warn(issue);}
    warn();
    $('pick').hidden=true;$('work').hidden=false;
    $('busy').hidden=false;$('result').hidden=true;$('progress').hidden=true;
    $('name').textContent=file.name.replace(/[\u202a-\u202e\u2066-\u2069]/g,'');
    $('size').textContent=file.size>=MiB?(file.size/MiB).toFixed(1)+' MB':Math.ceil(file.size/1024)+' KB';
    $('status').textContent=say('reading');
    const parts=job.parts=[];
    try{
      if(audio){
        $('status').textContent=say('decoding');
        const skipped=await transcribe(job,file,parts);
        guard(job);
        if(!parts.length)fail('silence');
        showPreview(parts.join('\n'),skipped);
      }else{
        const bytes=await file.arrayBuffer();
        guard(job);
        $('status').textContent=say('extract');
        const result=await request('import/'+ext,bytes,job.abort);
        guard(job);
        if(typeof result.text!=='string'||!result.text.trim())fail('document_empty');
        if(Array.from(result.text).length>100000)fail('document_too_long');
        showPreview(result.text);
      }
    }catch(error){
      if(job!==session||!dialog.open||job.interrupted)return;
      if(error.status===401){stop();unpair(ui.t('expired'));return;}
      const message=ui.guest&&error.code==='full'?ui.t('guestUploadLimit'):
        error.code==='audio'?say('audioUnavailable'):
        Object.hasOwn(words,error.code)?say(error.code):!error.code?say('fileRead'):audio?voiceError(error):explain(error);
      if(parts.length){
        showPreview(parts.join('\n'));
        warn(say('partial',job.part,job.total)+' '+message);
      }else{
        job.abort=new AbortController();
        job.audioHint=audio&&error.code==='asr_unavailable'&&(state?.device.asrReady?'service':true);
        $('pick').hidden=false;$('work').hidden=true;
        warn(message);
      }
      if(audio&&error.code==='asr_unavailable')recheck();
    }
  }

  // Check duration before allocating decoded audio. This detached element only
  // loads local metadata. Decoding uses an offline graph with no audio output.
  function duration(file,signal){
    return new Promise((resolve,reject)=>{
      const audio=new Audio(),url=URL.createObjectURL(file);
      const timer=setTimeout(done,12000);
      function done(){
        const seconds=audio.duration;
        clearTimeout(timer);signal.removeEventListener('abort',done);
        audio.onloadedmetadata=audio.onerror=null;
        audio.removeAttribute('src');audio.load();URL.revokeObjectURL(url);
        if(Number.isFinite(seconds)&&seconds>0)resolve(seconds);
        else reject(new Error('metadata'));
      }
      signal.addEventListener('abort',done,{once:true});
      audio.preload='metadata';audio.onloadedmetadata=audio.onerror=done;audio.src=url;audio.load();
    });
  }
  async function decode(job,file){
    let seconds,buffer;
    try{seconds=await duration(file,job.abort.signal);}catch{fail('audioUnavailable');}
    guard(job);
    if(seconds<0.3||seconds>600)fail('audioLength');
    const raw=await file.arrayBuffer();
    guard(job);
    try{
      // decodeAudioData resamples to the context rate. Never create a live context.
      buffer=await new audioContext(1,1,RATE).decodeAudioData(raw);
    }catch{fail('audioUnavailable');}
    guard(job);
    if(buffer.sampleRate!==RATE||!buffer.numberOfChannels)fail('audioUnavailable');
    if(buffer.length<RATE*0.3||buffer.length>RATE*600)fail('audioLength');
    // Downmix in place. Keep only the mono samples and one short PCM packet.
    const mono=buffer.getChannelData(0);
    if(buffer.numberOfChannels>1){
      for(let n=1;n<buffer.numberOfChannels;n++){
        const channel=buffer.getChannelData(n);
        for(let i=0;i<mono.length;i++)mono[i]+=channel[i];
      }
      for(let i=0;i<mono.length;i++)mono[i]/=buffer.numberOfChannels;
    }
    return mono;
  }
  function segments(samples){
    const ranges=[];
    for(let from=0;from<samples.length;){
      let to=samples.length;
      if(to-from>18*RATE){
        // Favor a quiet 80 ms window near the end, leaving at least one
        // second for the last packet. Adjacent packets never overlap or gap.
        let best=Infinity;
        for(let at=Math.min(from+18*RATE,to-RATE);at>=from+14*RATE;at-=320){
          let energy=0;
          for(let i=at-640;i<at+640;i++)energy+=samples[i]*samples[i];
          if(energy<best*0.9){best=energy;to=at;}
          if(best<1280*0.003**2)break;
        }
      }
      ranges.push([from,to]);from=to;
    }
    return ranges;
  }
  async function transcribe(job,file,parts){
    const samples=await decode(job,file);
    let skipped=0;
    try{
      const cuts=segments(samples),progress=$('progress');
      job.total=cuts.length;
      progress.hidden=false;progress.max=cuts.length;progress.value=0;
      for(const [from,to] of cuts){
        guard(job);
        if(!canUse('audio'))return stop();
        if(!state?.device.online||!state.device.asrReady)fail('asr_unavailable');
        job.part=progress.value+1;
        $('status').textContent=say('progress',job.part,cuts.length);
        const bytes=new Uint8Array((to-from)*2),pcm=new DataView(bytes.buffer);
        let audible=false;
        for(let i=from;i<to;i++){
          const sample=Math.max(-32768,Math.min(32767,Math.round(samples[i]*32768)));
          if(Math.abs(sample)>=48)audible=true; // Match device/voice.py.
          pcm.setInt16((i-from)*2,sample,true);
        }
        try{
          if(!audible)skipped++;
          else{
            const result=await request('transcribe',bytes.buffer,job.abort);
            guard(job);
            if(typeof result.text!=='string'||!result.text.trim())fail('asr');
            parts.push(result.text.trim());
          }
        }catch(error){
          if(error.status!==422||error.code!=='silence')throw error;
          skipped++;
        }finally{bytes.fill(0);}
        progress.value=job.part;
      }
      return skipped;
    }finally{samples.fill(0);}
  }
  return {active:()=>!!session,suspend,stop,update};
};
