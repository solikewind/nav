import {categories,groupAt,key,moveSite,normalize,reorder} from '../../js/editor.mjs';

export const siteRef=(path,index)=>({type:'site',path,index});
export const categoryRef=path=>({type:'category',path});
export const siteAt=(records,ref)=>groupAt(records,ref.path)?.sites[ref.index];
export const siteRefs=records=>records.flatMap(({path,sites})=>sites.map((_,i)=>siteRef(path,i)));
export function pinned(records) {
  return siteRefs(records).filter(ref=>siteAt(records,ref).pin)
    .sort((a,b)=>siteAt(records,a).pin-siteAt(records,b).pin);
}
export function orderOf(records,ref,mode) {
  const {path}=ref;
  if(ref.type==='category') {
    const siblings=categories(records).filter(p=>key(p.slice(0,-1))===key(path.slice(0,-1)));
    return {label:'同级顺序',siblings,index:siblings.findIndex(p=>key(p)===key(path)),length:siblings.length};
  }
  if(mode==='pins') {
    const pins=pinned(records),index=pins.findIndex(p=>key(p)===key(ref));
    return {label:'收藏顺序',pins,index,length:pins.length,disabled:index<0};
  }
  return {label:'组内顺序',index:ref.index,length:groupAt(records,path).sites.length,disabled:mode==='filtered'};
}

// 网址可重复，不能用 URL/名称重新查找。按删除、插入两步同步修正编辑器的坐标。
export function relocate(focus,from,to) {
  if(from && key(focus)===key(from))return to;
  if(focus?.type==='site' && focus.index>=0) {
    let at=focus.index;
    if(from && key(focus.path)===key(from.path) && at>from.index) at--;
    if(to && key(focus.path)===key(to.path) && at>=to.index) at++;
    return siteRef(focus.path,at);
  }
  return focus;
}
export function move(records,focus,from,path,index) {
  const next=moveSite(records,from.path,from.index,path,index);
  const to=siteRef(path,index??groupAt(next,path).sites.length-1);
  return {records:next,focus:relocate(focus,from,to),movement:{from,to}};
}
export function sortAt(records,focus,from,index,mode) {
  const order=orderOf(records,from,mode);
  if(order.disabled || order.index<0 || !Number.isInteger(index) || index<0 || index>=order.length) throw Error('当前位置不能排序');
  if(order.index===index)return {records,focus};
  if(order.siblings)return {records:reorder(records,from.path,order.siblings[index]),focus};
  if(!order.pins)return move(records,focus,from,from.path,index);
  const next=normalize(records),pins=order.pins;
  pins.splice(index,0,...pins.splice(order.index,1));
  pins.forEach((ref,i)=>siteAt(next,ref).pin=i+1);
  return {records:next,focus};
}
export function setPinned(records,entry,enabled) {
  if(enabled)entry.pin??=Math.max(0,...records.flatMap(g=>g.sites.map(s=>s.pin??0)))+1;
  else delete entry.pin;
}
