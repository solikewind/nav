import {categories,inside,key} from '../../js/editor.mjs';
import {relocate,siteAt} from './ordering.mjs';

// 每个已有条目单独暂存。「添加网站」跨筛选共用一份，所属分类随表单一起恢复。
const id=ref=>ref.type==='site' && ref.index<0?'new-site':key(ref);

export function pausedForms(state,storage) {
  const name=`solikewind/nav:paused:${state.uid}`;
  let items=[],memoryOnly=false;
  function anchor(ref,records=state.records) {
    if(ref.type==='site' && ref.index>=0) {
      const site=siteAt(records,ref);
      return site && key([site.name,site.url]);
    }
    if(ref.type==='category' && ref.path && !categories(records).some(p=>key(p)===key(ref.path)))return;
    return id(ref);
  }
  function current(item) {
    return item.anchor!==undefined && item.anchor===anchor(item.ref);
  }
  try {
    storage??=sessionStorage;
    items=JSON.parse(storage.getItem(name)??'[]').filter(current);
  } catch { /* 浏览器禁止存储或旧数据不可用时仍可编辑，暂存失败由表单提示。 */ }

  function write(next) {
    if(next.length)storage.setItem(name,key(next));else storage.removeItem(name);
    items=next;memoryOnly=false;
  }
  // 移动、重命名等操作已写入草稿，不能因为暂存空间不足中断刷新，或沿用旧坐标。
  function update(next) {
    try {write(next);}
    catch {
      items=next;memoryOnly=!!next.length;
      try {storage.removeItem(name);}catch { /* 存储已被禁用 */ }
    }
  }
  function put(item) {
    write([...items.filter(other=>id(other.ref)!==id(item.ref)),{...item,anchor:anchor(item.ref)}]);
  }
  function take(ref) {
    const item=items.find(other=>id(other.ref)===id(ref));
    if(!item)return;
    update(items.filter(other=>other!==item));
    if(current(item))return item;
  }

  // 用与当前编辑器相同的位移规则处理重复网址；上级改名时同步改写未提交的目标分类。
  function rebase({rename,movement,before,after}={},undo=false) {
    if(!items.length)return;
    const previous=(undo?after:before)?.records;
    const direction=op=>undo?{from:op.to,to:op.from}:op;
    const change=rename?.from && direction(rename);
    const move=movement && direction(movement);
    if(!memoryOnly&&!change&&!move&&items.every(current))return;
    const remap=path=>path && inside(path,change.from)?[...change.to,...path.slice(change.from.length)]:path;
    const next=[];
    for(const item of items) {
      let {ref}=item;
      const patch={...item.patch};
      if(move)ref=relocate(ref,move.from,move.to);
      if(!ref)continue;
      if(change) {
        ref={...ref,path:remap(ref.path)};
        for(const field of ['path','parent'])if(patch[field])patch[field]=key(remap(JSON.parse(patch[field])));
      }
      const updated={...item,ref,patch};
      if(ref.type==='category')updated.anchor=id(ref);
      else if(previous && ref.index>=0 && item.anchor && item.anchor===anchor(item.ref,previous)) {
        // 仅本机撤销/重做有来源快照。核对原坐标后才能跟随改名或换址，远端更新仍严格匹配。
        updated.anchor=anchor(ref);
      }
      if(current(updated))next.push(updated);
    }
    update(next);
  }
  return {put,take,rebase,clear:()=>update([]),get memoryOnly(){return memoryOnly;},
    get count(){return items.length;},get latest(){return items.at(-1)?.ref;},get refs(){return items.map(i=>i.ref);}};
}
