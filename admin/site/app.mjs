import {key,categories,normalize,difference} from '../../js/editor.mjs';
import {$,el,error,initDialogs} from './dom.mjs';
import {draftStore} from './drafts.mjs';
import {choices,initForms} from './forms.mjs';
import {initLibrary} from './library.mjs';
import {move,orderOf,relocate,setPinned,siteAt,sortAt} from './ordering.mjs';
import {initPublish,pendingImages,request} from './publish.mjs';
import {fillMissing} from './favicons.mjs';

const state={records:[],base:[],photos:[],busy:false};
const history=[],future=[],queue=[];
const mobile=matchMedia('(max-width:760px)');
let store,changes=[];
const forms=initForms(state,{run,commit,changed:panelChanged,shift,favorite,view:()=>library.view,
  showGroup:path=>library.showGroup(path)});
const library=initLibrary(state,forms,{drop,favorite,moveDialog});
const reconcile=initPublish(state,applyBase,()=>location.reload());

function note(text='',bad=false,href) {
  const node=$('#notice');node.hidden=!text;node.textContent=text;node.classList.toggle('error',bad);
  if(href) {
    const a=el('a','','查看提交');a.href=href;a.target='_blank';a.rel='noopener noreferrer';node.append(a);
  }
}
function panelChanged(reveal=false) {
  $('#workspace').inert=mobile.matches&&!!forms.focus;
  library.highlight(reveal);
  controls();
}
function controls() {
  const dirty=forms.dirty(),busy=state.busy;
  forms.showPaused();
  $('#pending').hidden=!changes.length&&!future.length&&!history.length;
  $('#undo').disabled=!history.length;$('#redo').disabled=!future.length;
  $('#discard').disabled=$('#changes').disabled=!changes.length||busy;
  $('#publish').disabled=!changes.length||busy||dirty;
  $('#fill-icons').disabled=busy||dirty;
  $('#fill-hint').textContent=dirty?'请先保存或取消编辑':'仅补当前列表，可整批撤销';
  $('#publish').title=dirty?'请先保存或取消编辑':changes.length?'核对并发布到 GitHub':'没有待发布的更改';
  $('#changes').textContent=changes.length?`${changes.length} 个分组有变化 · 查看变化`:'与线上一致';
  $('#pending strong').classList.toggle('empty-draft',!changes.length);
}
mobile.addEventListener('change',()=>{library.menu(false);panelChanged();});
function render() {
  changes=difference(state.base,state.records);library.render(false);controls();
  library.highlight();
}
async function persist(next) {
  next.photos=pendingImages(next);
  const {records,photos,base,oid}=next;
  try {await store.save(key(records)===key(base)?null:{oid,base,records,photos});}
  catch {throw Error('草稿未保存，请检查浏览器存储权限或可用空间。');}
}
// 每次操作在前一笔 IndexedDB 事务完成后读取最新坐标，快速连点不会覆盖上一次。
async function run(action,enqueue=false) {
  if(state.busy){if(enqueue)queue.push(action);return;}
  state.busy=true;controls();
  try {
    while(action) {await action();action=queue.shift();}
  } catch(e) {
    queue.length=0;
    if($('#move-dialog').open)error($('#move-dialog'),e.message);
    else if(forms.focus)forms.report(e.message);
    else note(e.message,true);
  } finally {state.busy=false;controls();}
}
async function commit({records,photos=state.photos,focus=forms.focus,reset=false,saved=false,rename,movement}) {
  const next={...state,records:normalize(records),photos};
  const old=forms.savedFocus;
  if(key(next.records)!==key(state.records)) {
    await persist(next);
    const before={records:state.records,photos:state.photos,focus:old};
    const after={records:next.records,photos:next.photos,focus};
    history.push({before,after,quick:!reset,rename,movement});
    if(history.length>12)history.shift();future.length=0;
    Object.assign(state,{records:next.records,photos:next.photos});
    forms.paused.rebase({rename,movement});
  }
  if(rename)library.rename(rename);
  library.follow(old,focus);
  note();render();forms.sync(focus,{reset,saved});
  if(key(old)!==key(focus)||focus?.type==='category'||library.view.mode==='pins')library.highlight(true);
}
function restore(undo) {
  run(async()=>{
    const [source,destination]=undo?[history,future]:[future,history];
    const step=source.at(-1);if(!step)return;
    const {before,after,quick,rename,movement}=step;
    const target=undo?before:after;
    // 快捷操作不提交表单。移动后才打开的条目也按相反的移位规则跟随。
    if(!quick && !forms.canLeave())return;
    let focus=forms.focus;
    if(quick && movement) {
      const {from,to}=movement;
      focus=undo?relocate(focus,to,from):relocate(focus,from,to);
    } else if(!quick && focus)focus=target.focus;
    const next={...state,records:target.records,photos:target.photos};
    await persist(next);
    destination.push(source.pop());
    if(rename?.from)library.rename(undo?{from:rename.to,to:rename.from}:rename);
    library.follow(forms.focus,focus);
    if(!quick)forms.close(true);
    Object.assign(state,{records:next.records,photos:next.photos});
    forms.paused.rebase(step,undo);
    note();render();forms.sync(focus,{reset:!quick,saved:true});library.highlight(true);
  },true);
}
async function applyBase(latest,records,text,href,discard=false) {
  const next={...latest,base:latest.records,records,photos:state.photos};
  await persist(next);
  forms.close(true);Object.assign(state,next);history.length=future.length=0;
  if(discard)forms.paused.clear();else forms.paused.rebase();
  render();note(text,false,href);$('.content').scrollTop=0;
}
function shift(id) {
  run(async()=>{
    const ref=forms.savedFocus;if(!ref)return;
    const {mode}=library.view,{index,length}=orderOf(state.records,ref,mode);
    const at={first:0,up:index-1,down:index+1,last:length-1}[id];
    if(at<0||at>=length||at===index)return;
    await commit(sortAt(state.records,ref,ref,at,mode));
  },true);
}
function favorite(ref) {
  if(state.busy){forms.report('请等待上一步保存完成');return;}
  run(async()=>{
    const records=normalize(state.records),site=siteAt(records,ref);
    setPinned(records,site,!site.pin);
    await commit({records});
  });
}
async function drop(from,{index,into}) {
  let placed;
  await run(async()=>{
    const next=into?move(state.records,forms.focus,from,into.path):sortAt(state.records,forms.focus,from,index,library.view.mode);
    await commit(next);
    placed=into??next.movement?.to??from;
  });
  return placed;
}
function moveDialog(ref) {
  if(state.busy)return;
  const modal=$('#move-dialog'),select=$('#destination');
  choices(select,categories(state.records).filter(p=>key(p)!==key(ref.path)));
  $('#move-title').textContent='移动「'+siteAt(state.records,ref).name+'」';
  $('#move-apply').disabled=!select.value;
  $('#move-apply').onclick=()=>run(async()=>{
    await commit(move(state.records,forms.focus,ref,JSON.parse(select.value)));modal.close();
  });
  error(modal,select.value?'':'请先创建其他分类');modal.showModal();
}
$('#undo').onclick=()=>restore(true);
$('#redo').onclick=()=>restore(false);
$('#fill-icons').onclick=()=>{
  const {missing,rows}=library.view;
  if(!missing||!rows.length||forms.dirty()||!forms.close())return;
  run(async()=>{
    note();
    const result=await fillMissing(state,rows);
    if(!result)return note('已取消，本次没有改动草稿。');
    const {filled,overLimit}=result,failed=rows.length-filled-overLimit;
    if(filled)await commit({...result,reset:true});
    note([filled?`已补齐 ${filled} 个图标，已存入本机草稿，可撤销。`:'本次没有补齐图标。',
      failed?`${failed} 个未获取，可重试或手动选图。`:'',overLimit?`${overLimit} 个超出 1 MiB 限制，请分批发布。`:''].join(''));
  });
};
$('#discard').onclick=()=>run(async()=>{
  if(!confirm('丢弃这台设备的未发布修改和表单输入，并载入 GitHub 最新版本？'))return;
  $('#workspace').inert=true;const panel=$('.panel[open]');if(panel)panel.inert=true;
  try {const snap=await request('/api/snapshot');await applyBase(snap,snap.records,'已载入最新版本。',null,true);}
  finally {if(panel)panel.inert=false;panelChanged();}
});
$('#retry').onclick=()=>location.reload();
$('#logout').onclick=async()=>{
  if(state.busy||!forms.canLeave())return;
  try {
    if(changes.length && confirm('退出时一并清除本机草稿？取消则保留草稿并退出。'))await store.save(null);
    await request('/auth/logout',state.csrf,{});forms.close(true);forms.paused.clear();location.replace('/');
  }catch(e){if(e.status===401)location.reload();else {library.menu(false);note(e.message,true);}}
};
async function start() {
  initDialogs();
  try {
    const latest=await request('/api/snapshot');
    store=await draftStore(latest.uid);
    const draft=await store.get();
    Object.assign(state,latest,{base:latest.records});
    if(draft){
      if(key(normalize(draft.records))===key(latest.records))await store.save(null);
      else {
        Object.assign(state,draft);
        state.photos=pendingImages(state);
      }
    }
    render();$('#gate').hidden=true;$('#workspace').hidden=false;
    if(latest.oid!==state.oid)reconcile(latest);
  }catch(e){
    const login=e.status===401;
    $('#intro').textContent=login?'仅站主可以管理网址。浏览导航无需登录。':e.message||'暂时无法打开管理页';
    $('#login').hidden=!login;$('#retry').hidden=login;
  }
}
start();
