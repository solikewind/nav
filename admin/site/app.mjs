import {key,inside,categories,groupAt,normalize,difference,reorder,moveSite} from '../../js/editor.mjs';
import {layoutResolver} from '../../js/catalog.mjs';
import {$,button,el,icon,initDialogs} from './dom.mjs';
import {draftStore} from './drafts.mjs';
import {initForms} from './forms.mjs';
import {gallery,source} from './images.mjs';
import {initPublish,pendingImages,request} from './publish.mjs';

const state={records:[],base:[],photos:[]};
let store,filter='全部网址',selected=null,drag=null;
const history=[];
const sidebar=$('#sidebar'), search=$('#search');
const forms=initForms(state,save);
const reconcile=initPublish(state,applyBase,()=>location.reload());
const symbols=new Map([['编程开发','code'],['在线工具','tools'],['游戏娱乐','game'],['学习资源','book'],['镜像下载','cloud']]);
const symbol=path=>symbols.get(path[0])??'folder';
const changed=()=>key(state.base)!==key(state.records);

function note(text='',bad=false,href) {
  const node=$('#notice');node.hidden=!text;node.textContent=text;node.classList.toggle('error',bad);
  if(href) {
    const a=el('a','','查看提交');a.href=href;a.target='_blank';a.rel='noopener noreferrer';node.append(a);
  }
}
function menu(open) {
  document.body.classList.toggle('nav-open',open);
  $('#shade').hidden=!open;
  $('#menu').setAttribute('aria-expanded',String(open));
  $('main').inert=open;
  if(open)$('#hide-menu').focus();
}
function select(name,path=null) {
  filter=name;selected=path;search.value='';menu(false);render();window.scrollTo(0,0);
}
function dragTarget(node,item,drop) {
  node.draggable=true;
  node.ondragstart=e=>{drag=item;e.dataTransfer.setData('text/plain',item.kind);e.dataTransfer.effectAllowed='move';};
  node.ondragend=()=>{drag=null;};
  node.ondragover=e=>{if(drag){e.preventDefault();node.classList.add('over');}};
  node.ondragleave=()=>node.classList.remove('over');
  node.ondrop=async e=>{
    e.preventDefault();node.classList.remove('over');
    if(!drag || key(item)===key(drag))return;
    try {const result=drop(drag);if(result)await save(result);}
    catch(e){note(e.message,true);}
    finally {drag=null;}
  };
}
function navigation(paths,all) {
  const filters=$('#filters');filters.replaceChildren();
  function entry(name,svg,count,path=null) {
    const node=button(name,'nav-item',()=>select(name,path));
    node.classList.toggle('selected',path?key(selected)===key(path):!selected && name===filter);
    node.append(icon(svg),name);
    if(count!==null)node.append(el('span','',String(count)));
    return node;
  }
  filters.append(entry('全部网址','grid',all.length),entry('常用收藏','star',all.filter(s=>s.pin).length),
    entry('未配图','folder',all.filter(s=>!s.icon&&!s.cover).length),entry('图片库','book',null));
  const list=$('#categories');list.replaceChildren();
  for(const path of paths) {
    if(path.length>1 && (!selected||!inside(selected,path.slice(0,-1))))continue;
    const count=state.records.filter(g=>inside(g.path,path)).reduce((n,g)=>n+g.sites.length,0);
    const row=el('div',`tree-item level-${path.length}`);
    const edit=button('编辑分类 '+path.join(' › '),'more',()=>{menu(false);forms.editCategory(path);});
    edit.textContent='···';
    row.append(entry(path.at(-1),path.length===1?symbol(path):'chevron',count,path),edit);
    dragTarget(row,{kind:'group',path},from=>from.kind==='site'?moveSite(state.records,from.path,from.index,path):reorder(state.records,from.path,path));
    list.append(row);
  }
}
function card(site,path,index,layout) {
  const node=button('编辑 '+site.name,'site',()=>{node.classList.add('active');forms.openSite(path,index);});
  node.title=site.url;
  const name=el('span','copy');name.append(el('strong','',site.name));
  if(site.desc)name.append(el('small','',site.desc));
  const badge=el('span','badge');badge.append(site.pin?icon('star'):'···');
  node.append(name,badge);
  function picture(kind) {
    if(!site[kind])return;
    const img=el('img');img.alt='';img.loading='lazy';img.draggable=false;
    if(kind==='cover')node.classList.add('cover');
    img.onerror=()=>{img.remove();node.classList.remove('cover');if(kind==='cover')picture('icon');};
    img.src=source(kind,site[kind],state.photos,state.oid);node.prepend(img);
  }
  picture((site.layout||layout)==='cover' && site.cover?'cover':'icon');
  dragTarget(node,{kind:'site',path,index},from=>{
    if(from.kind==='site')return moveSite(state.records,from.path,from.index,path,index);
  });
  return node;
}
function render() {
  const paths=categories(state.records);
  if(selected && !paths.some(p=>key(p)===key(selected))){filter='全部网址';selected=null;}
  const all=state.records.flatMap(g=>g.sites);
  navigation(paths,all);
  $('#pending').hidden=!changed();$('#publish').disabled=!changed();$('#undo').disabled=!history.length;
  $('#changes').textContent=`${difference(state.base,state.records).length} 个分组有变化 · 仅存在此设备`;
  $('#title').textContent=selected?selected.at(-1):filter==='全部网址'?'网址管理':filter;
  const list=$('#cards');list.replaceChildren();
  const term=search.value.trim().toLowerCase();
  if (filter==='图片库'&&!selected) {
    $('#count').textContent='选择一张图添加网站';
    for(const [kind,title] of [['icon','小图标'],['cover','大图封面']]){
      const group=el('section','group');group.append(el('h2','',title),gallery(kind,state.files,state.photos,state.oid,name=>forms.openSite(null,-1,{kind,name})));list.append(group);
    }
    return;
  }
  let count=0,groups=0;
  const resolve=layoutResolver(state.records);
  for(const {path,sites} of state.records) {
    if(selected&&!inside(path,selected))continue;
    const layout=resolve(path),grid=el('div','grid');
    for(const [index,site] of sites.entries()){
      if(!selected && ((filter==='常用收藏'&&!site.pin)||(filter==='未配图'&&(site.icon||site.cover))))continue;
      if(term && ![...path,site.name,site.url,site.desc??''].some(s=>s.toLowerCase().includes(term)))continue;
      grid.append(card(site,path,index,layout));count++;
    }
    if(!grid.childElementCount)continue;
    groups++;
    const section=el('section','group'), head=el('div','group-title'), name=el('h2');
    name.append(icon(symbol(path)),path.join(' / '));
    const settings=button('设置 '+path.join(' › '),'',()=>forms.editCategory(path));
    settings.append(layout==='cover'?'大图封面':'小图标',icon('chevron'));
    head.append(name,settings);section.append(head,grid);list.append(section);
  }
  $('#count').textContent=`${count} 个网址 · ${groups} 个分组`;
  if(!count){
    const empty=el('div','empty',term?'没有匹配的网址':selected?'这个分类还没有网站':'暂无网址');
    if(!paths.length) {const add=button('创建第一个分类','',()=>forms.editCategory());add.textContent='创建第一个分类';empty.append(add);}
    list.append(empty);
  }
}

async function persist(next) {
  // 只保存仍被使用、尚未发布的图片。上一版本的引用由撤销栈保留。
  next.photos=pendingImages(next);
  const {records,photos,base,oid}=next;
  try {await store.save(key(records)===key(base)?null:{oid,base,records,photos});}
  catch {throw Error('草稿未保存，请检查浏览器存储权限或可用空间。');}
}
async function save(records,photos=state.photos,undo=false) {
  const next={...state,records:normalize(records),photos};
  await persist(next);
  if(!undo) {
    history.push({records:state.records,photos:state.photos});
    if(history.length>12)history.shift();
  } else history.pop();
  Object.assign(state,next);note();render();
}
async function applyBase(latest,records,text,href) {
  const next={...latest,base:latest.records,records,photos:state.photos};
  await persist(next);
  Object.assign(state,next);history.length=0;render();note(text,false,href);window.scrollTo(0,0);
}
$('#undo').onclick=async()=>{
  const previous=history.at(-1);if(!previous)return;
  try {await save(previous.records,previous.photos,true);} catch(e){note(e.message,true);}
};
$('#discard').onclick=async()=>{
  if(!confirm('丢弃这台设备的未发布修改，并载入 GitHub 最新版本？'))return;
  try {const snap=await request('/api/snapshot');await applyBase(snap,snap.records,'已载入最新版本。');}
  catch(e){note(e.message,true);}
};
$('#add').onclick=()=>forms.openSite(selected);
$('#new-category').onclick=()=>{menu(false);forms.editCategory();};
$('#menu').onclick=()=>menu(true);
$('#hide-menu').onclick=$('#shade').onclick=()=>menu(false);
matchMedia('(max-width:900px)').addEventListener('change',()=>menu(false));
search.oninput=()=>{if(filter==='图片库'){filter='全部网址';selected=null;}render();};
document.addEventListener('keydown',e=>{
  if($('dialog[open]')||e.isComposing||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='Escape')menu(false);
  if(e.key==='/' && e.target!==search && !$('#workspace').hidden){e.preventDefault();menu(false);search.focus();search.select();}
});
$('#retry').onclick=()=>location.reload();
$('#logout').onclick=async()=>{
  try {
    if(changed() && confirm('退出时一并清除本机草稿？取消则保留草稿并退出。'))await store.save(null);
    await request('/auth/logout',state.csrf,{});location.replace('/');
  }catch(e){if(e.status===401)location.reload();else {menu(false);note(e.message,true);}}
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
