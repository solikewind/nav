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
