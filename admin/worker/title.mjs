import {Parser} from 'htmlparser2';
import {isIconHost} from '../../js/photos.mjs';
import {invalid,Problem} from './github.mjs';

// 只解析页面开头；即使整页很大，遇到完整标题或正文也立即停止下载。
async function readTitle(response) {
  const type=response.headers.get('content-type')??'';
  if(response.status!==200 || !/^text\/html(?:\s*;|$)/i.test(type) || !response.body) {
    await response.body?.cancel();return;
  }
  const reader=response.body.getReader();
  try {
    const charset=type.match(/;\s*charset\s*=\s*["']?([\w.-]+)/i)?.[1];
    const decoder=new TextDecoder(charset||'utf-8');
    let remaining=128*1024,inside=false,done=false,text='',title='';
    function finish(){done=true;parser.pause();}
    const parser=new Parser({
      onopentagname(name) {
        if(name==='body')finish();
        if(name==='title')inside=true;
      },
      ontext(chunk){if(inside)text+=chunk;},
      onclosetag(name,implied) {
        if(name==='head')finish();
        if(name==='title' && inside && !implied){title=text;finish();}
      },
    });
    while(!done && remaining>0) {
      const part=await reader.read();
      if(part.done)break;
      const bytes=part.value.subarray(0,remaining);remaining-=bytes.length;
      parser.write(decoder.decode(bytes,{stream:true}));
    }
    if(!title.includes('\uFFFD'))return title.replace(/[\s\p{Cc}]+/gu,' ').trim().slice(0,160).replace(/[\uD800-\uDBFF]$/,'');
  } finally {await reader.cancel();}
}

export async function pageTitle(input,adminHost,fetchPage=fetch) {
  const {hostname,pathname}=input??{};
  if(!isIconHost(hostname) || hostname===adminHost || Object.keys(input).length!==2 ||
    typeof pathname!=='string' || !pathname.startsWith('/') || pathname.startsWith('//') ||
    pathname.length>2048 || /[?#\\\s\p{Cc}]/u.test(pathname))throw invalid('请使用公开网页的域名和路径');
  const url=new URL(`https://${hostname}`);
  url.pathname=pathname;
  if(url.hostname!==hostname || url.pathname!==pathname)throw invalid('网页地址无效');
  try {
    const response=await fetchPage(url.href,{
      headers:{Accept:'text/html','User-Agent':'GoXny-Nav'},redirect:'error',signal:AbortSignal.timeout(4500),
    });
    const title=await readTitle(response);
    if(title)return {title};
  } catch { /* 未取到公开标题时，保留手填名称和域名回退。 */ }
  throw new Problem(404,'未找到可用的网页标题');
}
