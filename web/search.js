// One explicit search per draft. No search term, opt-in or provider goes into browser storage.
'use strict';
window.setupWebSearch=({field,text,icon,showDate,updateComposer,provider})=>{
  const {t}=window.GoUI,$=id=>document.getElementById(id);
  const toggle=$('web-toggle'),input=$('web-query'),warning=$('web-warning');
  const credential=q=>/#(?:pair|owner|guest)=|(?:^|[^a-z0-9_-])[a-z0-9_-]{43}(?![a-z0-9_-])/i.test(q);
  const valid=q=>!!q&&Array.from(q).length<=240&&!credential(q)&&
    !/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(q);
  let destination='',custom=null;
  function reset(){
    destination='';custom=null;toggle.checked=false;input.value='';
    $('web-fields').hidden=true;
  }
  // A shortcut may fill only the exact query reviewed in its opt-in dialog.
  function prepare(approvedProvider,value){
    if(!approvedProvider||approvedProvider!==provider()||!valid(value))return false;
    reset();destination=approvedProvider;custom=value;toggle.checked=true;
    return true;
  }
  reset();
  toggle.onchange=()=>{
    const checked=toggle.checked;
    reset();
    if(checked&&provider()){
      destination=provider();
      toggle.checked=true;
    }
    updateComposer();
  };
  input.oninput=()=>{custom=input.value;updateComposer();};
  input.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing){e.preventDefault();field.focus();}
  };
  $('web-reset').onclick=()=>{custom=null;updateComposer();field.focus();};

  function query(){
    if(!toggle.checked)return undefined;
    const q=input.value.trim();
    return destination&&destination===provider()&&valid(q)?q:'';
  }
  function update({daily,masked,report}){
    const on=toggle.checked,draft=field.value.trim(),separate=report||draft&&!valid(draft);
    $('web-mode').hidden=!provider()&&!on;
    toggle.disabled=field.readOnly;
    $('web-fields').hidden=!on||masked;
    const tag=$('local-note'),caption=on?'webTag':'tag';
    if(tag.dataset.t!==caption){
      tag.dataset.t=caption;tag.replaceChildren(icon('shield'),t(caption));
    }
    if(!on||masked)return;
    const preview=custom??(report?report.query:separate?'':draft);
    if(input.value!==preview)input.value=preview;
    input.readOnly=field.readOnly;
    input.placeholder=t(separate||custom!==null?'webSeparate':'webHint');
    $('web-reset').hidden=custom===null||!!separate||!draft;
    $('web-reset').disabled=field.readOnly;
    // Keep a single logical query but wrap it so it can be reviewed on a phone.
    const scroll=input.scrollTop;
    input.style.height='auto';
    input.style.height=input.scrollHeight+'px';
    input.scrollTop=scroll;
    $('web-note').textContent=t(daily?'webDaily':'webNote').replace('{provider}',()=>destination);
    const changed=destination!==provider();
    const issue=changed?t('webChange'):query()===''&&(draft||custom!==null)?
      t(credential(custom??draft)?'webCredential':'webInvalid'):'';
    warning.hidden=!issue;warning.textContent=issue;
    input.setAttribute('aria-invalid',String(!!issue));
  }

  // Source numbers never shift when a malformed record is dropped. No remote icons or previews.
  function parse(row){
    if(typeof row?.url!=='string'||typeof row.title!=='string'||row.url.length>1600
       ||!/^https:\/\/[a-z0-9.-]+(?::443)?(?:[/?#]|$)/i.test(row.url)
       ||/[\s\\<>"\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(row.url))return null;
    try{
      const url=new URL(row.url),host=url.hostname;
      if(url.username||url.password||url.port||!/\.[a-z]{2,63}$/.test(host)
         ||/\.(?:localhost|local|internal|lan|localdomain|home|arpa|onion)$/.test(host))return null;
      return {href:url.href,host,title:row.title.replace(/[\u202a-\u202e\u2066-\u2069]/g,'').trim()||host};
    }catch{return null;}
  }
  function link(source){
    const a=text('a');
    a.href=source.href;a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';
    a.title=source.host+' · '+t('webVisit');
    return a;
  }
  // Model text can refer to returned sources but cannot contribute new clickable destinations.
  function render(host,item,links){
    const detached=text('div');
    window.TiinyFormat.render(detached,item.result,window.GoUI.locale);
    for(const a of detached.querySelectorAll('a')){
      if(!links.some(source=>source?.href===a.href))a.replaceWith(...a.childNodes);
    }
    const walker=document.createTreeWalker(detached,NodeFilter.SHOW_TEXT),targets=[];
    while(walker.nextNode()){
      const node=walker.currentNode;
      if(node.data.includes('[')&&!node.parentElement.closest('code,pre,a,button'))targets.push(node);
    }
    let remaining=120;
    for(const node of targets){
      let offset=0;
      const parts=[];
      for(const m of node.data.matchAll(/\[([1-9]\d?)\]/g)){
        if(!remaining)break;
        const source=links[Number(m[1])-1];
        if(!source)continue;
        const a=link(source);
        a.className='web-cite';a.textContent=m[0];a.setAttribute('aria-label',m[1]+' · '+source.host);
        parts.push(node.data.slice(offset,m.index),a);
        offset=m.index+m[0].length;remaining--;
      }
      if(offset)node.replaceWith(...parts,node.data.slice(offset));
    }
    host.replaceChildren(...detached.childNodes);
  }
  function result(item,host){
    if(!item.webQuery){
      if(host)window.TiinyFormat.render(host,item.result||'',window.GoUI.locale);
      return null;
    }
    const links=Array.isArray(item.sources)?item.sources.map(parse):[];
    if(host)render(host,item,links);
    const usable=links.filter(Boolean);
    const meta=text('div','web-meta');
    const by=[item.webProvider,item.searchedAt&&showDate(item.searchedAt)].filter(Boolean).join(' · ');
    meta.append(icon('globe'),text('span','',by||t('webSearch')),text('bdi','',item.webQuery));
    if(!usable.length)return meta;
    const list=text('details','web-sources'),title=text('summary');
    title.append(icon('globe'),text('span','',t('webSources')+' · '+usable.length),text('small','ellipsis',usable[0].host),icon('down'));
    list.append(title,meta);
    list.ontoggle=()=>{
      if(list.open&&list.isConnected)list.scrollIntoView({block:'nearest'});
    };
    links.forEach((source,index)=>{
      if(!source)return;
      const a=link(source),copy=text('span');
      copy.append(text('bdi','',source.title),text('small','',source.host));
      a.append(text('span','',String(index+1)),copy,icon('external'));
      list.append(a);
    });
    return list;
  }
  return {reset,update,query,result,prepare,valid,credential};
};
