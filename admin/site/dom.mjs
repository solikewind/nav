export const $ = selector => document.querySelector(selector);
export function el(tag,cls='',text='') {
  const node = document.createElement(tag);
  if (cls) node.className=cls;
  if (text) node.textContent=text;
  return node;
}
export function button(name,cls,click) {
  const node=el('button',cls);
  node.type='button';
  node.setAttribute('aria-label',name);
  node.onclick=click;
  return node;
}
const strokes={
  sparkles:'M10 3C11 10 12 11 19 12C12 13 11 14 10 21C9 14 8 13 1 12C8 11 9 10 10 3Z M19 2v6m-3-3h6m-3 11v5m-2.5-2.5h5',
  eye:'M2 12Q12 -4 22 12Q12 28 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  plus:'M5 12h14M12 5v14',list:'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
  undo:'M9 5 4 10l5 5M5 10h10q6 0 6 6v3',redo:'M15 5l5 5-5 5m4-5H9q-6 0-6 6v3',
  trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',check:'M4 12l5 5L20 6',
  edit:'M4 16 16 4q2-2 4 0t0 4L8 20l-5 1zM14 6l4 4',
  image:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2M3 17l5-5 4 4 4-5 5 6M9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  grip:'M9 5v.5m0 6v.5m0 6v.5M15 5v.5m0 6v.5m0 6v.5',dots:'M5 12h.2m6.8 0h.2m6.8 0h.2',
  first:'M5 4h14m-13 9 6-6 6 6m-6-6v14',last:'M5 20h14m-13-9 6 6 6-6m-6 6V3',down:'M5 13l7 7 7-7m-7 7V4',
};
export function icon(id) {
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg');
  svg.setAttribute('aria-hidden','true');
  if(strokes[id]) {
    svg.setAttribute('viewBox','0 0 24 24');
    const path=document.createElementNS(ns,'path');path.setAttribute('d',strokes[id]);
    if(id==='grip'||id==='dots')path.setAttribute('stroke-width','3');
    svg.append(path);return svg;
  }
  const use=document.createElementNS(ns,'use');
  use.setAttribute('href','/assets/ui.svg#'+id);
  svg.append(use);
  return svg;
}
export function error(dialog,message='') {
  const box=dialog.querySelector('.error');
  box.textContent=message;
  if(message) box.scrollIntoView({block:'nearest'});
}
export function initDialogs() {
  for (const node of document.querySelectorAll('[data-icon]')) node.prepend(icon(node.dataset.icon));
  for (const node of document.querySelectorAll('[data-close]')) node.onclick=()=>node.closest('dialog').close();
}
