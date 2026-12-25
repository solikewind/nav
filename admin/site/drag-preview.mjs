import {inside,key} from '../../js/editor.mjs';
import {el,icon} from './dom.mjs';

const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const ease='cubic-bezier(.2,.8,.2,1)';
const clamp=(n,max)=>Math.max(10,Math.min(n,max-10));

// 只复制图标和文字，不复制按钮、事件或可聚焦节点。
function floatingLabel(node,touch) {
  const ghost=el('div','drag-preview'),copy=el('div'),hint=el('small');
  ghost.inert=true;ghost.setAttribute('aria-hidden','true');
  const picture=node.querySelector('.picture');
  const thumb=el('span','picture');
  if(picture)thumb.append(picture.firstChild.cloneNode(true));
  else thumb.append(node.querySelector('.nav-item svg')?.cloneNode(true)??icon('folder'));
  const name=node.querySelector('.copy strong,.nav-text').textContent;
  copy.append(el('strong','',name),hint);ghost.append(thumb,copy,icon('grip'));
  document.body.append(ghost);
  const w=ghost.offsetWidth,h=ghost.offsetHeight;
  if(!reduced.matches)ghost.animate([{transform:'scale(.94)',opacity:.65},{}],{duration:160,easing:ease});
  function follow(x,y,text,beside) {
    if(hint.textContent!==text)hint.textContent=text;
    // 不盖住侧栏的分类名。窄屏放在指尖上方，顶端空间不足时放下方。
    const right=beside?.getBoundingClientRect().right;
    const side=right && right+w+24<innerWidth;
    const left=clamp(side?right+14:touch?x-w/2:x+16,innerWidth-w);
    const top=clamp(touch&&!side?(y>h+36?y-h-24:y+24):y-h/2,innerHeight-h);
    ghost.style.translate=`${left}px ${top}px`;
  }
  function land(target,success) {
    if(reduced.matches || !target.isConnected)return ghost.remove();
    const r=target.getBoundingClientRect();
    const left=clamp(r.left+Math.max(0,Math.min(34,(r.width-w)/2)),innerWidth-w);
    const top=r.top+(r.height-h)/2;
    const animation=ghost.animate([
      {translate:ghost.style.translate,opacity:1},
      {translate:`${left}px ${top}px`,transform:'scale(.94)',opacity:0}
    ],{duration:success?260:200,easing:'cubic-bezier(.2,.86,.32,1.08)'});
    animation.onfinish=animation.oncancel=()=>ghost.remove();
    if(success)target.animate([
      {backgroundColor:'var(--wash)',boxShadow:'inset 0 0 0 2px var(--green)',transform:'scale(.985)'},
      {backgroundColor:'var(--wash)',transform:'scale(1.006)',offset:.28},
      {transform:'none',offset:.44},{}
    ],{id:'sort',duration:600});
  }
  return {follow,land};
}

// 原始槽位固定在容器内，不用动画中的元素做命中判断，避免让位后反复跳动。
// 网址仅能在所在 grid 排序（收藏单独一组）；分类只认同父级，移动时带上已展开的子树。
export function dragPreview(node,refs,touch) {
  const area=node.parentElement,rows=[...area.children],from=refs.get(node);
  const site=from.type==='site',parent=from.path.slice(0,-1);
  const ghost=floatingLabel(node,touch);
  const slots=[],travel=[];
  for(const animation of area.getAnimations({subtree:true}))if(animation.id==='sort')animation.cancel();
  const origin=area.getBoundingClientRect();
  for(const [i,row] of rows.entries()) {
    const {path}=refs.get(row);
    if(row===node || (!site && inside(path,from.path)))travel.push(row);
    if(!site && (path.length!==from.path.length || !inside(path,parent)))continue;
    const r=row.getBoundingClientRect();
    slots.push({row,i,left:r.left-origin.left,top:r.top-origin.top,width:r.width,height:r.height});
  }
  const start=slots.findIndex(s=>s.row===node);
  const columns=slots.length>1 && slots[0].top===slots[1].top;
  const gap=(parseFloat(getComputedStyle(area).rowGap)||0)/2;
  let at=start,into=null,slides=[];
  area.classList.add('sorting');node.classList.add('moving');
  for(const child of travel.slice(1))child.classList.add('moving-child');
  rows.forEach((row,i)=>row.style.order=2*i);

  function indexAt(x,y) {
    // 展开的分类可能跨越多行。虚线框已经移到原来子级的位置时，仍应能放下。
    if(at!==start) {
      const hole=node.getBoundingClientRect();
      if(x>=hole.left && x<=hole.right && y>=hole.top && y<=hole.bottom)return at;
    }
    const r=area.getBoundingClientRect();x-=r.left;y-=r.top;
    const index=slots.findIndex(s=>x>=s.left-gap && x<s.left+s.width+gap && y>=s.top-gap && y<s.top+s.height+gap);
    if(index<0)return null;
    if(index===start || columns)return index;
    // 越过目标行中线即让位，回拖时保留当前空位以免在中线附近抖动。
    const middle=slots[index].top+slots[index].height/2;
    return index>start ? (y>=middle?index:index-1) : (y<=middle?index:index+1);
  }
  function shift(next) {
    if(next===at)return;
    const animate=!reduced.matches;
    const before=animate && rows.map(row=>row.getBoundingClientRect());
    slides.forEach(a=>a.cancel());slides=[];
    slots[at].row.classList.remove('insert-before','insert-after');
    at=next;
    if(at!==start)slots[at].row.classList.add(at>start?'insert-after':'insert-before');
    // 前插放在目标之前；后插越过目标的所有子级，但不越过上级分类的边界。
    let edge=slots[at].i;
    if(at>start) {
      const {path}=refs.get(slots[at].row);
      edge++;
      if(!site)while(edge<rows.length && inside(refs.get(rows[edge]).path,path))edge++;
    }
    for(const row of travel)row.style.order=edge*2-1;
    if(!animate)return;
    const after=rows.map(row=>row.getBoundingClientRect());
    rows.forEach((row,i)=>{
      const dx=before[i].left-after[i].left,dy=before[i].top-after[i].top;
      if((dx||dy) && !travel.includes(row))slides.push(row.animate(
        [{transform:`translate(${dx}px,${dy}px)`},{transform:'none'}],{id:'sort',duration:200,easing:ease}));
    });
  }
  function point(x,y) {
    const hit=document.elementFromPoint(x,y);
    const group=hit?.closest('.grid,#categories');
    const next=group===area?indexAt(x,y):null;
    const folder=site && hit?.closest('.tree-item');
    const target=folder && key(refs.get(folder).path)!==key(from.path)?folder:null;
    if(into!==target){into?.classList.remove('into');into=target;into?.classList.add('into');}
    shift(next??start);
    const hint=into?`移入此分类 · ${refs.get(into).path.at(-1)}`:
      next!==null?`第 ${at+1} 位 / 共 ${slots.length} ${site?'个网址':'个同级分类'}`:
      site && group?.matches('.grid')?'仅限组内排序，松手取消':
      !site && group===area?'仅限同级排序，松手取消':'松手返回原位';
    ghost.follow(x,y,hint,hit?.closest('#categories'));
  }
  function destination() {
    if(into)return {into:refs.get(into)};
    if(at!==start)return {index:at};
  }
  function finish(placed) {
    if(!placed && node.isConnected)shift(start);
    // 写入草稿后列表会重建。把尚未结束的让位动画接到新行，快速松手也不中途跳帧。
    if(placed && !into && slides.length) {
      const ordered=[...rows].sort((a,b)=>a.style.order-b.style.order);
      const current=placed.parentElement.children;
      for(const slide of slides) {
        const row=current[ordered.indexOf(slide.effect.target)];
        if(row && slide.playState==='running')slide.effect.target=row;
      }
    }
    into?.classList.remove('into');slots[at].row.classList.remove('insert-before','insert-after');
    area.classList.remove('sorting');node.classList.remove('moving');
    for(const child of travel.slice(1))child.classList.remove('moving-child');
    for(const row of rows)row.style.removeProperty('order');
    ghost.land(placed??node,!!placed);
  }
  return {point,destination,finish};
}
