import {Problem,invalid,publish,snapshot} from './github.mjs';
import {authorize,login,finish,forgetPending,logout} from './auth.mjs';
import {favicon} from './favicon.mjs';
import {pageTitle} from './title.mjs';

async function readBody(request,limit=2*1024*1024) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')) || !request.body) throw invalid('只接受 JSON');
  const reader = request.body.getReader();
  let size = 0, text = '';
  const decoder = new TextDecoder();
  while (true) {
    const {done,value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Problem(413,'本次提交过大，请分批修改');
    }
    text += decoder.decode(value,{stream:true});
  }
  try { return JSON.parse(text+decoder.decode()); }
  catch { throw invalid('请求数据格式错误'); }
}

async function route(request,env,url) {
  const key = `${request.method} ${url.pathname}`;
  if (!/^\/(api|auth)\//.test(url.pathname)) return env.ASSETS.fetch(request);
  if (!env.SESSION_KEY || !env.GITHUB_CLIENT_SECRET || !env.GITHUB_CLIENT_ID || !env.ADMIN_ORIGIN) {
    throw new Problem(503,'请先在 Worker 完成 GitHub 登录配置');
  }
  if (url.origin !== env.ADMIN_ORIGIN || url.protocol !== 'https:') throw new Problem(403,'请从正式管理地址打开');
  if (key === 'GET /auth/login') return login(env);
  if (key === 'GET /auth/callback') return finish(request,env);
  const {token,csrf,uid} = await authorize(request,env);
  if (key === 'POST /auth/logout') return logout(env,token);
  if (key === 'GET /api/snapshot') return Response.json({...await snapshot(token),csrf,uid});
  if (key === 'POST /api/favicon') return Response.json(await favicon(await readBody(request,512),url.hostname));
  if (key === 'POST /api/title') return Response.json(await pageTitle(await readBody(request,3072),url.hostname));
  if (key === 'POST /api/publish') return Response.json(await publish(token,await readBody(request)));
  throw new Problem(404,'接口不存在');
}

export default {
  async fetch(request,env) {
    const url = new URL(request.url);
    let response;
    try {
      response = await route(request,env,url);
    } catch (e) {
      const status = e instanceof Problem ? e.status : 502;
      const message = e instanceof Problem ? e.message : '连接服务失败，请检查配置或稍后再试';
      if (url.pathname === '/auth/callback') {
        response = new Response(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>登录提示</title><p>${message}</p><a href="/">返回管理页</a></html>`,
          {status,headers:{'Content-Type':'text/html; charset=utf-8','Set-Cookie':forgetPending()}});
      } else response = Response.json({error:message},{status});
    }
    const res = new Response(response.body,response);
    res.headers.set('Referrer-Policy','no-referrer');
    res.headers.set('X-Content-Type-Options','nosniff');
    res.headers.set('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob: https://raw.githubusercontent.com; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.headers.set('Cache-Control','no-store');
    return res;
  },
};
