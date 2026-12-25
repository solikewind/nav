import {readSite, imageFile} from './catalog.mjs';

export const key = path => JSON.stringify(path);
export const inside = (path, parent) => parent.every((part, i) => part === path[i]);
export const groupAt = (groups, path) => groups.find(g => key(g.path) === key(path));
const validText = s => typeof s === 'string' && s.trim().length > 0;
const siteFields = ['name','url','desc','icon','cover','layout','pin'];
function fields(obj, allowed, where) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw Error(`${where} 格式错误`);
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) throw Error(`${where} 含未识别字段：${k}`);
  if ('layout' in obj && !['icon','cover'].includes(obj.layout)) throw Error(`${where} 的卡片样式无效`);
}

// 展示时可以容错；写回必须从原始数据校验，不能丢弃读不懂的字段。
export function normalize(records) {
  if (!Array.isArray(records)) throw Error('清单应为数组');
  const groups = new Map();
  for (const [index, row] of records.entries()) {
    const where = `第 ${index+1} 组`;
    fields(row, ['path','sites','layout'], where);
    if (!Array.isArray(row.path) || row.path.length < 1 || row.path.length > 3 ||
        !row.path.every(validText) || !Array.isArray(row.sites)) throw Error(`${where} 的分类或网址列表无效`);
    const path = row.path.map(s => s.trim());
    const name = path.join(' › ');
    const group = groups.get(key(path)) ?? {path, sites: []};
    if (row.layout && group.layout && row.layout !== group.layout) throw Error(`${name} 的重复分组样式冲突`);
    if (row.layout) group.layout = row.layout;
    for (const [n, site] of row.sites.entries()) {
      const label = `${name} 第 ${n+1} 项`;
      fields(site, siteFields, label);
      if (!readSite(site)) throw Error(`${label} 需要名称和有效的 HTTP(S) 网址`);
      if ('desc' in site && typeof site.desc !== 'string') throw Error(`${label} 描述无效`);
      if ('pin' in site && (!Number.isSafeInteger(site.pin) || site.pin < 1)) throw Error(`${label} 置顶顺序无效`);
      for (const k of ['icon','cover']) {
        if (k in site && (typeof site[k] !== 'string' || !imageFile.test(site[k]))) throw Error(`${label} 图片名无效`);
      }
      // 固定对象字段顺序，避免只因编辑器重建对象就产生差异。数组顺序不变。
      const entry = {};
      for (const field of siteFields) if (Object.hasOwn(site,field)) entry[field]=site[field];
      group.sites.push(entry);
    }
    groups.set(key(path), group);
  }
  return [...groups.values()];
}

export function categories(groups) {
  const paths = new Map();
  for (const {path} of groups) {
    for (let i = 1; i <= path.length; i++) {
      const part = path.slice(0, i);
      paths.set(key(part),part);
    }
  }
  return [...paths.values()];
}

function appendChildren(groups,parent,children) {
  const last=groups.findLastIndex(g=>inside(g.path,parent));
  groups.splice(last<0 ? groups.length : last+1,0,...children);
}

export function ensureGroup(groups, path) {
  let group = groupAt(groups, path);
  if (!group) {
    group = {path, sites: []};
    const i = groups.findIndex(g => inside(g.path,path));
    if (i<0) appendChildren(groups,path.slice(0,-1),[group]);
    else groups.splice(i,0,group);
  }
  return group;
}

export function changeCategory(records, from, to, layout) {
  let groups = normalize(records);
  const paths = categories(groups).map(key);
  if (from && !paths.includes(key(from))) throw Error('找不到原分类');
  if (!to) {
    if (!from || groups.some(g => inside(g.path,from) && (g.path.length > from.length || g.sites.length))) {
      throw Error('请先移走网站及子分类');
    }
    if (from.length > 1) ensureGroup(groups,from.slice(0,-1));
    return groups.filter(g => key(g.path) !== key(from));
  }
  to = to.map(s => s.trim());
  if (key(from) !== key(to) && paths.includes(key(to))) throw Error('同级已有这个分类');
  const parent = to.slice(0,-1);
  if (from && inside(parent,from)) throw Error('不能移入自己或子分类');
  if (parent.length && !paths.includes(key(parent))) throw Error('上级分类不存在');
  if (from) {
    if (key(parent) !== key(from.slice(0,-1))) {
      if (from.length>1) ensureGroup(groups,from.slice(0,-1));
      const subtree=groups.filter(g=>inside(g.path,from));
      groups=groups.filter(g=>!inside(g.path,from));
      appendChildren(groups,parent,subtree);
    }
    for (const g of groups) if (inside(g.path,from)) g.path = [...to,...g.path.slice(from.length)];
  }
  if (groups.some(g => g.path.length > 3)) throw Error('移动后会超过三级分类');
  const group = ensureGroup(groups,to);
  if (layout) group.layout = layout;
  else delete group.layout;
  return normalize(groups);
}

export function reorder(records, from, to) {
  const parent = from.slice(0,-1);
  if (key(parent) !== key(to.slice(0,-1))) throw Error('只能在同级排序');
  const groups = normalize(records);
  // 新增子分类可能在清单末尾。先按首次出现的同级分类归拢子树，
  // 再只回填这些分类原有的位置，避免拖动时跨过其他同级或改动上级。
  const trees = new Map(), slots = [];
  for (const [i,group] of groups.entries()) {
    if (!inside(group.path,parent) || group.path.length<=parent.length) continue;
    const id = group.path[parent.length];
    if (!trees.has(id)) trees.set(id,[]);
    trees.get(id).push(group);
    slots.push(i);
  }
  const names = [...trees.keys()], a = names.indexOf(from.at(-1)), b = names.indexOf(to.at(-1));
  if (a<0 || b<0 || a===b) throw Error('请选择另一个分类');
  names.splice(b,0,...names.splice(a,1));
  names.flatMap(name=>trees.get(name)).forEach((group,i)=>groups[slots[i]]=group);
  return groups;
}

export function moveSite(records, from, at, to, position) {
  const groups = normalize(records);
  const [site] = groupAt(groups,from).sites.splice(at,1);
  const dest = ensureGroup(groups,to).sites;
  dest.splice(position ?? dest.length,0,site);
  return normalize(groups);
}

export function difference(before,after) {
  const map = groups => new Map(groups.map((g,i)=>[key(g.path),{g,i}]));
  const a = map(before), b = map(after);
  const changes = [];
  for (const id of new Set([...a.keys(),...b.keys()])) {
    const old = a.get(id), next = b.get(id);
    const action = !old ? '新增' : !next ? '删除' : key(old.g)!==key(next.g) ? '修改' : old.i!==next.i ? '排序' : '';
    if (action) changes.push({action,path:JSON.parse(id),before:old?.g,after:next?.g});
  }
  return changes;
}
