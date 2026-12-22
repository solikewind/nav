// 只读仓库文件，在内存里模拟已登录的发布流程。复用静态响应头，不连接 GitHub。
const {createServer} = require('node:http');
const {once} = require('node:events');
const {readFile,readdir} = require('node:fs/promises');
const path = require('node:path');
const root = path.join(__dirname,'..');
const mime = {html:'text/html; charset=utf-8',mjs:'text/javascript',css:'text/css',svg:'image/svg+xml',webp:'image/webp',jpg:'image/jpeg',png:'image/png'};

async function preview(port=0) {
  const {prepareMedia} = await import('../admin/worker/media.mjs');
  const {default:worker} = await import('../admin/worker/index.mjs');
  const {normalize} = await import('../js/editor.mjs');
  const state = {uid:'preview',csrf:'preview',oid:'0'.repeat(40),records:JSON.parse(await readFile(path.join(root,'data/navigation.json'),'utf8')),
    files:{icon:await readdir(path.join(root,'icons')),cover:await readdir(path.join(root,'covers')).catch(()=>[])}};
  const photos = new Map();
  const server = createServer(async(req,res)=>{
    const send = (code,data)=>res.writeHead(code,{'Content-Type':'application/json'}).end(JSON.stringify(data));
    try {
      if (req.headers.host !== `127.0.0.1:${server.address().port}`) return send(403,{});
      const route = decodeURIComponent(new URL(req.url,'http://localhost').pathname);
      if (route === '/api/snapshot') return send(200,state);
      if (route === '/api/publish' && req.method === 'POST' && req.headers['x-csrf-token']===state.csrf) {
        if (req.headers.origin!==`http://${req.headers.host}`) return send(403,{});
        req.setEncoding('utf8');
        let data=''; for await(const part of req) {data+=part;if(data.length>2100000)return send(413,{});}
        const {oid,records,images} = JSON.parse(data);
        if (oid !== state.oid) return send(409,{error:'版本变化'});
        const normalized=normalize(records);
        const media=await prepareMedia(normalized,state.files,images);
        for(const file of media) {
          photos.set(file.path,Buffer.from(file.contents,'base64'));
          const [dir,name]=file.path.split('/');
          state.files[dir==='covers'?'cover':'icon'].push(name);
        }
        state.records=normalized;
        state.oid = String(Number(state.oid)+1).padStart(40,'0');
        return send(200,{oid:state.oid,preview:true});
      }
      if (route === '/auth/logout') return send(200,{revoked:true});
      if (route === '/auth/login') return res.writeHead(302,{Location:'/'}).end();
      let file=route.slice(1)||'index.html';
      if(file.includes('..') || file.includes('\\') || file.startsWith('/')) return send(404,{});
      let data;
      if (/^media\/[a-f0-9]{40}\/(icons|covers)\/[^/]+$/.test(file)) {
        file=file.split('/').slice(2).join('/');
        data=photos.get(file) ?? await readFile(path.join(root,file));
      } else data=await readFile(path.join(root,'admin/.dist',file));
      if (file.endsWith('.mjs')) data=String(data).replaceAll('https://raw.githubusercontent.com/solikewind/nav/','/media/');
      if (file==='index.html') data=String(data).replace('<body>','<body><div class="demo">本地体验 · 发布仅模拟，不修改 GitHub</div>');
      const headers={'Content-Type':mime[file.split('.').pop()] || 'application/octet-stream'};
      const response=await worker.fetch(new Request(`http://${req.headers.host}/`),{ASSETS:{fetch:()=>new Response(data,{headers})}});
      res.writeHead(response.status,Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
    } catch { send(404,{error:'本地预览资源缺失或配图无效'}); }
  });
  server.listen(port,'127.0.0.1');await once(server,'listening');
  return {state,server,url:`http://127.0.0.1:${server.address().port}/`};
}
module.exports=preview;
if(require.main===module) preview(Number(process.argv[2]||4173)).then(({url})=>console.log(`仅本机预览：${url}`));
