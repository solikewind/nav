import {batchLimit,isIconHost} from '../../js/photos.mjs';
import {normalize} from '../../js/editor.mjs';
import {$} from './dom.mjs';
import {siteAt} from './ordering.mjs';
import {iconPhoto,rememberPhoto} from './images.mjs';
import {request} from './publish.mjs';

export function iconHost(value) {
  try {
    const url=new URL(value);
    if(/^https?:\/\//i.test(value) && !url.username && !url.password && !url.port && isIconHost(url.hostname))return url.hostname;
  } catch { /* 正在输入网址 */ }
  return '';
}

export async function getIcon(hostname,csrf,signal) {
  const timeout=AbortSignal.any([signal,AbortSignal.timeout(9000)]);
  const image=await request('/api/favicon',csrf,{hostname},timeout);
  return iconPhoto(image);
}

// 整批只操作副本；成功结束后交给应用做一次草稿保存和历史记录。
export async function fillMissing(state,rows) {
  const records=normalize(state.records),photos=state.photos.slice(),groups=new Map();
  for(const ref of rows) {
    const site=siteAt(records,ref);
    if(!site||site.icon||site.cover)continue;
    const host=iconHost(site.url);
    if(!host)continue;
    if(!groups.has(host))groups.set(host,[]);
    groups.get(host).push(site);
  }
  const dialog=$('#icon-progress'),bar=$('#icon-bar'),controller=new AbortController();
  const {signal}=controller,jobs=groups.entries();
  let totalBytes=photos.reduce((n,p)=>n+p.size,0),filled=0,overLimit=0;
  let completed=rows.length-[...groups.values()].reduce((n,sites)=>n+sites.length,0);
  function progress() {
    bar.value=completed;
    $('#icon-count').textContent=`${completed} / ${rows.length} · 已获取 ${filled} 个`;
  }
  async function processGroup() {
    for(const [host,sites] of jobs) {
      if(signal.aborted)return;
      let photo;
      try {photo=await getIcon(host,state.csrf,signal);}
      catch(e) {
        if(e.status===401||e.status===403)throw Error('请刷新管理页，重新登录后再获取图标。');
      }
      if(signal.aborted)return;
      completed+=sites.length;
      if(photo) {
        const added=rememberPhoto(photo,state.files,photos);
        if(added && totalBytes+photo.size>batchLimit) {
          photos.pop();overLimit+=sites.length;
        } else {
          if(added)totalBytes+=photo.size;
          for(const site of sites)site.icon=photo.name;
          filled+=sites.length;
        }
      }
      progress();
    }
  }
  $('#cancel-icons').onclick=()=>controller.abort();
  dialog.oncancel=e=>{e.preventDefault();controller.abort();};
  bar.max=rows.length;progress();dialog.showModal();
  try {
    await Promise.all(Array.from({length:Math.min(groups.size,3)},processGroup));
    if(signal.aborted)return null;
    return {records,photos,filled,overLimit};
  } finally {controller.abort();dialog.close();}
}
