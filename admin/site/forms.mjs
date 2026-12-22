import {categories,changeCategory,ensureGroup,groupAt,inside,key,moveSite,normalize,reorder} from '../../js/editor.mjs';
import {layoutResolver} from '../../js/catalog.mjs';
import {$,button,error} from './dom.mjs';
import {source,gallery,setupImages} from './images.mjs';

export function initForms(state,save) {
  const editor=$('#editor'), category=$('#category'), form=$('#site-form');
  const title=$('#site-name'), address=$('#url'), pathSelect=$('#site-path');
  let editing,kind,layout,pics,photos;
  function choices(node,paths,selected) {
    node.replaceChildren(...paths.map(p=>new Option(p.length?p.join(' › '):'无（一级分类）',key(p))));
    if (paths.some(p=>key(p)===key(selected))) node.value=key(selected);
  }
  function perform(dialog,action) {
    return async e=>{
      e.preventDefault();error(dialog);
      if(dialog.hasAttribute('aria-busy')) return;
      dialog.setAttribute('aria-busy','true');
      try {
        const result=action();
        if(!result) return;
        await save(result,dialog===editor?photos:state.photos);
        dialog.close();
      } catch(err) {error(dialog,err.message);}
      finally {dialog.removeAttribute('aria-busy');}
    };
  }
  function editCategory(path=null) {
    const parent=path?.slice(0,-1)??[], paths=categories(state.records);
    const group=path && groupAt(state.records,path);
    const siblings=paths.filter(p=>key(p.slice(0,-1))===key(parent));
    const i=siblings.findIndex(p=>key(p)===key(path));
    $('#category-title').textContent=path?'编辑分类':'添加分类';
    $('#category-name').value=path?.at(-1)??'';
    choices($('#parent'),[[],...paths.filter(p=>p.length<3 && (!path||!inside(p,path)))],parent);
    $('#default-layout').value=group?.layout??'';
    $('#category-actions').hidden=!path;
    for(const [id,delta] of [['#cat-up',-1],['#cat-down',1]]){
      $(id).disabled=!siblings[i+delta];
      $(id).onclick=perform(category,()=>reorder(state.records,path,siblings[i+delta]));
    }
    $('#cat-delete').onclick=perform(category,()=>{
      const next=changeCategory(state.records,path,null);
      if(confirm('从草稿中删除这个空分类？')) return next;
    });
    $('#category-form').onsubmit=perform(category,()=>changeCategory(state.records,path,
      [...JSON.parse($('#parent').value),$('#category-name').value],$('#default-layout').value));
    error(category);category.showModal();
  }
  function showPhoto() {
    const cover=kind==='cover', name=pics[kind];
    $('#image-title').textContent=cover?'封面图片':'网站图标';
    $('#ratio').textContent=cover?'16 : 9 · 960 × 540':'1 : 1 · 128 × 128';
    $('#photo').classList.toggle('wide',cover);
    $('#photo').hidden=$('#remove-pic').hidden=!name;
    $('#other-photo').textContent=cover?'编辑小图标':'编辑封面';
    if(name) $('#current').src=source(kind,name,photos,state.oid);
    else $('#current').removeAttribute('src');
    for(const btn of document.querySelectorAll('[data-layout]')) btn.setAttribute('aria-pressed',String(btn.dataset.layout===layout));
  }
  function setKind(){kind=layout||layoutResolver(state.records)(JSON.parse(pathSelect.value));showPhoto();}
  for(const btn of document.querySelectorAll('[data-layout]')) btn.onclick=()=>{layout=btn.dataset.layout;setKind();};
  pathSelect.onchange=setKind;
  $('#other-photo').onclick=()=>{kind=kind==='icon'?'cover':'icon';showPhoto();};
  $('#remove-pic').onclick=()=>{delete pics[kind];showPhoto();};
  function use(name) {
    if(kind==='cover' && !pics.cover) layout='cover';
    pics[kind]=name;showPhoto();
  }
  setupImages(()=>kind,photo=>{
    kind=photo.kind;
    if(!state.files[kind].includes(photo.name) && !photos.some(p=>p.name===photo.name && p.kind===kind)) photos.push(photo);
    use(photo.name);
  });
  $('#library').onclick=()=>{
    $('#gallery-items').replaceChildren(gallery(kind,state.files,photos,state.oid,name=>{use(name);$('#gallery').close();}));
    $('#gallery').showModal();
  };
  address.oninput=()=>{
    const hint=$('#duplicate');hint.hidden=true;
    title.placeholder='默认使用域名';
    let url;try {url=new URL(address.value);}catch{return;}
    title.placeholder=url.hostname;
    for(const g of state.records) {
      const i=g.sites.findIndex((s,n)=>new URL(s.url).href===url.href && !(n===editing.index && key(g.path)===key(editing.path)));
      if(i<0)continue;
      const jump=button('查看原条目','',()=>{editor.close();openSite(g.path,i);});
      jump.textContent='查看原条目';
      hint.hidden=false;hint.replaceChildren(`已在「${g.path.join(' › ')}」收藏。`,jump);return;
    }
  };
  editor.addEventListener('close',()=>document.querySelector('.site.active')?.classList.remove('active'));
  function openSite(path,index=-1,preselect=null) {
    const paths=categories(state.records);
    if(!paths.length) return editCategory();
    const sites=path?groupAt(state.records,path)?.sites:[];
    const site=sites?.[index]??{};
    editing={path,index};photos=state.photos.slice();
    pics={};for(const k of ['icon','cover']) if(site[k])pics[k]=site[k];
    if(preselect) pics[preselect.kind]=preselect.name;
    layout=preselect?.kind??site.layout??'';
    $('#edit-title').textContent=index<0?'添加网站':'编辑网站';
    choices(pathSelect,paths,path??state.records[0]?.path);
    title.placeholder='默认使用域名';
    title.value=site.name??'';address.value=site.url??'';$('#desc').value=site.desc??'';
    $('#pin').checked=!!site.pin;
    $('#duplicate').hidden=true;$('#site-actions').hidden=index<0;
    setKind();error(editor);
    for(const [id,delta] of [['#up',-1],['#down',1]]) {
      $(id).disabled=!sites?.[index+delta];
      $(id).onclick=perform(editor,()=>moveSite(state.records,path,index,path,index+delta));
    }
    $('#remove').onclick=perform(editor,()=>{
      if(!confirm(`从导航中移除「${site.name}」？发布前可以撤销。`))return;
      const list=normalize(state.records);
      groupAt(list,path).sites.splice(index,1);
      return list;
    });
    form.onsubmit=perform(editor,()=>{
      const groups=normalize(state.records), to=JSON.parse(pathSelect.value);
      const dest=ensureGroup(groups,to);
      const entry={name:title.value.trim()||new URL(address.value).hostname,url:address.value.trim()};
      if($('#desc').value.trim())entry.desc=$('#desc').value.trim();
      Object.assign(entry,pics);
      if(layout)entry.layout=layout;
      if($('#pin').checked)entry.pin=site.pin??Math.max(0,...groups.flatMap(g=>g.sites.map(s=>s.pin??0)))+1;
      if(index>=0 && key(path)===key(to)) dest.sites[index]=entry;
      else {
        if(index>=0)groupAt(groups,path).sites.splice(index,1);
        dest.sites.push(entry);
      }
      return groups;
    });
    editor.showModal();
    $('#editor .fields').scrollTop=0;
    if(index<0)address.focus();
  }
  return {openSite,editCategory};
}
