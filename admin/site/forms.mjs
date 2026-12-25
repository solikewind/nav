import {categories,changeCategory,ensureGroup,groupAt,inside,key,normalize} from '../../js/editor.mjs';
import {layoutResolver} from '../../js/catalog.mjs';
import {$,button,el,error,icon} from './dom.mjs';
import {source,gallery,sample,setupImages,rememberPhoto} from './images.mjs';
import {getIcon,iconHost} from './favicons.mjs';
import {categoryRef,orderOf,siteAt,siteRef,setPinned} from './ordering.mjs';
import {pausedForms} from './paused.mjs';
import {titleLookup} from './titles.mjs';
import {pathPicker} from './path-picker.mjs';

export function choices(node,paths,selected) {
  node.replaceChildren(...paths.map(p=>new Option(p.length?p.join(' › '):'无（一级分类）',key(p))));
  if(paths.some(p=>key(p)===key(selected)))node.value=key(selected);
}
function restoreChoice(node,value) {
  if(value===undefined)return;
  if(![...node.options].some(o=>o.value===value)) {
    const missing=new Option('原分类不可用，请重新选择','');missing.disabled=true;
    node.prepend(missing);value='';
  }
  node.value=value;
}
const existing=ref=>ref?.type==='site'?ref.index>=0:!!ref?.path;

export function initForms(state,actions) {
  const editor=$('#editor'),category=$('#category'),form=$('#site-form');
  const title=$('#site-name'),address=$('#url'),pathSelect=$('#site-path'),desc=$('#desc'),pin=$('#pin');
  const catName=$('#category-name'),parent=$('#parent'),defaultLayout=$('#default-layout');
  const resume=$('#resume');
  const titles=titleLookup(state,title,$('#title-status'),()=>{preview();status();});
  const picker=pathPicker(state,pathSelect),saveNext=$('#save-next');
  let paused;
  let focus=null,baseline,kind,layout,pics,photos,session=0;
  let lookup=null,autoHost='',addressHost='',iconMessage='';
  const panel=()=>focus?.type==='site'?editor:category;
  const fields=()=>focus.type==='site'?
    {title:title.value,url:address.value,desc:desc.value,path:pathSelect.value,layout,icon:pics.icon,cover:pics.cover,pin:focus.index<0 && pin.checked}:
    {name:catName.value,parent:parent.value,layout:defaultLayout.value};
  const dirty=()=>!!focus && key(fields())!==key(baseline);
  function status(saved=false,reveal=false,restored=false) {
    const label=panel().querySelector('.save-state');
    const pending=dirty();
    label.toggleAttribute('data-saved',saved&&!pending);
    label.classList.toggle('unsaved',pending);
    label.textContent=pending?(restored?'已恢复':'未保存'):saved?'已保存':'';
    label.title=pending?'收起会暂存输入，点保存才会进入本机草稿':'';
    actions.changed(reveal);
  }
  function canLeave() {
    return !dirty()||confirm('表单还有未保存的内容。放弃这些输入？已存入草稿的操作会保留。');
  }
  // 与可发布草稿隔离。只记录用户改过的字段，别让后来收藏、批量补图等操作被旧值覆盖。
  function pause() {
    if(!dirty())return true;
    const values=fields(),patch={};
    for(const [field,value] of Object.entries(values)) {
      if(value!==baseline[field])patch[field]=value??null;
    }
    if(!existing(focus)) {
      const target=focus.type==='site'?'path':'parent';
      patch[target]=values[target];
    }
    const item={ref:focus,patch};
    if(focus.type==='site') {
      item.photos=photos.filter(p=>patch[p.kind]===p.name);
      Object.assign(item,{kind,autoHost,retry:!!lookup},titles.snapshot());
    }
    try {paused.put(item);return true;}
    catch {error(panel(),'无法暂存，请检查浏览器存储空间，或先保存到草稿。');return false;}
  }
  function close(force=false) {
    if(!focus)return true;
    if(!force && (state.busy||!pause()))return false;
    stopLookup();titles.stop();panel().close();focus=null;session++;actions.changed();return true;
  }
  for(const b of document.querySelectorAll('[data-dismiss]'))b.onclick=()=>close();
  for(const b of document.querySelectorAll('[data-cancel]'))b.onclick=()=>{if(!state.busy)close(true);};
  window.addEventListener('beforeunload',e=>{
    if(state.busy || !pause() || paused?.memoryOnly){e.preventDefault();e.returnValue='';}
  });
  resume.onclick=()=>{
    const ref=paused.latest;
    if(ref?.type==='site')openSite(ref);
    else if(ref)editCategory(ref.path);
  };
  function showPaused() {
    if(state.uid==null)return;
    paused??=pausedForms(state);
    $('#pause-warning').hidden=!paused.memoryOnly;
    resume.hidden=!!focus||!paused.count;
    if(resume.hidden)return;
    const ref=paused.latest;
    const name=ref.type==='site'?(existing(ref)?siteAt(state.records,ref)?.name??'编辑网站':'添加网站'):(ref.path?.at(-1)??'添加分类');
    resume.title=`继续填写「${name}」 · 暂存未计入发布`;
    resume.querySelector('span').textContent=paused.count>1?`继续填写 · ${paused.count}`:'继续填写';
  }

  // 只在打开新条目、显式保存或恢复历史时重填表单。快速操作只更新位置和关联字段。
  function load(ref,{parentPath=[],preselect=null,saved=false}={}) {
    const previous=focus && panel();
    const held=paused.take(ref),patch=held?.patch;
    stopLookup();titles.stop();autoHost='';focus=ref;session++;
    const switching=previous && previous!==panel();
    if(switching)previous.close();
    const paths=categories(state.records),{path}=ref;
    if(ref.type==='category') {
      const group=path && groupAt(state.records,path);
      $('#category-title').textContent=path?'编辑分类':'添加分类';
      catName.value=path?.at(-1)??'';
      const depth=path?Math.max(...paths.filter(p=>inside(p,path)).map(p=>p.length-path.length)):0;
      choices(parent,[[],...paths.filter(p=>p.length+depth<3 && (!path||!inside(p,path)))],path?.slice(0,-1)??parentPath);
      defaultLayout.value=group?.layout??'';
      $('#category-actions').hidden=!path;$('#new-child').hidden=path?.length>=3;
      baseline=fields();
      if(patch) {
        catName.value=patch.name??catName.value;
        defaultLayout.value=patch.layout??defaultLayout.value;
        restoreChoice(parent,patch.parent);
      }
    } else {
      const site=existing(ref)?siteAt(state.records,ref):{};
      $('#edit-title').textContent=existing(ref)?'编辑网站':'添加网站';
      choices(pathSelect,paths,path??state.records[0]?.path);
      title.value=site.name??'';address.value=site.url??'';desc.value=site.desc??'';pin.checked=!!site.pin;
      photos=state.photos.slice();pics={icon:site.icon,cover:site.cover};layout=site.layout??'';
      $('#remove').hidden=!existing(ref);saveNext.hidden=existing(ref);
      $('#lookup-note').hidden=existing(ref);$('#paste-hint').hidden=true;
      baseline=fields();
      if(patch) {
        title.value=patch.title??title.value;address.value=patch.url??address.value;desc.value=patch.desc??desc.value;
        restoreChoice(pathSelect,patch.path);
        layout=patch.layout??layout;pin.checked=patch.pin??pin.checked;
        for(const type of ['icon','cover'])if(type in patch)pics[type]=patch[type]??undefined;
        for(const photo of held.photos)rememberPhoto(photo,state.files,photos);
        autoHost=held.autoHost;
      }
      if(preselect){pics[preselect.kind]=preselect.name;layout=preselect.kind;if(layout==='icon')autoHost='';}
      addressHost=iconHost(address.value);
      titles.restore(address.value,held);
      if(held?.retry && addressHost && !pics.icon && !preselect)queueLookup();
      if(held && !preselect){kind=held.kind;showPhoto();}else setKind();
      duplicate();
    }
    error(panel());
    if(!panel().open) {
      panel().show();
      if(switching)for(const animation of panel().getAnimations())animation.finish();
    }
    panel().querySelector('.fields').scrollTop=0;
    positions();status(saved,true,!!held);
    if(!saved && ref.type==='category'){catName.focus();catName.select();}
    else if(!saved && !existing(ref))address.focus();
  }
  function editCategory(path=null,parentPath=[]) {
    if(state.busy || !pause())return;
    load(categoryRef(path),{parentPath});
  }
  function openSite(ref,preselect=null) {
    if(state.busy)return false;
    if(!state.records.length){editCategory();return false;}
    if(existing(ref)&&key(ref)===key(focus))return true;
    if(!pause())return false;
    load(ref,{preselect});return true;
  }
  function pasteSite(ref,url) {
    if(!openSite(ref))return;
    if(dirty()) {$('#paste-hint').hidden=address.value===url;return;}
    address.value=url;address.dispatchEvent(new Event('input',{bubbles:true}));
  }
  function sync(next,{reset=false,saved=false}={}) {
    if(!next)return close(true);
    if(reset || !focus)return load(next,{saved});
    const old=focus;focus=next;
    if(focus.type==='site') {
      if(key(old.path)!==key(next.path)) {
        if(pathSelect.value===baseline.path)pathSelect.value=key(next.path);
        baseline.path=key(next.path);setKind();
      }
      if(existing(focus))pin.checked=!!siteAt(state.records,focus).pin;
      duplicate();
    }
    error(panel());positions();status(saved);
  }
  function navigate(step) {
    const {rows}=actions.view(),i=rows.findIndex(r=>key(r)===key(focus));
    if(i>=0 && rows[i+step])openSite(rows[i+step]);
  }
  $('#prev').onclick=()=>navigate(-1);$('#next').onclick=()=>navigate(1);
  $('#new-child').onclick=()=>editCategory(null,focus.path);
  for(const prefix of ['','cat-']) {
    const container=$(`#${prefix}position`);
    const top=el('div','between'),buttons=el('div','order-buttons');
    top.append(el('span'),el('small'));
    if(!prefix) {
      const reveal=button('查看完整分组','',()=>actions.showGroup(focus.path));
      reveal.textContent='查看完整分组';top.append(reveal);
    }
    for(const [id,label] of [['first','移到顶部'],['up','上移'],['down','下移'],['last','移到底部']]) {
      const b=button(label,'',()=>actions.shift(id));b.id=prefix+id;b.title=label;b.append(icon(id));
      if(id==='up'||id==='down')b.append(label);
      buttons.append(b);
    }
    container.append(top,buttons);
  }
  function positions() {
    if(!focus)return;
    const isSite=focus.type==='site',prefix=isSite?'':'cat-',box=$(`#${prefix}position`);
    const {mode,rows}=actions.view();
    const i=isSite?rows.findIndex(r=>key(r)===key(focus)):-1;
    if(isSite) {
      $('#prev').hidden=$('#next').hidden=!existing(focus);
      $('#prev').disabled=i<=0;$('#next').disabled=i<0||i>=rows.length-1;
    }
    box.hidden=!existing(focus);if(box.hidden)return;
    const {label,index,length,disabled}=orderOf(state.records,focus,mode);
    const unavailable=disabled || (isSite&&i<0);
    if(isSite)box.querySelector('.between button').hidden=!unavailable;
    box.querySelector('span').textContent=unavailable?(mode==='filtered'?'筛选中，排序已暂停':'不在当前列表'):`${label} · 自动存入草稿`;
    box.querySelector('small').textContent=unavailable?'':`${index+1} / ${length}`;
    $(`#${prefix}first`).disabled=$(`#${prefix}up`).disabled=unavailable||index<=0;
    $(`#${prefix}last`).disabled=$(`#${prefix}down`).disabled=unavailable||index>=length-1;
  }
  const currentLayout=()=>layout||layoutResolver(state.records)(JSON.parse(pathSelect.value||'[]'));
  function preview() {
    let hostname='';try {hostname=new URL(address.value).hostname;}catch{/* 地址尚未输完 */}
    title.placeholder=hostname||'默认使用域名';
    sample($('#live-card'),{...pics,name:title.value.trim()||hostname,hostname,desc:desc.value.trim()},
      currentLayout(),photos,state.oid);
  }
  function lookupStatus() {
    const button=$('#fetch-icon'),loading=!!lookup?.pending;
    button.hidden=!!pics.icon;button.disabled=!addressHost;
    button.classList.toggle('loading',loading);
    button.querySelector('span').textContent=loading?'跳过':'获取图标';
    $('#icon-status').textContent=loading?'正在获取…':autoHost?'已获取图标':iconMessage;
    $('#icon-status').classList.toggle('ready',!!autoHost);
  }
  function stopLookup() {
    clearTimeout(lookup?.timer);lookup?.controller.abort();lookup=null;iconMessage='';
  }
  function startLookup() {
    const job=lookup;
    if(job.pending)return job.pending;
    clearTimeout(job.timer);
    job.pending=getIcon(addressHost,state.csrf,job.controller.signal).then(photo=>{
      if(job!==lookup||pics.icon)return;
      rememberPhoto(photo,state.files,photos);
      autoHost=addressHost;pics.icon=photo.name;showPhoto();status();
    }).catch(e=>{
      if(job===lookup)iconMessage=e.status===401||e.status===403?'请刷新后重试':'未获取，可手动选图';
    }).finally(()=>{
      if(job===lookup){lookup=null;lookupStatus();}
    });
    lookupStatus();return job.pending;
  }
  function queueLookup() {
    lookup={controller:new AbortController(),timer:setTimeout(startLookup,450)};
  }
  function addressChanged() {
    $('#paste-hint').hidden=true;
    if(!existing(focus))titles.change(address.value);
    const host=iconHost(address.value);
    if(addressHost===host)return;
    stopLookup();addressHost=host;
    // 只有本次自动取回的图标才跟随域名；不修改已有、手选或从图片库复用的图。
    if(autoHost){delete pics.icon;autoHost='';showPhoto();}
    if(!existing(focus)&&host&&!pics.icon&&!pics.cover)queueLookup();
    lookupStatus();
  }
  $('#fetch-icon').onclick=()=>{
    if(lookup?.pending){stopLookup();lookupStatus();return;}
    lookup??={controller:new AbortController()};startLookup();
  };
  function showPhoto() {
    const cover=kind==='cover',name=pics[kind];
    $('#image-title').textContent=cover?'封面图片':'网站图标';
    $('#ratio').textContent=cover?'16 : 9 · 960 × 540':'1 : 1 · 128 × 128';
    $('#photo').classList.toggle('wide',cover);
    $('#photo').hidden=$('#remove-pic').hidden=!name;
    $('#other-photo').textContent=cover?'编辑小图标':'编辑封面';
    if(name)$('#current').src=source(kind,name,photos,state.oid);
    else $('#current').removeAttribute('src');
    for(const btn of document.querySelectorAll('[data-layout]'))btn.setAttribute('aria-pressed',String(btn.dataset.layout===layout));
    lookupStatus();preview();
  }
  function setKind(){kind=currentLayout();showPhoto();}
  for(const btn of document.querySelectorAll('[data-layout]'))btn.onclick=()=>{layout=btn.dataset.layout;setKind();status();};
  pathSelect.onchange=()=>{setKind();status();};
  $('#other-photo').onclick=()=>{kind=kind==='icon'?'cover':'icon';showPhoto();};
  $('#remove-pic').onclick=()=>{stopLookup();if(kind==='icon')autoHost='';delete pics[kind];showPhoto();status();};
  function use(name) {
    stopLookup();if(kind==='icon')autoHost='';
    if(kind==='cover'&&!pics.cover)layout='cover';
    pics[kind]=name;showPhoto();status();
  }
  const crop=setupImages(()=>kind,photo=>{
    kind=photo.kind;
    rememberPhoto(photo,state.files,photos);
    use(photo.name);
  },()=>session,()=>{stopLookup();lookupStatus();});
  function changePicture(ref,file) {
    if(!openSite(ref))return;
    setKind();$('#drop').scrollIntoView({block:'nearest'});$('#drop').focus({preventScroll:true});
    if(file)crop(file);else $('#pick').click();
  }
  $('#library').onclick=()=>{
    stopLookup();lookupStatus();
    $('#gallery-items').replaceChildren(gallery(kind,state.files,photos,state.oid,name=>{use(name);$('#gallery').close();}));
    $('#gallery').showModal();
  };
  function duplicate() {
    const hint=$('#duplicate');hint.hidden=true;
    let url;try {url=new URL(address.value);}catch{return;}
    for(const g of state.records) {
      const i=g.sites.findIndex((s,n)=>new URL(s.url).href===url.href && key(siteRef(g.path,n))!==key(focus));
      if(i<0)continue;
      const jump=button('查看原条目','',()=>openSite(siteRef(g.path,i)));jump.textContent='查看原条目';
      hint.hidden=false;hint.replaceChildren(`已在「${g.path.join(' › ')}」收藏。`,jump);return;
    }
  }
  form.oninput=e=>{
    if(e.target===address){duplicate();addressChanged();}
    if(e.target===title)titles.edit();
    preview();status();
  };
  $('#category-form').oninput=()=>status();
  pin.onchange=()=>{if(existing(focus))actions.favorite(focus);};
  async function finishLookup() {
    const fields=form.querySelector('.fields'),save=form.querySelector('footer .primary');
    fields.inert=true;saveNext.disabled=true;save.type='button';
    function waiting() {
      save.textContent=lookup && titles.pending?'跳过等待并保存':lookup?'跳过图标并保存':'跳过标题并保存';
    }
    waiting();save.onclick=()=>{stopLookup();titles.stop();lookupStatus();};
    try {await Promise.all([lookup && startLookup().finally(waiting),titles.start()?.finally(waiting)]);}
    finally {
      fields.inert=false;saveNext.disabled=false;save.textContent='保存到草稿';save.type='submit';save.onclick=null;
    }
  }
  function submit(fn,saveSite=false) {
    return e=>{
      e.preventDefault();if(state.busy)return;
      const again=saveSite && !existing(focus) && e.submitter===saveNext;
      error(panel());actions.run(async()=>{
        if(saveSite && (lookup || titles.pending))await finishLookup();
        const destination=saveSite && pathSelect.value;
        const form=panel().querySelector('form');form.inert=true;
        try {
          const change=fn();if(change)await actions.commit({...change,reset:true,saved:true});
        }
        finally {form.inert=false;}
        if(saveSite)picker.remember(destination);
        if(again) {
          load(siteRef(JSON.parse(destination),-1));
          editor.querySelector('.save-state').textContent='上一条已存';
        }
      });
    };
  }
  $('#cat-delete').onclick=submit(()=>{
    const records=changeCategory(state.records,focus.path,null);
    if(confirm('从草稿中删除这个空分类？'))return {records,focus:null};
  });
  $('#category-form').onsubmit=submit(()=>{
    if(existing(focus)&&!dirty())return {records:state.records};
    const path=[...JSON.parse(parent.value),catName.value.trim()];
    const records=changeCategory(state.records,focus.path,path,defaultLayout.value);
    return {records,focus:categoryRef(path),rename:{from:focus.path,to:path}};
  });
  $('#remove').onclick=submit(()=>{
    const records=normalize(state.records),{path,index}=focus;
    const [removed]=groupAt(records,path).sites.splice(index,1);
    if(!confirm(`从导航中移除「${removed.name}」？${dirty()?'未保存的输入将丢失。':''}发布前可以撤销。`))return;
    const {rows}=actions.view(),i=rows.findIndex(r=>key(r)===key(focus));
    let next=i<0?null:rows[i+1]??rows[i-1]??null;
    if(next && key(next.path)===key(path) && next.index>index)next=siteRef(path,next.index-1);
    return {records,focus:next,movement:{from:focus,to:null}};
  });
  form.onsubmit=submit(()=>{
    if(existing(focus)&&!dirty())return {records:state.records};
    const records=normalize(state.records),to=JSON.parse(pathSelect.value),dest=ensureGroup(records,to);
    const {path,index}=focus,entry={name:title.value.trim()||new URL(address.value).hostname,url:address.value.trim()};
    if(desc.value.trim())entry.desc=desc.value.trim();
    for(const type of ['icon','cover'])if(pics[type])entry[type]=pics[type];
    if(layout)entry.layout=layout;
    if(index>=0 && siteAt(records,focus).pin)entry.pin=siteAt(records,focus).pin;
    setPinned(records,entry,pin.checked);
    let at=index;
    if(index>=0 && key(path)===key(to))dest.sites[index]=entry;
    else {
      if(index>=0)groupAt(records,path).sites.splice(index,1);
      at=dest.sites.push(entry)-1;
    }
    const target=siteRef(to,at);
    let next=target;
    const {missing,rows}=actions.view();
    if(missing && index>=0 && (entry.icon||entry.cover)) {
      const i=rows.findIndex(r=>key(r)===key(focus));
      next=i<0?null:rows[i+1]??rows[0]??null;
      if(rows.length===1)next=null;
      if(next && key(next.path)===key(path) && next.index>index && key(path)!==key(to))next=siteRef(path,next.index-1);
    }
    const movement=index<0||key(path)!==key(to)?{from:index<0?null:focus,to:target}:null;
    return {records,photos,focus:next,movement};
  },true);
  return {get focus(){return focus;},get savedFocus(){return existing(focus)?focus:null;},
    openSite,pasteSite,editCategory,changePicture,close,dirty,canLeave,sync,positions,showPaused,
    get paused(){return paused;},
    report:message=>{if(focus){error(panel(),message);if(focus.type==='site'&&existing(focus))pin.checked=!!siteAt(state.records,focus).pin;}}};
}
