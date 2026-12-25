import {$,el,button,error,icon} from './dom.mjs';
import {sizes,imageName} from '../../js/photos.mjs';

export function source(kind,name,photos,oid) {
  const item=photos.find(p=>p.kind===kind && p.name===name);
  if(item) return `data:${item.type};base64,${item.data}`;
  return `https://raw.githubusercontent.com/solikewind/nav/${oid}/${sizes[kind].folder}/${encodeURIComponent(name)}`;
}

export function gallery(kind,files,photos,oid,choose) {
  const grid=el('div','gallery'+(kind==='cover'?' wide':''));
  const names=new Set([...photos.filter(p=>p.kind===kind).map(p=>p.name),...files[kind]]);
  if(!names.size) return el('p','empty',kind==='icon'?'暂无图标':'暂无封面，编辑网站时可添加');
  for (const name of names) {
    const tile=button(name,'',()=>choose(name));
    tile.title=name;
    const img=el('img');img.alt=name;img.src=source(kind,name,photos,oid);img.loading='lazy';
    tile.append(img);grid.append(tile);
  }
  return grid;
}

async function encode(canvas,kind) {
  const rule=sizes[kind];
  const blobFor=(type,q)=>new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('无法生成图片')),type,q));
  let blob;
  for(const quality of [.88,.76,.62,.48]) {
    blob=await blobFor('image/webp',quality);
    if(blob.type!=='image/webp' && kind==='cover') blob=await blobFor('image/jpeg',quality);
    if(blob.size<=rule.max) break;
  }
  if(blob.size>rule.max) throw Error('压缩后图片仍然过大，请调整裁剪范围或换图');
  const bytes=new Uint8Array(await blob.arrayBuffer());
  const ext={'image/webp':'webp','image/png':'png','image/jpeg':'jpg'}[blob.type];
  const name=await imageName(bytes,ext);
  let raw='';
  for (let i=0;i<bytes.length;i+=8192) raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return {name,kind,type:blob.type,data:btoa(raw),size:bytes.length};
}

// 站点图标保留透明背景，等比缩放，不把原始 ICO 或远程 URL 存入草稿。
export async function iconPhoto({type,data}) {
  if(!['image/x-icon','image/png','image/jpeg','image/webp'].includes(type))throw Error('不支持的图标类型');
  const img=new Image();img.src=`data:${type};base64,${data}`;await img.decode();
  const {naturalWidth:w,naturalHeight:h}=img;
  if(!w||!h||Math.max(w,h)>1024)throw Error('图标尺寸无效');
  const canvas=el('canvas'),{width,height}=sizes.icon;
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d'),scale=Math.min(width/w,height/h);
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(img,(width-w*scale)/2,(height-h*scale)/2,w*scale,h*scale);
  return encode(canvas,'icon');
}

export function rememberPhoto(photo,files,photos) {
  const {kind,name}=photo;
  if(files[kind].includes(name)||photos.some(p=>p.kind===kind&&p.name===name))return false;
  photos.push(photo);return true;
}

// 不传原图；只绘制最终可见区域，裁剪期间的临时 URL 在关闭时释放。
export function setupImages(currentKind,onResult,session,onStart) {
  const modal=$('#crop'), canvas=$('#crop canvas'), zoom=$('#zoom');
  const context=canvas.getContext('2d');
  const drop=$('#drop'), picker=$('#pick'), editor=$('#editor');
  let img,kind,position,drag,busy=false;
  canvas.tabIndex=0;
  function draw() {
    const {width:w,height:h}=canvas;
    const scale=Math.max(w/img.naturalWidth,h/img.naturalHeight)*Number(zoom.value);
    const width=img.naturalWidth*scale,height=img.naturalHeight*scale;
    const clamp=(n,d)=>Math.min(d,Math.max(-d,n));
    position.x=clamp(position.x,(width-w)/2);
    position.y=clamp(position.y,(height-h)/2);
    context.clearRect(0,0,w,h);
    if(kind==='cover') {context.fillStyle='#fff';context.fillRect(0,0,w,h);}
    context.imageSmoothingQuality='high';
    context.drawImage(img,(w-width)/2+position.x,(h-height)/2+position.y,width,height);
  }
  async function open(file) {
    if(!file || busy || modal.open) return;
    error(editor);
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)) return error(editor,'请使用 PNG、JPEG 或 WebP 图片；也可以先截图再粘贴。');
    if(file.size>12*1024*1024) return error(editor,'原图请控制在 12 MiB 内');
    onStart();busy=true;
    const owner=session();
    kind=currentKind();
    const url=URL.createObjectURL(file);
    try {
      img=new Image();img.src=url;await img.decode();
      if(!editor.open || owner!==session()) return;
      if(img.naturalWidth*img.naturalHeight>24000000) return error(editor,'图片超过 2400 万像素，请先缩小');
      canvas.width=sizes[kind].width;canvas.height=sizes[kind].height;
      canvas.classList.toggle('square',kind==='icon');
      zoom.value='1';position={x:0,y:0};drag=null;
      error(modal);modal.showModal();draw();
    } catch {error(editor,'无法读取图片，请更换文件或截图');}
    finally {URL.revokeObjectURL(url);busy=false;if(!modal.open) img=null;}
  }
  modal.onclose=()=>{img=null;};
  zoom.oninput=draw;
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId);
    drag={x:e.clientX,y:e.clientY,init:{...position}};
  };
  canvas.onpointermove=e=>{
    if(!drag || !canvas.hasPointerCapture(e.pointerId)) return;
    const scale=Math.max(canvas.width/canvas.clientWidth,canvas.height/canvas.clientHeight);
    position.x=drag.init.x+(e.clientX-drag.x)*scale;
    position.y=drag.init.y+(e.clientY-drag.y)*scale;
    draw();
  };
  canvas.onkeydown=e=>{
    const delta={ArrowLeft:[-3,0],ArrowRight:[3,0],ArrowUp:[0,-3],ArrowDown:[0,3]}[e.key];
    if(delta){e.preventDefault();position.x+=delta[0];position.y+=delta[1];draw();}
  };
  $('#apply-image').onclick=async e=>{
    const btn=e.currentTarget;btn.disabled=true;
    try {
      const result=await encode(canvas,kind);
      if(modal.open){onResult(result);modal.close();}
    } catch(e){error(modal,e.message);}
    finally {btn.disabled=false;}
  };
  drop.onclick=$('#replace').onclick=()=>picker.click();
  drop.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();picker.click();}};
  picker.onchange=()=>{open(picker.files[0]);picker.value='';};
  drop.ondragover=e=>{e.preventDefault();drop.classList.add('over');};
  drop.ondragleave=()=>drop.classList.remove('over');
  drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');open(e.dataTransfer.files[0]);};
  document.addEventListener('paste',e=>{
    if(!editor.open || $('dialog:not(.panel)[open]'))return;
    const file=e.clipboardData?.files[0];
    if(file){e.preventDefault();open(file);}
  });
  const shortcut=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘ V':'Ctrl + V';
  $('#drop-label').textContent=matchMedia('(pointer:coarse)').matches?'拍照、从相册选图或粘贴图片':`点击、拖入图片或按 ${shortcut} 粘贴`;
  return open;
}

// 管理列表、实时卡片和整站预览共用相同的封面回退逻辑。
export function picture(node,site,layout,photos,oid) {
  const kind=layout==='cover'&&site.cover?'cover':'icon';
  node.classList.toggle('wide',kind==='cover');
  if(!site[kind]) {
    node.replaceChildren(site.name?.trim().slice(0,1).toUpperCase()||icon('globe'));return;
  }
  const src=source(kind,site[kind],photos,oid);
  if(node.firstChild?.getAttribute?.('src')===src)return;
  const img=el('img');img.alt='';img.loading='lazy';img.draggable=false;
  img.onerror=()=>{
    if(node.firstChild!==img)return;
    if(kind==='cover')picture(node,site,'icon',photos,oid);
    else node.replaceChildren(icon('globe'));
  };
  img.src=src;node.replaceChildren(img);
}
export function sample(node,site,layout,photos,oid) {
  if(!node.firstChild) {
    const copy=el('span','copy');copy.append(el('strong'),el('small'));
    node.append(el('span','picture'),copy);
  }
  picture(node.firstChild,site,layout,photos,oid);
  node.querySelector('strong').textContent=site.name||'网站名称';
  node.querySelector('small').textContent=site.desc||site.hostname||'网站描述';
  node.classList.toggle('wide',node.firstChild.classList.contains('wide'));
}
