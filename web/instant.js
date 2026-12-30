// Guest codes stay in the owner's open sheet, never in navigation or browser storage.
(() => {
  'use strict';
  const {t}=window.GoUI;
  const $=id=>document.getElementById(id);
  const controls={chat:'chat',tasks:'guestTasks',voice:'guestVoice',files:'guestFiles'};
  const grants=permissions=>Object.entries(controls).filter(([k])=>permissions?.[k]===true).map(([,key])=>t(key)).join(' · ');
  const guestName=guest=>t('guestName')+' · '+guest.id.slice(-4).toUpperCase();
  const two=n=>String(n).padStart(2,'0');
  const clock=ms=>{
    const s=Math.max(0,Math.ceil(ms/1000)),h=Math.floor(s/3600);
    return (h?h+':':'')+two(Math.floor(s/60)%60)+':'+two(s%60);
  };
  const failure=code=>t(({tunnel_missing:'tunnelMissing',tunnel_lost:'tunnelLost',tunnel_timeout:'tunnelTimeout',
    tunnel_unavailable:'tunnelUnavailable',capacity:'instantMax',busy:'instantBusy',expired:'instantExpired'})[code]||'tunnelUnavailable');
  function owner({copy,ask,perform,button,stack,now,showDate,refresh}){
    const choices=[...document.querySelectorAll('#instant-minutes button')];
    // Older Pocket services still require the four explicit grant fields.
    const permissions=Object.freeze({chat:true,tasks:true,voice:true,files:true});
    const qr=$('instant-qr'),link=$('instant-link'),start=$('instant-start');
    let minutes=120,fixedMinutes=null,revision='',timer,disabled=false,until=0,signature='';
    function clear(){
      clearInterval(timer);
      until=0;revision='';link.value='';link.hidden=true;qr.removeAttribute('src');
      $('instant-invite').hidden=true;
    }
    function check(){
      start.disabled=disabled||!$('instant-invite').hidden;
      for(const b of choices){
        const selected=Number(b.dataset.minutes)===minutes;
        b.setAttribute('aria-pressed',String(selected));b.classList.toggle('selected',selected);
        b.disabled=disabled;
      }
    }
    for(const b of choices)b.onclick=()=>{minutes=Number(b.dataset.minutes);check();};
    start.onclick=()=>{
      if(start.disabled||!$('instant-invite').hidden||$('instant-setup').hidden)return;
      perform('instant/start',fixedMinutes?{}:{minutes,permissions});
    };
    $('instant-renew').onclick=()=>{
      const previous=link.value;
      if(!previous||now()>=until)return;
      ask(t('refreshTitle'),t('refreshDetail'),t('guestRefresh'),()=>{
        if(previous===link.value&&now()<until){
          if(fixedMinutes)perform('instant/renew',{revision});
          else perform('instant/renew',{minutes,permissions});
        }
      });
    };
    $('instant-stop').onclick=$('instant-end').onclick=()=>ask(t('instantStopTitle'),t('instantStopBody'),t('instantStop'),()=>perform('instant/stop'));
    $('instant-copy').onclick=()=>{if(link.value&&now()<until)copy(link.value,link);};
    qr.onload=()=>{if(link.value&&qr.currentSrc===qr.src)qr.classList.remove('loading-qr');};
    qr.onerror=()=>{if(link.value){qr.hidden=true;link.hidden=false;}};
    function tick(){
      if(!until)return;
      if(until<=now()){clear();refresh();return;}
      $('instant-expires').textContent=clock(until-now()).replace(/^0(?=\d:)/,'');
    }
    function update({instant,open,offline,working,src}){
      const live=instant?.status==='ready'||instant?.status==='starting';
      $('route-instant').classList.toggle('live',!!live);
      $('instant').hidden=!open;
      if(!open){clear();return;}
      fixedMinutes=instant?.fixedMinutes||null;
      $('instant-minutes').hidden=!!fixedMinutes;
      $('instant-length').hidden=!!fixedMinutes;
      const guests=instant?.guests||[],invite=instant?.invite;
      const waiting=instant?.status==='starting';
      const valid=!!(invite&&instant.status==='ready'&&!offline&&invite.expiresAt>now()&&
        /^https:\/\/[a-z0-9-]+\.trycloudflare\.com\/#guest=[\w-]{43}$/i.test(invite.url));
      const failed=instant?.status==='error'||!!invite&&!valid&&!offline&&invite.expiresAt>now();
      $('instant-error').hidden=!failed;
      $('instant-error').textContent=failed?failure(instant?.error):'';
      $('instant-wait').hidden=!waiting;
      if(waiting){
        const note=$('instant-wait').lastElementChild;
        note.dataset.t=instant.error==='tunnel_retry'?'instantRetry':'instantWait';
        note.textContent=t(note.dataset.t);
      }
      $('instant-setup').hidden=valid||waiting||guests.length>=3;
      $('instant-active').hidden=!live||valid&&!guests.length;
      $('instant-stop').hidden=valid;
      $('instant-help').hidden=valid||waiting;
      $('instant-count').textContent=t('instantLive')+' · '+guests.length+' / 3';
      $('instant-max').hidden=guests.length<3;
      disabled=offline||working||waiting||valid||guests.length>=3;
      $('instant-stop').disabled=$('instant-end').disabled=$('instant-renew').disabled=$('instant-copy').disabled=offline||working;
      if(!valid)clear();
      else{
        if(link.value!==invite.url){
          clear();link.value=invite.url;qr.hidden=false;
          revision=invite.revision||'';
          qr.classList.add('loading-qr');
          qr.src=/^[a-f0-9]{24}$/.test(revision)?src.replace(/qr\.svg$/,'qr/'+revision+'.svg'):src;
          $('instant-invite').hidden=false;
          timer=setInterval(tick,1000);
        }
        until=invite.expiresAt;tick();
        minutes=invite.minutes;
        $('instant-summary').textContent=t('guestCount').replace('{n}',guests.length)+' · '+
          t('guestDuration').replace('{time}',t('minute'+minutes));
      }
      check();
      // Keep focused revoke buttons stable across background status polls.
      const next=JSON.stringify([window.GoUI.locale,guests,working,offline]);
      if(next===signature)return;
      signature=next;
      $('instant-guests').replaceChildren(...guests.map(guest=>{
        const row=document.createElement('div'),title=guestName(guest);
        row.className='phone';
        const end=button('text-btn danger',t('instantRevoke'),null,()=>{
          ask(t('instantRevokeTitle'),title+' · '+t('instantRevokeBody'),t('instantRevoke'),()=>perform('instant/revoke',{id:guest.id}));
        });
        end.dataset.revoke=guest.id;end.disabled=working||offline;
        end.setAttribute('aria-label',t('instantRevoke')+' · '+title);
        row.append(stack(title,t('expires')+' '+showDate(guest.expiresAt)),end);
        return row;
      }));
    }
    return {update,clear};
  }
  window.TiinyInstant=Object.freeze({owner,clock,guestName,grants,failure});
})();
