import {iconHost} from './favicons.mjs';
import {request} from './publish.mjs';

// 按页面（而非域名）去重，既不发送查询和片段，也不改写原收藏地址。
function target(value) {
  const hostname=iconHost(value);
  if(!hostname || /[\s\\]/.test(value))return null;
  const {pathname}=new URL(value);
  if(pathname.length>2048 || pathname.startsWith('//'))return null;
  return {hostname,pathname};
}

function repository({hostname,pathname}) {
  // 只缩短仓库首页，不处理 Issue、发布页或文件路径。
  const repo=hostname==='github.com' && pathname.match(/^\/([\w-]+)\/([\w.-]+)\/?$/);
  if(repo && !/^(orgs|users|topics|settings|features|collections|marketplace|login|sponsors)$/i.test(repo[1]))return repo[2];
}

export function titleLookup(state,input,hint,changed) {
  let page=null,job=null,source='';
  function stop() {
    clearTimeout(job?.timer);job?.controller.abort();job=null;hint.textContent='';
  }
  function edit() {stop();source='';}
  function start() {
    if(!job || job.pending)return job?.pending;
    const active=job;
    clearTimeout(active.timer);hint.textContent='读取中…';
    const signal=AbortSignal.any([active.controller.signal,AbortSignal.timeout(6000)]);
    active.pending=request('/api/title',state.csrf,page,signal).catch(()=>({})).then(({title})=>{
      if(active!==job || input.value)return;
      const repo=repository(page);
      if(!title && !repo){hint.textContent='可手填';return;}
      const useRepo=repo && (!title || title.toLowerCase().includes(page.pathname.slice(1).replace(/\/$/,'').toLowerCase()));
      input.value=useRepo?repo:title;
      source=title?'page':'url';hint.textContent=source==='page'?'已获取':'从网址识别';changed();
    }).finally(()=>{if(active===job)job=null;});
    return active.pending;
  }
  function queue() {
    if(page && !input.value)job={controller:new AbortController(),timer:setTimeout(start,450)};
  }
  function change(value) {
    const next=target(value);
    if(next?.hostname===page?.hostname && next?.pathname===page?.pathname)return;
    if(source)input.value='';
    edit();page=next;queue();
  }
  function restore(value,held) {
    stop();page=target(value);source=held?.autoTitle||'';
    if(source)hint.textContent=source==='url'?'从网址识别':'已获取';
    if(held?.retryTitle)queue();
  }
  return {edit,change,restore,start,stop,get pending(){return !!job;},
    snapshot:()=>({autoTitle:source,retryTitle:!!job})};
}
