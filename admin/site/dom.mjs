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
export function icon(id) {
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg');
  svg.setAttribute('aria-hidden','true');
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
