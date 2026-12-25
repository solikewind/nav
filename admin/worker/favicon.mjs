import {imageSize} from 'image-size';
import {isIconHost} from '../../js/photos.mjs';
import {invalid,Problem} from './github.mjs';

const maxBytes=256*1024;
const formats={ico:'image/x-icon',png:'image/png',jpg:'image/jpeg',webp:'image/webp'};

// image-size 只读取 ICO 目录，另验帧的偏移和长度，避免空壳文件挡住后续回退。
function validDirectory(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const count=view.getUint16(4,true),end=6+count*16;
  if(!count||count>64||end>bytes.length)return false;
  for(let i=6;i<end;i+=16) {
    const size=view.getUint32(i+8,true),start=view.getUint32(i+12,true);
    if(size<12||start<end||start+size>bytes.length)return false;
  }
  return true;
}

// 同时限制声明大小和实际读取量，未命中时不继续下载错误页或过大的响应。
async function readIcon(response) {
  if(!response.body)return;
  const reader=response.body.getReader();
  if(response.status!==200 || Number(response.headers.get('Content-Length'))>maxBytes) {
    await reader.cancel();return;
  }
  const buffer=new Uint8Array(maxBytes);
  let length=0;
  while(true) {
    const {value,done}=await reader.read();
    if(done)break;
    if(length+value.length>maxBytes){await reader.cancel();return;}
    buffer.set(value,length);length+=value.length;
  }
  const bytes=buffer.subarray(0,length);
  // 不信任扩展名或 Content-Type。先排除文本和异常数量的 ICO 帧，再检查文件头和尺寸。
  if(length<16 || ![0,0x89,0xff,0x52].includes(bytes[0]))return;
  if(bytes[0]===0 && !validDirectory(bytes))return;
  const info=imageSize(bytes),type=formats[info.type];
  if(!type || ![info.width,info.height].every(n=>n>=8 && n<=1024))return;
  let raw='';
  for(let i=0;i<length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return {type,data:btoa(raw)};
}

export async function favicon(input,adminHost,fetchIcon=fetch) {
  const host=input?.hostname;
  if(!isIconHost(host) || host===adminHost || Object.keys(input).length!==1)throw invalid('请使用公开网站的域名');
  // 只取原站固定路径。不能指定协议、端口或文件；不继承登录请求头，也不跟随跳转。
  const signal=AbortSignal.timeout(6000);
  for(const path of ['/favicon.ico','/apple-touch-icon.png','/favicon.png']) {
    try {
      const response=await fetchIcon(`https://${host}${path}`,{
        headers:{Accept:'image/x-icon,image/png,image/webp,image/jpeg','User-Agent':'GoXny-Nav'},
        redirect:'error',signal,
      });
      const image=await readIcon(response);
      if(image)return image;
    } catch {
      if(signal.aborted)break;
    }
  }
  throw new Problem(404,'未找到可用图标，可手动选图');
}
