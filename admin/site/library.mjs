import {categories,inside,key} from '../../js/editor.mjs';
import {buildCatalog,layoutResolver,readSite} from '../../js/catalog.mjs';
import {$,button,el,icon} from './dom.mjs';
import {gallery,picture,sample} from './images.mjs';
import {categoryRef,pinned,siteAt,siteRef} from './ordering.mjs';
import {initDrag} from './drag.mjs';

const symbols=new Map([['编程开发','code'],['在线工具','tools'],['游戏娱乐','game'],['学习资源','book'],['镜像下载','cloud']]);
const symbol=path=>symbols.get(path[0])??'folder';
const viewKey='goxny-admin-view';
const search=$('#search'),list=$('#cards'),content=$('.content');
const expanded=new Set();
let cards=false;
try {cards=localStorage.getItem(viewKey)==='cards';}catch{/* 禁用偏好存储不影响编辑 */}

export function initLibrary(state,forms,actions) {
  let filter='全部网址',selected=null,view={rows:[]},popup,swipe;
  const nodes=new Map();
  const grip=initDrag({
    busy:()=>state.busy,
    begin(){swipe=null;closePopup();},
    async drop(from,where){return nodes.get(key(await actions.drop(from,where)));}
  });
  function menu(open) {
    document.body.classList.toggle('nav-open',open);
    $('#shade').hidden=!open;$('#menu').setAttribute('aria-expanded',String(open));
    $('main').inert=open;
    if(open)$('#hide-menu').focus();
  }
  function select(name,path=null) {
    filter=name;selected=path;search.value='';menu(false);render();content.scrollTop=0;
  }
  function revealParents(path) {
    for(let i=1;i<path.length;i++)expanded.add(key(path.slice(0,i)));
  }
  function showGroup(path) {
    revealParents(path);select(path.at(-1),path);highlight(true);
  }
  function follow(old,ref) {
    if(!selected || old?.type!=='site' || ref?.type!=='site' || !old.path || !ref.path)return;
    if(inside(old.path,selected) && !inside(ref.path,selected)) {
      selected=ref.path;
      revealParents(selected);
    }
  }
  function rename({from,to}) {
    revealParents(to);
    if(!from)return;
    const remap=p=>inside(p,from)?[...to,...p.slice(from.length)]:p;
    if(selected)selected=remap(selected);
    for(const k of [...expanded]) {
      expanded.delete(k);expanded.add(key(remap(JSON.parse(k))));
    }
  }
  function navigation(paths,all) {
    const filters=$('#filters');filters.replaceChildren();
    function entry(name,svg,count,path=null) {
      const node=button(name,'nav-item',()=>{if(forms.close())select(name,path);});node.title=name;
      const current=path?key(selected)===key(path):!selected && name===filter;
      if(current){node.classList.add('selected');node.setAttribute('aria-current','true');}
      if(svg)node.append(icon(svg));
      node.append(el('span','nav-text',name));
      if(count!==null)node.append(el('span','num',String(count)));
      return node;
    }
    filters.append(entry('全部网址','grid',all.length),entry('常用收藏','star',all.filter(s=>s.pin).length),
      entry('未配图','image',all.filter(s=>!s.icon&&!s.cover).length),entry('图片库','book',null));
    const tree=$('#categories');tree.replaceChildren();
    function children(parent) {
      for(const path of paths.filter(p=>key(p.slice(0,-1))===key(parent))) {
        const name=path.at(-1),ref=categoryRef(path),id=key(path),open=expanded.has(id);
        const count=state.records.filter(g=>inside(g.path,path)).reduce((n,g)=>n+g.sites.length,0);
        const row=el('div',`tree-item level-${path.length}`);nodes.set(key(ref),row);
        row.append(grip(row,ref));
        if(paths.some(p=>p.length>path.length && inside(p,path))) {
          const toggle=button(`${open?'折叠':'展开'} ${name}`,'expand',()=>{
            if(open)expanded.delete(id);else expanded.add(id);
            navigation(paths,all);highlight();nodes.get(key(ref)).querySelector('.expand').focus({preventScroll:true});
          });
          toggle.setAttribute('aria-expanded',String(open));toggle.append(icon('chevron'));row.append(toggle);
        }else row.append(el('span','expand'));
        const edit=button('编辑分类 '+path.join(' › '),'more',()=>{menu(false);forms.editCategory(path);});
        edit.title='编辑分类、排序或添加子分类';edit.append(icon('dots'));
        row.append(entry(name,path.length===1?symbol(path):null,count,path),edit);
        tree.append(row);
        if(open)children(path);
      }
    }
    children([]);
  }
  function closePopup() {
    if(!popup)return;
    const trigger=popup.previousElementSibling;
    trigger.setAttribute('aria-expanded','false');
    if(popup.contains(document.activeElement))trigger.focus({preventScroll:true});
    popup.remove();popup=null;
  }
  document.addEventListener('click',e=>{if(!e.target.closest('.site .more,.quick'))closePopup();});
  // 编辑器和模态框在工作区外。仅响应落在空白处的完整点击，拖放及快捷操作不收起。
  $('#workspace').addEventListener('click',e=>{
    if(!forms.focus || popup || e.defaultPrevented || e.target.closest('button,a,.grip,[role="button"]'))return;
    forms.close();
  });
  function moreActions(node,ref,trigger) {
    const reopen=popup?.parentNode!==node;closePopup();if(!reopen)return;
    popup=el('div','quick');trigger.setAttribute('aria-expanded','true');
    function option(name,action,cls='') {
      const btn=button(name,cls,()=>{closePopup();action();});btn.textContent=name;popup.append(btn);
    }
    option('编辑网站',()=>forms.openSite(ref));
    option('移动到…',()=>actions.moveDialog(ref));
    option('更换配图',()=>forms.changePicture(ref));
    option('删除网站',()=>{if(forms.openSite(ref))$('#remove').click();},'danger');
    node.append(popup);
    if(popup.getBoundingClientRect().bottom>content.getBoundingClientRect().bottom)popup.classList.add('above');
    popup.querySelector('button').focus({preventScroll:true});
  }
  function row(ref,layout) {
    const site=siteAt(state.records,ref),host=new URL(site.url).hostname;
    const node=el('article','site');nodes.set(key(ref),node);
    const img=button('更换配图 '+site.name,'picture',()=>forms.changePicture(ref));
    img.title='点击换图，或拖入图片';
    picture(img,site,site.layout||layout,state.photos,state.oid);
    img.ondragover=e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();img.classList.add('over');}};
    img.ondragleave=()=>img.classList.remove('over');
    img.ondrop=e=>{e.preventDefault();img.classList.remove('over');if(e.dataTransfer.files.length)forms.changePicture(ref,e.dataTransfer.files[0]);};
    const edit=button('编辑 '+site.name,'copy',()=>forms.openSite(ref));edit.title=site.url;
    edit.append(el('strong','',site.name),el('small','host',host));
    if(site.desc)edit.append(el('small','description',site.desc));
    const fav=button((site.pin?'取消收藏 ':'收藏 ')+site.name,'favorite',()=>actions.favorite(ref));
    fav.setAttribute('aria-pressed',String(!!site.pin));fav.title=site.pin?'取消收藏':'加入常用收藏';fav.append(icon('star'));
    const link=el('a','external');link.href=site.url;link.target='_blank';link.rel='noopener noreferrer';link.title='打开 '+site.name;
    link.setAttribute('aria-label',link.title);link.append(icon('arrow'));
    const more=button('更多操作 '+site.name,'more',()=>moreActions(node,ref,more));
    more.setAttribute('aria-expanded','false');more.append(icon('dots'));more.title='更多操作';
    node.append(grip(node,ref,view.mode==='filtered'),img,edit,fav,link,more);return node;
  }
  function render(refreshPanel=true) {
    closePopup();nodes.clear();
    const paths=categories(state.records);
    if(selected && !paths.some(p=>key(p)===key(selected))){filter='全部网址';selected=null;}
    navigation(paths,state.records.flatMap(g=>g.sites));
    const term=search.value.trim().toLowerCase(),pins=!selected&&filter==='常用收藏';
    const library=!selected&&filter==='图片库',missing=!selected&&filter==='未配图';
    view={mode:term||missing||library?'filtered':pins?'pins':'group',missing,rows:[]};
    $('#title').textContent=selected?selected.at(-1):filter;
    $('#view').hidden=library;
    $('#list-view').setAttribute('aria-pressed',String(!cards));$('#card-view').setAttribute('aria-pressed',String(cards));
    list.replaceChildren();list.classList.toggle('cards',cards);
    if(library) {
      $('#count').textContent='选择一张图添加网站';
      for(const [kind,title] of [['icon','小图标'],['cover','大图封面']]){
        const group=el('section','group');group.append(el('h2','',title),gallery(kind,state.files,state.photos,state.oid,
          name=>forms.openSite(siteRef(null,-1),{kind,name})));list.append(group);
      }
    } else {
      const resolve=layoutResolver(state.records);
      const groups=pins?[{refs:pinned(state.records)}]:state.records.filter(g=>!selected||inside(g.path,selected))
        .map(({path,sites})=>({path,refs:sites.map((s,i)=>siteRef(path,i))}));
      for(const {path,refs} of groups) {
        const grid=el('div','grid');
        for(const ref of refs) {
          const site=siteAt(state.records,ref);
          if(missing&&(site.icon||site.cover))continue;
          if(term && ![...ref.path,site.name,site.url,site.desc??''].some(s=>s.toLowerCase().includes(term)))continue;
          grid.append(row(ref,resolve(ref.path)));view.rows.push(ref);
        }
        if(!grid.childElementCount)continue;
        const section=el('section','group');
        if(path){
          const head=el('div','group-title'),name=el('h2');name.append(icon(symbol(path)));
          const breadcrumb=el('span');
          if(path.length>1)breadcrumb.append(el('span','ancestors',path.slice(0,-1).join('  /  ')+'  /  '));
          breadcrumb.append(path.at(-1));name.append(breadcrumb,el('small','',String(grid.childElementCount)));
          const settings=button('设置 '+path.join(' › '),'',()=>forms.editCategory(path));
          settings.append(resolve(path)==='cover'?'大图封面':'小图标',icon('chevron'));
          head.append(name,settings);section.append(head);
        }
        section.append(grid);list.append(section);
      }
      $('#count').textContent=`${view.rows.length} 个网址`+(pins?' · 独立排序':` · ${list.childElementCount} 个分组`);
      if(!view.rows.length) {
        const empty=el('div','empty',term?'没有匹配的网址':missing?'所有网址都已配图':selected?'这个分类还没有网站':'暂无网址');
        const add=button('创建第一个分类','',()=>forms.editCategory());add.textContent='创建第一个分类';
        if(!paths.length)empty.append(add);
        list.append(empty);
      }
    }
    $('#missing-tools').hidden=!missing||!view.rows.length;
    if(refreshPanel){highlight();forms.positions();}
  }
  function highlight(reveal=false) {
    for(const active of document.querySelectorAll('#workspace .active'))active.classList.remove('active');
    for(const node of document.querySelectorAll('#workspace .paused'))node.classList.remove('paused');
    for(const ref of forms.paused?.refs??[])nodes.get(key(ref))?.classList.add('paused');
    const node=nodes.get(key(forms.focus));if(!node)return;
    node.classList.add('active');
    if(reveal)node.scrollIntoView({block:'nearest'});
  }
  function preview() {
    const box=$('#preview-content'),{groups,pins}=buildCatalog(state.records);box.replaceChildren();
    for(const {path,sites} of [{path:['常用收藏'],sites:pins},...groups]) {
      if(!sites.length)continue;
      const section=el('section','group'),grid=el('div','samples');
      for(const site of sites) {
        const link=el('a','sample');link.href=site.url;link.target='_blank';link.rel='noopener noreferrer';
        const compact=sites===pins;
        sample(link,site,compact?'icon':site.layout,state.photos,state.oid);
        if(compact)link.querySelector('small').remove();
        grid.append(link);
      }
      section.append(el('h3','',path.join(' / ')),grid);box.append(section);
    }
    if(!box.childElementCount)box.textContent='暂无网址';
    $('#preview-dialog').showModal();box.scrollTop=0;
  }
  $('#preview').onclick=preview;
  $('#add').onclick=()=>forms.openSite(siteRef(selected,-1));
  // 只响应用户主动粘贴的一条网址，不读取系统剪贴板，也不抢搜索框、图片或弹层的粘贴。
  document.addEventListener('paste',e=>{
    if(state.busy || $('#workspace').hidden || forms.focus || $('dialog[open],.nav-open,.dragging') ||
      e.defaultPrevented || e.target.closest?.('input,textarea,select,[contenteditable]') || e.clipboardData?.files.length)return;
    const url=e.clipboardData?.getData('text/plain').trim();
    if(!url || !readSite({url,name:'新网站'}))return;
    e.preventDefault();closePopup();forms.pasteSite(siteRef(selected,-1),url);
  });
  $('#new-category').onclick=()=>{menu(false);forms.editCategory();};
  $('#menu').onclick=()=>menu(true);
  $('#hide-menu').onclick=$('#shade').onclick=()=>menu(false);
  const rail=$('#sidebar');
  rail.addEventListener('touchstart',e=>{
    swipe=e.touches.length===1 && !e.target.closest('.grip')?e.touches[0]:null;
  },{passive:true});
  rail.addEventListener('touchend',e=>{
    if(!swipe||!document.body.classList.contains('nav-open'))return;
    const end=e.changedTouches[0],dx=swipe.clientX-end.clientX;
    if(dx>60 && dx>2*Math.abs(swipe.clientY-end.clientY))menu(false);
    swipe=null;
  },{passive:true});
  matchMedia('(max-width:1030px)').addEventListener('change',()=>menu(false));
  for(const id of ['list','card'])$(`#${id}-view`).onclick=()=>{
    cards=id==='card';try{localStorage.setItem(viewKey,cards?'cards':'list');}catch{/* 仅当前页 */}
    render();highlight(true);
  };
  search.oninput=()=>{if(!selected&&filter==='图片库')filter='全部网址';render();};
  document.addEventListener('keydown',e=>{
    if($('dialog:not(.panel)[open]')||e.isComposing||e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.key==='Escape') {
      if(popup)closePopup();
      else if(document.body.classList.contains('nav-open'))menu(false);
      else if(e.target===search&&search.value)return;
      else if(forms.focus){e.preventDefault();forms.close();}
    }
    if(e.key==='/' && !e.target.matches('input,select,textarea') && !$('#workspace').inert && !$('#workspace').hidden){e.preventDefault();menu(false);search.focus();search.select();}
  });
  return {get view(){return view;},render,highlight,rename,follow,showGroup,menu};
}
