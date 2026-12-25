import {el,icon} from './dom.mjs';
import {dragPreview} from './drag-preview.mjs';

const holdMs=300;

export function initDrag(actions) {
  const refs=new WeakMap();
  let drag,blockClick=false;

  async function end(commit=false) {
    if(!drag)return;
    const {node,from,id,timer,frame,preview}=drag;
    drag=null;
    clearTimeout(timer);cancelAnimationFrame(frame);
    node.classList.remove('holding');node.style.removeProperty('--hold');
    if(!commit)blockClick=true;
    if(!preview)return;
    document.body.classList.remove('dragging');
    if(node.hasPointerCapture(id))node.releasePointerCapture(id);
    const where=commit && node.isConnected && !actions.busy() && preview.destination();
    let placed;
    try {if(where)placed=await actions.drop(from,where);}
    finally {preview.finish(placed);}
  }
  function frame() {
    if(!drag.node.isConnected || actions.busy())return end();
    const {x,y,preview}=drag;
    const area=document.elementFromPoint(x,y)?.closest('.content,nav');
    if(area && drag.moved) {
      const {top,bottom}=area.getBoundingClientRect();
      const edge=Math.min(0,y-top-48)+Math.max(0,y-bottom+48);
      if(edge)area.scrollTop+=Math.sign(edge)*Math.ceil(Math.abs(edge)/4);
    }
    preview.point(x,y);
    drag.frame=requestAnimationFrame(frame);
  }
  function begin() {
    const {node,id,touch}=drag;
    if(!node.isConnected || actions.busy())return end();
    actions.begin();blockClick=true;
    node.classList.remove('holding');node.setPointerCapture(id);
    document.body.classList.add('dragging');
    drag.preview=dragPreview(node,refs,touch);
    frame();
  }
  // 拿起前让浏览器处理轻触、滑动；拿起后才阻止原生滚动和松手产生的点击。
  document.addEventListener('pointerdown',e=>{
    if(!e.isPrimary)return end();
    blockClick=false;
  },true);
  document.addEventListener('click',e=>{
    if(blockClick && e.detail){e.preventDefault();e.stopImmediatePropagation();blockClick=false;}
  },true);
  document.addEventListener('pointermove',e=>{
    if(drag?.id!==e.pointerId)return;
    if(!drag.preview) {
      if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<(drag.touch?9:5))return;
      return end();
    }
    drag.x=e.clientX;drag.y=e.clientY;drag.moved=true;
  });
  document.addEventListener('pointerup',e=>{
    if(drag?.id!==e.pointerId)return;
    drag.preview?.point(e.clientX,e.clientY);
    end(true);
  });
  document.addEventListener('pointercancel',e=>{if(drag?.id===e.pointerId)end();});
  document.addEventListener('lostpointercapture',e=>{
    if(drag?.id===e.pointerId && e.target===drag.node)end();
  });
  document.addEventListener('keydown',e=>{
    if(drag && e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();end();}
  },true);
  window.addEventListener('blur',()=>end());
  window.addEventListener('resize',()=>end());

  return function handleFor(node,ref,disabled=false) {
    refs.set(node,ref);
    const handle=el('span','grip');handle.append(icon('grip'));
    handle.title=disabled?'筛选中不能排序':'拖动手柄或长按条目排序，Esc 取消';
    if(disabled){handle.classList.add('disabled');return handle;}
    node.addEventListener('touchmove',e=>{
      if(drag?.preview && e.cancelable)e.preventDefault();
    },{passive:false});
    node.oncontextmenu=e=>{if(drag?.node===node || e.target===handle)e.preventDefault();};
    node.onpointerdown=e=>{
      if(drag || e.button!==0 || !e.isPrimary || actions.busy())return;
      if(e.target.closest('a,.favorite,.more,.quick,.expand'))return;
      const touch=e.pointerType!=='mouse';
      drag={from:ref,node,id:e.pointerId,x:e.clientX,y:e.clientY,touch};
      if(!touch && e.target.closest('.grip')){e.preventDefault();begin();return;}
      node.style.setProperty('--hold',`${holdMs}ms`);node.classList.add('holding');
      drag.timer=setTimeout(begin,holdMs);
    };
    return handle;
  };
}
