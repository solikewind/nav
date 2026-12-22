import {EncryptJWT, jwtDecrypt, base64url} from 'jose';
import {owner,Problem} from './github.mjs';

const pending = '__Host-nav-login';
const session = '__Host-nav';
const random = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
const callback = env => `${env.ADMIN_ORIGIN}/auth/callback`;
const cookie = (name,value='',seconds=0) => `${name}=${value}; Max-Age=${seconds}; Path=/; HttpOnly; Secure; SameSite=Lax`;
const redirect = (location,...cookies) => {
  const headers = new Headers({Location:location});
  for (const c of cookies) headers.append('Set-Cookie',c);
  return new Response(null,{status:302,headers});
};
// SESSION_KEY 由 openssl rand -base64 32 生成，不是 OAuth 使用的 Base64URL。
const secret = env => Uint8Array.from(atob(env.SESSION_KEY),c=>c.charCodeAt(0));
async function seal(env,name,data,seconds) {
  const value = await new EncryptJWT(data).setProtectedHeader({alg:'dir',enc:'A256GCM'})
    .setAudience(name).setIssuer(env.ADMIN_ORIGIN).setIssuedAt()
    .setExpirationTime(Math.floor(Date.now()/1000)+seconds).encrypt(secret(env));
  return cookie(name,value,seconds);
}
async function read(request,env,name) {
  const entry = request.headers.get('Cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='));
  if (!entry) return null;
  try {
    const {payload} = await jwtDecrypt(entry.slice(name.length+1),secret(env),{
      audience:name, issuer:env.ADMIN_ORIGIN, keyManagementAlgorithms:['dir'], contentEncryptionAlgorithms:['A256GCM'],
      requiredClaims:['exp','iat'],
    });
    return payload;
  } catch { return null; }
}
export async function login(env) {
  const verifier = random(), state = random();
  const challenge = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  const params = new URLSearchParams({client_id:env.GITHUB_CLIENT_ID,redirect_uri:callback(env),state,
    code_challenge:base64url.encode(new Uint8Array(challenge)),code_challenge_method:'S256'});
  return redirect('https://github.com/login/oauth/authorize?'+params,await seal(env,pending,{verifier,state},600));
}
export async function finish(request,env) {
  const query = new URL(request.url).searchParams;
  const temp = await read(request,env,pending);
  const code = query.get('code');
  if (!temp || temp.state !== query.get('state') || !code) throw new Problem(403,'登录已取消或过期，请返回重新登录');
  const response = await fetch('https://github.com/login/oauth/access_token',{
    method:'POST', headers:{Accept:'application/json','User-Agent':'GoXny-Nav'}, redirect:'error',signal:AbortSignal.timeout(15000),
    body:new URLSearchParams({client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,code,
      redirect_uri:callback(env),code_verifier:temp.verifier}),
  });
  const result = await response.json();
  if (!response.ok || !result.access_token) throw new Problem(403,'GitHub 未能授权，请检查应用配置并重试');
  const token = result.access_token;
  const uid = await owner(token);
  const seconds = Math.min(7200,Number(result.expires_in ?? 7200));
  if (!(seconds > 0)) throw new Problem(403,'GitHub 授权已失效');
  return redirect(env.ADMIN_ORIGIN+'/',cookie(pending),await seal(env,session,{uid,token,csrf:random()},seconds));
}
export function forgetPending() { return cookie(pending); }
export async function authorize(request,env) {
  const data = await read(request,env,session);
  if (!data || data.uid !== 108873081) throw new Problem(401,'请使用 GitHub 登录');
  if (request.method === 'POST' && (request.headers.get('Origin') !== env.ADMIN_ORIGIN ||
      request.headers.get('X-CSRF-Token') !== data.csrf)) throw new Problem(403,'请求来源无效，请刷新后重试');
  return data;
}
export async function logout(env,token) {
  const basic = btoa(`${env.GITHUB_CLIENT_ID}:${env.GITHUB_CLIENT_SECRET}`);
  const result = await fetch(`https://api.github.com/applications/${env.GITHUB_CLIENT_ID}/token`,{
    method:'DELETE',headers:{Authorization:`Basic ${basic}`,'User-Agent':'GoXny-Nav','Content-Type':'application/json'},
    body:JSON.stringify({access_token:token}), redirect:'error',signal:AbortSignal.timeout(5000),
  }).catch(()=>null);
  return Response.json({revoked:!!result?.ok},{headers:{'Set-Cookie':cookie(session)}});
}
