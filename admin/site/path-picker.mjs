import {key} from '../../js/editor.mjs';
import {$,button,el,icon} from './dom.mjs';

// 与原生选择框共用选项和 change 处理，不另存一份表单值。
export function pathPicker(state,select) {
  const dialog=$('#path-dialog'),search=$('#path-search'),tree=$('#path-tree'),recent=$('#path-recent');
  const expanded=new Set(),children=new Map(),name=()=>`solikewind/nav:recent-paths:${state.uid}`;
  let paths=[],last;
  function history() {
    if(!last) {
      try {last=JSON.parse(localStorage.getItem(name()));}catch { /* 本页仍可使用 */ }
      if(!Array.isArray(last))last=[];
    }
    return last;
  }
  function remember(value) {
    last=[value,...history().filter(item=>item!==value)].slice(0,3);
    try {localStorage.setItem(name(),key(last));}catch { /* 不阻塞保存 */ }
  }
  function choose(path) {
    select.value=key(path);select.dispatchEvent(new Event('change',{bubbles:true}));dialog.close();
  }
  const label=path=>path.join(' › ');
  function render(focusId) {
    const term=search.value.trim().toLowerCase(),words=term.split(/\s+/);
    recent.hidden=!!term || !recent.querySelector('button');
    tree.replaceChildren();
    function row(path,branch) {
      const id=key(path),full=label(path),open=expanded.has(id);
      const node=el('div',term?'path-match':`path-row level-${path.length}`);
      if(branch) {
        const toggle=button(`${open?'折叠':'展开'} ${full}`,'expand',()=>{
          if(open)expanded.delete(id);else expanded.add(id);
          render(id);
        });
        toggle.setAttribute('aria-expanded',String(open));toggle.append(icon('chevron'));node.append(toggle);
      } else if(!term)node.append(el('span','branch'));
      const entry=button('选择 '+full,'path-entry',()=>choose(path));entry.title=full;
      entry.append(el('span','',term?full:path.at(-1)));
      if(id===select.value){entry.setAttribute('aria-current','true');entry.append(icon('check'));}
      node.append(entry);tree.append(node);
      if(focusId===id)node.querySelector('.expand')?.focus({preventScroll:true});
    }
    function visit(parent) {
      for(const path of children.get(key(parent))??[]) {
        const branch=children.has(key(path));
        row(path,branch);
        if(branch && expanded.has(key(path)))visit(path);
      }
    }
    if(!term)visit([]);
    else for(const path of paths)if(words.every(word=>label(path).toLowerCase().includes(word)))row(path,false);
    $('#path-heading').textContent=term?`搜索结果 · ${tree.childElementCount}`:'全部分类';
    if(!tree.childElementCount)tree.append(el('p','empty','没有匹配的分类'));
  }
  $('#find-path').onclick=()=>{
    paths=[...select.options].filter(o=>o.value && !o.disabled).map(o=>JSON.parse(o.value));
    children.clear();
    for(const path of paths) {
      const parent=key(path.slice(0,-1));
      if(!children.has(parent))children.set(parent,[]);
      children.get(parent).push(path);
    }
    const current=JSON.parse(select.value||'[]');expanded.clear();
    for(let i=1;i<current.length;i++)expanded.add(key(current.slice(0,i)));
    const chips=recent.querySelector('div');chips.replaceChildren();
    for(const item of history()) {
      const path=paths.find(p=>key(p)===item);if(!path)continue;
      const chip=button(`最近使用 ${label(path)}`,'',()=>choose(path));
      const ambiguous=paths.some(p=>p!==path && p.at(-1)===path.at(-1));
      chip.title=label(path);chip.textContent=ambiguous?label(path):path.at(-1);chips.append(chip);
    }
    search.value='';render();dialog.showModal();dialog.querySelector('.fields').scrollTop=0;
  };
  search.oninput=()=>{render();dialog.querySelector('.fields').scrollTop=0;};
  dialog.onkeydown=e=>{
    if(e.isComposing)return;
    const entries=[...tree.querySelectorAll('.path-entry')],i=entries.indexOf(e.target);
    if(e.target===search && e.key==='Enter' && search.value.trim()) {
      e.preventDefault();entries[0]?.click();return;
    }
    if(e.target!==search && i<0)return;
    if(e.key==='ArrowDown'||e.key==='ArrowUp') {
      e.preventDefault();const next=i+(e.key==='ArrowDown'?1:-1);
      (next<0?search:entries[next])?.focus();
    }
  };
  dialog.onclick=e=>{
    if(e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
  };
  return {remember};
}
