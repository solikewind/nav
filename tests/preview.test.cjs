const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {EventEmitter}=require('node:events');
const {Readable}=require('node:stream');
const dns=require('node:dns');
const https=require('node:https');
const preview=require('./preview.cjs');

const sample=readFileSync(`${__dirname}/fixtures/favicon.png`);
async function start(t,liveIcons) {
  const {url,server,state}=await preview(0,{liveIcons});
  t.after(()=>server.close());
  const post=(body,headers={},route='favicon')=>fetch(url+'api/'+route,{method:'POST',
    headers:{origin:new URL(url).origin,'Content-Type':'application/json','X-CSRF-Token':state.csrf,...headers},
    body:JSON.stringify(body)});
  return {post,state};
}

test('本机预览默认不联网，仍返回蝴蝶示例图',async t=>{
  const get=t.mock.method(https,'get',()=>{throw Error('不应联网');});
  const {post}=await start(t);
  assert.deepEqual(await (await post({hostname:'icons.example.org'})).json(),{type:'image/png',data:sample.toString('base64')});
  assert.equal((await post({hostname:'notes.example.org',pathname:'/one'},{},'title')).status,404);
  assert.equal(get.mock.callCount(),0);
});

test('真实预览读指定网页的标题，默认预览不访问原站',async t=>{
  const {post}=await start(t,true),calls=[];
  t.mock.method(https,'get',(url,opts,receive)=>{
    calls.push(String(url));
    const res=Readable.from([Buffer.from('<title>使用手册 &amp; 文档</title>')]);
    res.statusCode=200;res.headers={'content-type':'text/html; charset=utf-8'};
    receive(res);return new EventEmitter();
  });
  const input={hostname:'notes.example.org',pathname:'/guide'};
  assert.equal((await post(input,{origin:'https://other.example.org'},'title')).status,403);
  assert.equal((await post({...input,pathname:'/guide?x=1'},{},'title')).status,422);
  assert.deepEqual(await (await post(input,{},'title')).json(),{title:'使用手册 & 文档'});
  assert.deepEqual(calls,['https://notes.example.org/guide']);
});

test('真实取图按原站固定路径获取，不追随跳转、不回退示例，发布仍是模拟的',async t=>{
  const {post,state}=await start(t,true),urls=[];
  const header=Buffer.from('00000100010040400000010020000000000016000000','hex');
  header.writeUInt32LE(sample.length,14);
  const ico=Buffer.concat([header,sample]);
  t.mock.method(https,'get',(url,options,receive)=>{
    urls.push(String(url));
    const ok=String(url)==='https://icons.example.org/apple-touch-icon.png';
    const res=Readable.from([ico]);
    res.statusCode=ok?200:302;res.headers={location:'https://other.example.org/'};
    receive(res);return new EventEmitter();
  });
  const input={hostname:'icons.example.org'};
  assert.equal((await post(input,{origin:'https://other.example.org'})).status,403);
  assert.equal((await post({...input,path:'/private'})).status,422);
  assert.deepEqual(await (await post(input)).json(),{type:'image/x-icon',data:ico.toString('base64')});
  assert.deepEqual(urls,['https://icons.example.org/favicon.ico','https://icons.example.org/apple-touch-icon.png']);
  assert.equal((await post({hostname:'empty.example.org'})).status,404);
  assert.ok(urls.every(url=>!url.includes('other.example.org')));
  const result=await post({oid:state.oid,records:state.records,images:[]},{},'publish');
  assert.equal((await result.json()).preview,true);
});

test('真实取图在建立连接的 DNS 回调中仅允许公网 IPv4',async t=>{
  const {post}=await start(t,true);
  let connect;
  t.mock.method(https,'get',(url,options)=>{connect=options;throw Error('离线测试');});
  assert.equal((await post({hostname:'icons.example.org'})).status,404);
  assert.equal(connect.family,4);
  assert.equal(connect.agent,false);
  let ip;
  t.mock.method(dns,'lookup',(_host,_options,cb)=>cb(null,ip,4));
  const resolve=()=>new Promise((ok,fail)=>connect.lookup('icons.example.org',{},(err,addr)=>err?fail(err):ok(addr)));
  for(ip of ['127.0.0.1','10.0.1.1','172.16.1.1','192.168.0.1','100.64.1.1','169.254.1.1','198.18.0.2','::1'])await assert.rejects(resolve());
  ip='104.16.123.96';assert.equal(await resolve(),ip);
});
