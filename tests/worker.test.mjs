import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes, createHash} from 'node:crypto';
import {deflateSync, crc32} from 'node:zlib';
import worker from '../admin/worker/index.mjs';

const origin='https://nav-admin.example.org';
const base='a'.repeat(40), next='b'.repeat(40);
const initial=[{path:['文档'],sites:[{name:'Go',url:'https://go.dev/',icon:'go.svg'}]}];
const changed=[{path:['文档'],sites:[{name:'测试',url:'https://example.org/'}]}];
function fixture(t) {
  const env={ADMIN_ORIGIN:origin,GITHUB_CLIENT_ID:'test-client',GITHUB_CLIENT_SECRET:'test-only',SESSION_KEY:randomBytes(32).toString('base64')};
  const api={owner:108873081,oid:base,records:initial,commits:[],revoked:false};
  const path='/repos/solikewind/nav';
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    assert.equal(opts.redirect,'error','GitHub 授权和 API 请求不能自动跟随重定向');
    const u=new URL(url);
    const headers=new Headers(opts.headers);
    if(api.external) return api.external(u,opts);
    if(u.href==='https://github.com/login/oauth/access_token'){
      const params=new URLSearchParams(opts.body);
      assert.equal(createHash('sha256').update(params.get('code_verifier')).digest('base64url'),api.challenge);
      return Response.json({access_token:'fake-user-token',expires_in:28800});
    }
    assert.equal(u.origin,'https://api.github.com');
    if(u.pathname==='/applications/test-client/token' && opts.method==='DELETE') {
      api.revoked=true;
      return new Response(null,{status:204});
    }
    assert.equal(headers.get('Authorization'),'Bearer fake-user-token');
    if(u.pathname==='/user') return Response.json({id:api.owner});
    if(u.pathname===path) return Response.json({permissions:{push:true}});
    if(u.pathname===path+'/commits/main') return Response.json({sha:api.oid,commit:{tree:{sha:'tree'}}});
    if(u.pathname===path+'/git/trees/tree') return Response.json({truncated:false,tree:[
      {mode:'100644',type:'blob',path:'data/navigation.json',sha:'nav'},
      {mode:'100644',type:'blob',path:'icons/go.svg',sha:'icon'}]});
    if(u.pathname===path+'/git/blobs/nav') return Response.json({encoding:'base64',content:Buffer.from(JSON.stringify(api.records)).toString('base64')});
    if(u.pathname==='/graphql') {
      const {variables:{input}}=JSON.parse(opts.body);
      api.commits.push(input);
      if(api.race) {api.oid=next; return Response.json({errors:[{message:'changed'}]});}
      return Response.json({data:{createCommitOnBranch:{commit:{oid:next}}}});
    }
    throw Error(`未知 GitHub 请求 ${u.pathname}`);
  });
  api.call=(route,opts={})=>worker.fetch(new Request(origin+route,opts),env);
  api.start=async()=>{
    const start=await api.call('/auth/login');
    assert.equal(start.status,302);
    const params=new URL(start.headers.get('location')).searchParams;
    assert.equal(params.get('redirect_uri'),origin+'/auth/callback');
    assert.equal(params.get('code_challenge_method'),'S256');
    api.challenge=params.get('code_challenge');
    api.state=params.get('state');
    return start.headers.get('set-cookie').split(';')[0];
  };
  api.login=async()=>{
    const pending=await api.start();
    const r=await api.call(`/auth/callback?code=test&state=${api.state}`,{headers:{cookie:pending}});
    const session=r.headers.getSetCookie().find(s=>s.startsWith('__Host-nav='));
    assert.equal(r.status,302);
    assert.ok(session && session.includes('HttpOnly') && session.includes('Secure') && !session.includes('fake-user-token'));
    api.cookie=session.split(';')[0];
    const snap=await api.call('/api/snapshot',{headers:{cookie:api.cookie}});
    assert.equal(snap.status,200);
    const data=await snap.json();
    api.csrf=data.csrf;
    return data;
  };
  api.post=(body,headers={},route='/api/publish')=>api.call(route,{method:'POST',headers:{origin,cookie:api.cookie,'Content-Type':'application/json','X-CSRF-Token':api.csrf,...headers},body:JSON.stringify(body)});
  return api;
}

function png(size,noise=false) {
  function u32(n) {const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;}
  function chunk(type,data){const part=Buffer.concat([Buffer.from(type),data]);return Buffer.concat([u32(data.length),part,u32(crc32(part))]);}
  const pixels=Buffer.alloc(size*(size*3+1));
  if(noise) for(let y=0;y<size;y++)randomBytes(size*3).copy(pixels,y*(size*3+1)+1);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([u32(size),u32(size),Buffer.from([8,2,0,0,0])])),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}

test('Worker 部署配置支持 GitHub 请求使用 redirect: error',()=>{
  // Node 的 fetch 默认支持该模式，但旧兼容日期的 Workers 会在发出请求前抛错。
  const config=JSON.parse(readFileSync(new URL('../admin/wrangler.jsonc',import.meta.url),'utf8'));
  const flags=config.compatibility_flags ?? [];
  assert.ok(flags.includes('global_fetch_strictly_public'),'原站图标请求必须走公开入口');
  assert.ok(!flags.includes('no_fetch_redirect_error'));
  assert.ok(config.compatibility_date>='2026-12-22' || flags.includes('fetch_redirect_error'),
    '当前兼容日期需要开启 fetch_redirect_error');
});

test('匿名、回调状态错误和非站主均不能读取或提交',async t=>{
  const a=fixture(t);
  assert.equal((await a.call('/api/snapshot')).status,401);
  const cookie=await a.start();
  assert.equal((await a.call('/auth/callback?code=test&state=wrong',{headers:{cookie}})).status,403);
  a.owner=123;
  const r=await a.call(`/auth/callback?code=test&state=${a.state}`,{headers:{cookie}});
  assert.equal(r.status,403);
  assert.equal(a.commits.length,0);
});

test('获取图标也要求站主和同源防伪令牌，只接受公网域名，不写仓库',async t=>{
  const a=fixture(t),path='/api/favicon',input={hostname:'icons.example.org'};
  assert.equal((await a.post(input,{},path)).status,401);
  await a.login();
  const calls=[];
  const bytes=png(32);
  a.external=(u,opts)=>{calls.push([u.href,opts]);return new Response(bytes, {headers:{'Content-Type':'image/png'}});};
  for(const h of [{origin:'https://other.example.org'},{'X-CSRF-Token':'wrong'}]) assert.equal((await a.post(input,h,path)).status,403);
  for(const hostname of ['localhost','abc.local','localhost.localdomain','router.lan','dev.internal','127.0.0.1','[::1]','0x7f.1',
    'icons.example.org:5000','user@icons.example.org','a.example.org/path','nav-admin.example.org','https://example.org',null]) {
    assert.equal((await a.post({hostname},{},path)).status,422,hostname);
  }
  assert.equal((await a.post({...input,path:'/x'},{},path)).status,422);
  assert.equal((await a.post({hostname:'x'.repeat(1000)},{},path)).status,413);
  assert.equal(calls.length,0);
  const r=await a.post(input,{},path);
  assert.equal(r.status,200);
  assert.equal(r.headers.get('Cache-Control'),'no-store');
  assert.deepEqual(await r.json(),{type:'image/png',data:bytes.toString('base64')});
  assert.equal(calls.length,1);
  const [[url,opts]]=calls;
  assert.equal(url,'https://icons.example.org/favicon.ico');
  assert.ok(opts.signal instanceof AbortSignal);
  assert.equal(opts.redirect,'error');
  assert.deepEqual([...new Headers(opts.headers).keys()].filter(k=>!['accept','user-agent'].includes(k)),[]);
  assert.equal(a.commits.length,0);
});

test('图标按文件头识别 ICO，拒绝重定向、伪图片、超限和超时，失败可试下一个固定路径',async t=>{
  const a=fixture(t);await a.login();
  const get=()=>a.post({hostname:'icons.example.org'},{},'/api/favicon');
  const raster=png(32),header=Buffer.from('00000100010020200000010020000000000016000000','hex');
  header.writeUInt32LE(raster.length,14);
  const ico=Buffer.concat([header,raster]);
  a.external=u=>u.pathname==='/apple-touch-icon.png'?new Response(ico):new Response('<html>未找到</html>');
  assert.deepEqual(await (await get()).json(),{type:'image/x-icon',data:ico.toString('base64')});
  for(const response of [()=>Response.redirect('https://other.example.org/a.png'),
    ()=>new Response('<svg width="32" height="32"></svg>',{headers:{'Content-Type':'image/png'}}),
    ()=>new Response(header),
    ()=>new Response(png(1200)),()=>new Response(Buffer.concat([raster,Buffer.alloc(300*1024)])),
    ()=>new Response(raster,{headers:{'Content-Length':9999999}}),()=>{throw new DOMException('timeout','TimeoutError');}]) {
    const urls=[];
    a.external=u=>{urls.push(u.href);return response();};
    assert.equal((await get()).status,404);
    assert.ok(urls.length>0&&urls.length<=3);
    assert.ok(urls.every(url=>/^https:\/\/icons\.example\.org\/(favicon\.ico|apple-touch-icon\.png|favicon\.png)$/.test(url)));
  }
  assert.equal(a.commits.length,0);
});

test('取标题仅限已登录站主，按 HTTPS 域名和网页路径请求，不发送参数、Cookie 或身份信息',async t=>{
  const a=fixture(t),input={hostname:'notes.example.org',pathname:'/learn/%E7%AC%94%E8%AE%B0'};
  const post=(body=input,headers)=>a.post(body,headers,'/api/title');
  assert.equal((await post()).status,401);await a.login();
  const calls=[];
  a.external=(url,opts)=>{
    calls.push([url.href,opts]);
    return new Response('<head><!-- <title>忽略</title> --><script>"<title>脚本</title>"</script><title> 笔记 \n A &amp; B &#x2014; 入门 </title></head>',{headers:{'Content-Type':'text/html; charset=UTF-8'}});
  };
  assert.equal((await post(input,{origin:'https://other.example.org'})).status,403);
  assert.equal((await post(input,{'X-CSRF-Token':'wrong'})).status,403);
  for(const hostname of ['nav-admin.example.org','127.0.0.1','nas.local','a:123','user@notes.example.org'])
    assert.equal((await post({...input,hostname})).status,422);
  for(const pathname of [null,'docs','//other.example.org/','/x?secret','/x#secret','/a\\b','/x\ny','/a/../b'])
    assert.equal((await post({...input,pathname})).status,422,String(pathname));
  assert.equal((await post({...input,extra:1})).status,422);
  assert.equal((await post({...input,pathname:'/'+'x'.repeat(5000)})).status,413);
  assert.equal(calls.length,0);
  const r=await post();assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'no-store');
  assert.deepEqual(await r.json(),{title:'笔记 A & B — 入门'});
  assert.equal(calls.length,1);
  const [[url,opts]]=calls;assert.equal(url,'https://notes.example.org/learn/%E7%AC%94%E8%AE%B0');
  assert.ok(opts.signal instanceof AbortSignal);assert.equal(opts.redirect,'error');
  assert.deepEqual([...new Headers(opts.headers).keys()].sort(),['accept','user-agent']);
  assert.equal(a.commits.length,0);
});

test('只读取 HTML 开头，跨块解码标题，跳过非网页、残缺标题、重定向和慢请求',async t=>{
  const a=fixture(t);await a.login();
  const post=()=>a.post({hostname:'example.org',pathname:'/article'},{},'/api/title');
  const html=body=>new Response(body,{headers:{'Content-Type':'text/html'}});
  const bytes=Buffer.from('<title>分块 &amp; 解析</title>');let cancelled=false;
  a.external=()=>html(new ReadableStream({start(c){c.enqueue(bytes.subarray(0,8));c.enqueue(bytes.subarray(8,16));c.enqueue(bytes.subarray(16));},cancel(){cancelled=true;}}));
  assert.deepEqual(await (await post()).json(),{title:'分块 & 解析'});assert.ok(cancelled);
  a.external=()=>html('<title>'+'长'.repeat(180)+'</title>');assert.equal((await (await post()).json()).title.length,160);
  for(const fake of [()=>Response.redirect('https://else.example.org/'),()=>new Response('<title>非网页</title>'),
    ()=>html('<title>未结束'),()=>html('<head></head><body><svg><title>图片</title></svg></body>'),
    ()=>html('x'.repeat(132*1024)+'<title>太靠后</title>'),()=>{throw Error('超时');}]) {
    a.external=fake;assert.equal((await post()).status,404);
  }
  assert.equal(a.commits.length,0);
});

test('站主快照固定版本；会话只允许同源提交，退出撤销令牌',async t=>{
  const a=fixture(t), data=await a.login();
  assert.deepEqual(data.records,initial);
  assert.equal(data.oid,base);
  assert.deepEqual(data.files,{icon:['go.svg'],cover:[]});
  assert.ok(data.csrf && !JSON.stringify(data).includes('fake-user-token'));
  for(const h of [{origin:'https://other.example.org'},{'X-CSRF-Token':'wrong'}]) assert.equal((await a.post({},h)).status,403);
  assert.equal((await a.call('/api/snapshot',{headers:{cookie:a.cookie+'x'}})).status,401);
  a.owner=456;
  assert.equal((await a.post({oid:base,records:changed,images:[]})).status,403);
  assert.equal(a.commits.length,0);
  const r=await a.post({}, {}, '/auth/logout');
  assert.match(r.headers.get('set-cookie'),/Max-Age=0/);
  assert.ok(a.revoked);
});

test('上传图标和清单只创建一笔带版本约束的提交，不接受自定义路径',async t=>{
  const a=fixture(t);await a.login();
  const image=png(128);
  const name=createHash('sha256').update(image).digest('hex')+'.png';
  const records=structuredClone(changed); records[0].sites[0].icon=name;
  const payload={oid:base,records,images:[{kind:'icon',data:image.toString('base64')}]};
  const r=await a.post(payload);
  assert.equal(r.status,200);
  assert.equal((await r.json()).oid,next);
  assert.equal(a.commits.length,1);
  const commit=a.commits[0];
  assert.deepEqual(commit.branch,{repositoryNameWithOwner:'solikewind/nav',branchName:'main'});
  assert.equal(commit.expectedHeadOid,base);
  const files=commit.fileChanges.additions;
  assert.deepEqual(files.map(f=>f.path),['data/navigation.json','icons/'+name]);
  assert.deepEqual(JSON.parse(Buffer.from(files[0].contents,'base64')),records);
  assert.deepEqual(Buffer.from(files[1].contents,'base64'),image);
});

test('错误图片、越界路径、丢字段、无变化与过期基线不会创建提交',async t=>{
  const a=fixture(t); await a.login();
  const ok={oid:base,records:changed,images:[]};
  for(const invalid of [{path:'CNAME'},{records:[{...changed[0],newKey:1}]},{records:[{path:['x'],sites:[{...initial[0].sites[0],cover:'missing.webp'}]}]},
    ...[png(12),Buffer.from('<svg/>'),png(128),Buffer.alloc(65537)].map(b=>({images:[{kind:'icon',data:b.toString('base64')}]}))]){
    assert.equal((await a.post({...ok,...invalid})).status,422);
  }
  assert.equal((await a.post({...ok,records:initial})).status,200);
  a.oid=next;
  assert.equal((await a.post(ok)).status,409);
  assert.equal(a.commits.length,0);
  a.oid=base;a.race=true;
  assert.equal((await a.post(ok)).status,409);
});

test('取消已有图片引用只更新清单，保留 GitHub 已发布的文件',async t=>{
  const a=fixture(t);const {records}=await a.login();
  delete records[0].sites[0].icon;
  assert.equal((await a.post({oid:base,records,images:[]})).status,200);
  const changes=a.commits[0].fileChanges;
  assert.equal(changes.deletions,undefined);
  assert.deepEqual(changes.additions.map(f=>f.path),['data/navigation.json']);
});

test('对象字段顺序改变不触发提交，网址列表的顺序才有意义',async t=>{
  const a=fixture(t);await a.login();
  const site={icon:'go.svg',url:'https://go.dev/',name:'Go'};
  const res=await a.post({oid:base,records:[{path:['文档'],sites:[site]}],images:[]});
  assert.deepEqual(await res.json(),{oid:base,unchanged:true});
  assert.equal(a.commits.length,0);
});

test('单张均合法但新增图片总量超过 1 MiB 时整批拒绝，不分拆提交',async t=>{
  const a=fixture(t);await a.login();
  const bytes=Array.from({length:22},()=>png(128,true));
  assert.ok(bytes.every(b=>b.length<=65536));
  assert.ok(bytes.reduce((n,b)=>n+b.length,0)>1024*1024);
  const sites=bytes.map((b,i)=>({name:`图标${i}`,url:`https://example.org/${i}`,icon:createHash('sha256').update(b).digest('hex')+'.png'}));
  const images=bytes.map(b=>({kind:'icon',data:b.toString('base64')}));
  const res=await a.post({oid:base,records:[{path:['文档'],sites}],images});
  assert.equal(res.status,422);
  assert.match((await res.json()).error,/分批/);
  assert.equal(a.commits.length,0);
});

test('会话到两小时后不可查看或发布',async t=>{
  const now=Date.now();
  t.mock.timers.enable({apis:['Date'],now});
  const a=fixture(t);await a.login();
  t.mock.timers.setTime(now+7200*1000);
  assert.equal((await a.call('/api/snapshot',{headers:{cookie:a.cookie}})).status,401);
  assert.equal((await a.post({oid:base,records:changed,images:[]})).status,401);
  assert.equal(a.commits.length,0);
});
