// 只读仓库文件，在内存里模拟已登录的发布流程。仅显式开启真实取图时访问原站。
const {createServer} = require('node:http');
const {once} = require('node:events');
const {readFile,readdir} = require('node:fs/promises');
const path = require('node:path');
const root = path.join(__dirname,'..');
const mime = {html:'text/html; charset=utf-8',mjs:'text/javascript',css:'text/css',svg:'image/svg+xml',webp:'image/webp',jpg:'image/jpeg',png:'image/png'};

async function preview(port=0,{liveIcons=false}={}) {
  const {prepareMedia} = await import('../admin/worker/media.mjs');
  const {favicon} = await import('../admin/worker/favicon.mjs');
  const {pageTitle} = await import('../admin/worker/title.mjs');
  const {Problem} = await import('../admin/worker/github.mjs');
  const fetchPublic=liveIcons?require('./public-icon.cjs'):null;
  const banner=liveIcons?'本地体验 · 真实取图和标题，发布不修改 GitHub':'本地体验 · 获取示例图标，发布不修改 GitHub';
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
      if (['/api/publish','/api/favicon','/api/title'].includes(route) && req.method === 'POST' && req.headers['x-csrf-token']===state.csrf) {
        if (req.headers.origin!==`http://${req.headers.host}`) return send(403,{});
        req.setEncoding('utf8');
        const limit=route==='/api/favicon'?512:route==='/api/title'?3072:2100000;
        let data=''; for await(const part of req) {data+=part;if(data.length>limit)return send(413,{});}
        if(route==='/api/title') {
          if(!liveIcons)return send(404,{error:'离线预览不获取网页标题'});
          return send(200,await pageTitle(JSON.parse(data),'127.0.0.1',fetchPublic));
        }
        if(route==='/api/favicon') {
          if(liveIcons)return send(200,await favicon(JSON.parse(data),'127.0.0.1',fetchPublic));
          // 默认离线模式，不把预览输入发到公网。
          const bytes=await readFile(path.join(__dirname,'fixtures/favicon.png'));
          return send(200,{type:'image/png',data:bytes.toString('base64')});
        }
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
      if (file==='index.html') data=String(data).replace('<body>',`<body><div class="demo">${banner}</div>`);
      const headers={'Content-Type':mime[file.split('.').pop()] || 'application/octet-stream'};
      const response=await worker.fetch(new Request(`http://${req.headers.host}/`),{ASSETS:{fetch:()=>new Response(data,{headers})}});
      res.writeHead(response.status,Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
    } catch(error) {
      if(error instanceof Problem)return send(error.status,{error:error.message});
      send(404,{error:'本地预览资源缺失或配图无效'});
    }
  });
  server.listen(port,'127.0.0.1');await once(server,'listening');
  return {state,server,url:`http://127.0.0.1:${server.address().port}/`};
}
module.exports=preview;
if(require.main===module) {
  const args=process.argv.slice(2),liveIcons=args.includes('--live-icons');
  const port=Number(args.find(arg=>arg!=='--live-icons')||(liveIcons?4176:4173));
  preview(port,{liveIcons}).then(({url})=>console.log(`仅本机预览（${liveIcons?'真实取图':'示例图标'}）：${url}`));
}
