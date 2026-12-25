import {key,difference} from '../../js/editor.mjs';
import {references,batchLimit} from '../../js/photos.mjs';
import {mergeDraft} from './drafts.mjs';
import {$,el,error} from './dom.mjs';
import {source} from './images.mjs';

export async function request(path,csrf,body,signal=AbortSignal.timeout(45000)) {
  const opts={cache:'no-store',redirect:'error',signal};
  if(body) Object.assign(opts,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)});
  const response=await fetch(path,opts);
  const data=await response.json();
  if(!response.ok) throw Object.assign(Error(data.error||'操作失败，请重试'),{status:response.status});
  return data;
}
export function pendingImages(state) {
  const refs={icon:references(state.records,'icon'),cover:references(state.records,'cover')};
  return state.photos.filter(p=>refs[p.kind].has(p.name) && !state.files[p.kind].includes(p.name));
}

export function siteChanges(before,after) {
  // 同一网址可收藏多次。先抵消完全相同的条目，再匹配同名修改，最后才按网址识别改名。
  const remaining=new Set(before.keys());
  const rows=after.map(site=>({site,action:'新增'}));
  function match(by,action) {
    if(!remaining.size)return;
    const slots=new Map();
    for(const i of remaining) {
      const id=by(before[i]);
      if(!slots.has(id))slots.set(id,[]);
      slots.get(id).push(i);
    }
    for(const row of rows) {
      if(row.action!=='新增')continue;
      const i=slots.get(by(row.site))?.pop();
      if(i===undefined)continue;
      remaining.delete(i);row.action=action;
    }
  }
  match(key,'');
  match(site=>key([site.url,site.name]),'修改');
  match(site=>site.url,'修改');
  return {updates:rows.filter(row=>row.action),removed:Array.from(remaining,i=>before[i])};
}

export function initPublish(state,applyBase,needLogin) {
  const review=$('#review'),diff=$('#diff'),submit=$('#confirm'),summary=$('#summary');
  const snapshot=()=>request('/api/snapshot');
  let busy=false;
  review.oncancel=e=>{if(busy)e.preventDefault();};
  function start(title,action) {
    $('#review-title').textContent=title;
    submit.hidden=!action;submit.textContent=action;
    diff.replaceChildren();summary.replaceChildren();error(review);
    if(!review.open)review.showModal();
    review.querySelector('.fields').scrollTop=0;
  }
  function confirmAction(action) {
    submit.onclick=async()=>{
      if(busy)return;
      busy=true;
      const controls=review.querySelectorAll('button');
      controls.forEach(b=>b.disabled=true);
      error(review);
      try {await action();}
      catch(e){
        if(e.status===401){review.close();needLogin();}
        else error(review,e.message||'发布失败，请稍后重试。草稿已保留。');
      }finally {busy=false;controls.forEach(b=>b.disabled=false);}
    };
  }
  function detail(title,group) {
    return el('p','',title+'：'+(group?group.sites.map(s=>s.name).join('、')||'空分类':'无此分组'));
  }
  function compare(item,versions,showDetails=false) {
    const row=el('details');
    row.open=showDetails;
    row.append(el('summary','',item));
    for(const [name,group] of Object.entries(versions)){
      row.append(detail(name,group));
      if(group){
        const raw=el('details');
        raw.append(el('summary','',`${name}数据`),el('pre','',JSON.stringify(group,null,2)));
        row.append(raw);
      }
    }
    return row;
  }
  function reconcile(latest) {
    start('有更新需要核对','合并到草稿');
    summary.textContent='GitHub 已有新版本，未覆盖任何内容。独立修改会合并；同一分组两边都变了，请选要保留的版本。合并后仍需重新确认发布。';
    const merged=mergeDraft(state.base,state.records,latest.records);
    const order=el('input');order.type='checkbox';order.checked=merged.localOrder;
    const label=el('label');label.append(order,' 使用本机分组顺序（不勾选则采用 GitHub 顺序）');diff.append(label);
    const choices=[];
    for(const {id,before,local,latest:remote} of merged.conflicts) {
      const row=compare('同组冲突 · '+JSON.parse(id).join(' › '),{'原版':before,'本机':local,'GitHub':remote});
      const select=el('select');select.setAttribute('aria-label','保留版本');
      select.append(new Option('请选择要保留的整组内容',''),new Option('使用本机版本','mine'),new Option('使用 GitHub 版本','theirs'));
      choices.push({id,select});diff.append(row,select);
    }
    for(const [name,groups] of [['本机',state.records],['GitHub',latest.records]]) {
      for(const change of difference(state.base,groups))diff.append(compare(`${name} · ${change.action} · ${change.path.join(' › ')}`,{'原版':change.before,[name]:change.after}));
    }
    confirmAction(async()=>{
      if(choices.some(x=>!x.select.value))throw Error('请为每个冲突分组选择保留版本');
      const chosen=new Set(choices.filter(x=>x.select.value==='mine').map(x=>x.id));
      const result=mergeDraft(state.base,state.records,latest.records,chosen,order.checked);
      await applyBase(latest,result.records,'已按最新版本合并，请检查草稿再发布。');
      review.close();
    });
  }
  async function publish() {
    const images=pendingImages(state);
    if(images.reduce((sum,p)=>sum+p.size,0)>batchLimit) throw Error('本批新增图片超过 1 MiB，请先减少配图，分批发布。');
    let result;
    try {
      result=await request('/api/publish',state.csrf,{oid:state.oid,records:state.records,images:images.map(({kind,data})=>({kind,data}))});
      // 响应成功不等于提交成功；不明确的返回与断网一样，必须重新读仓库。
      if(result?.unchanged || !/^[a-f0-9]{40}$/.test(result?.oid) || result.oid===state.oid) throw Error('未收到新的提交版本');
    } catch(e){
      if(e.status && e.status!==409 && e.status<500) throw e;
      let latest;
      try {latest=await snapshot();}
      catch(err){if(err.status===401)throw err;throw Error('无法确认提交结果，草稿已保留。请联网后重新核对。');}
      if(latest.oid===state.oid) throw Error('GitHub 版本未变，未确认提交成功。请稍后重试。');
      if(key(latest.records)!==key(state.records) || !images.every(p=>latest.files[p.kind].includes(p.name))) return reconcile(latest);
      await applyBase(latest,latest.records,'已重新核对 GitHub，修改已提交。');
      review.close();return;
    }
    const files=structuredClone(state.files);
    for (const p of images) files[p.kind].push(p.name);
    const note=result.preview?'已模拟发布，仅本机体验，未更改 GitHub。':'已提交到 GitHub，等待导航更新。';
    await applyBase({oid:result.oid,records:state.records,files,csrf:state.csrf},state.records,note,result.url);
    review.close();
  }
  function reviewDraft(readOnly) {
    start(readOnly?'草稿变化':'发布前确认',readOnly?'':'确认发布');
    const images=pendingImages(state);
    summary.textContent=`本次新增 ${images.length} 张图片。发布后网址和图片将公开，并保留在 Git 历史中。`;
    const changes=difference(state.base,state.records);
    for (const change of changes) {
      const after=change.after?.sites??[],before=change.before?.sites??[];
      const {updates,removed}=siteChanges(before,after);
      const orderOnly=!updates.length && !removed.length && key(after)!==key(before);
      const title=`${orderOnly?'网址排序':change.action} · ${change.path.join(' › ')}`;
      const row=compare(title,{'原版':change.before,'本机':change.after},orderOnly||changes.length===1);
      diff.append(row);
      if(change.action==='排序') {
        const index=groups=>groups.findIndex(g=>key(g.path)===key(change.path))+1;
        row.querySelector('summary').append(` · ${index(state.base)} → ${index(state.records)}`);
        continue;
      }
      for(const {action,site} of updates) {
        const p=el('p','',`${action}：${site.name} · ${site.url}`);
        for(const kind of ['icon','cover']) if(site[kind]){
          const img=el('img');img.src=source(kind,site[kind],state.photos,state.oid);img.alt=kind==='cover'?'封面':'图标';p.append(img);
        }
        diff.append(p);
      }
      for(const site of removed)diff.append(el('p','danger',`移除：${site.name} · ${site.url}`));
    }
    if(readOnly)submit.onclick=null;else confirmAction(publish);
  }
  $('#publish').onclick=()=>reviewDraft(false);
  $('#changes').onclick=()=>reviewDraft(true);
  return reconcile;
}
