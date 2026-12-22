import {normalize} from '../../js/editor.mjs';
import {imageFile} from '../../js/catalog.mjs';
import {sizes} from '../../js/photos.mjs';
import {prepareMedia} from './media.mjs';

const repository = 'solikewind/nav';
const repo = '/repos/' + repository;
const branch = 'main';
const filename = 'data/navigation.json';
export class Problem extends Error {
  constructor(status,message) { super(message); this.status = status; }
}
export const invalid = text => new Problem(422,text);
const conflict = () => new Problem(409,'另一台设备或 GitHub 上已有修改，请先对照最新版本。');
const upstream = () => new Problem(502,'暂时无法确认 GitHub 的结果，请重新读取最新版本。');

async function api(token,path,body) {
  const result = await fetch('https://api.github.com'+path, {
    headers:{'User-Agent':'GoXny-Nav',Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
    method:body ? 'POST':'GET', body:body ? JSON.stringify(body):undefined,
    redirect:'error', signal:AbortSignal.timeout(15000),
  });
  if (result.status === 401) throw new Problem(401,'GitHub 登录已过期，请重新登录');
  if (result.status === 403 || result.status === 404) throw new Problem(403,'GitHub 拒绝访问，请检查应用授权或稍后再试');
  if (!result.ok) throw upstream();
  return result.json();
}

export async function owner(token) {
  const user = await api(token,'/user');
  if (user.id !== 108873081) throw new Problem(403,'只有站主可以管理此导航');
  const info = await api(token,repo);
  if (!info.permissions?.push) throw new Problem(403,'未授权导航仓库的写权限');
  return user.id;
}

const head = token => api(token,`${repo}/commits/${branch}`);
function validated(records) {
  try { return normalize(records); }
  catch (error) { throw invalid(error.message); }
}

export async function snapshot(token, expected) {
  const commit = await head(token);
  if (expected && commit.sha !== expected) throw conflict();
  const tree = await api(token,`${repo}/git/trees/${commit.commit.tree.sha}?recursive=1`);
  if (tree.truncated || !Array.isArray(tree.tree)) throw upstream();
  const blobs = tree.tree.filter(e=>e.type === 'blob' && /^100(644|755)$/.test(e.mode));
  const nav = blobs.find(f=>f.path === filename);
  if (!nav) throw invalid('仓库缺少导航清单，请先检查 GitHub');
  const raw = await api(token,`${repo}/git/blobs/${nav.sha}`);
  let records;
  try {
    const data = Uint8Array.from(atob(raw.content),c=>c.charCodeAt(0));
    records = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
  } catch { throw invalid('仓库清单不是有效的 UTF-8 JSON，未做更改'); }
  const files = {};
  for (const [kind,{folder}] of Object.entries(sizes)) {
    files[kind] = blobs.filter(f=>f.path.startsWith(folder+'/')).map(f=>f.path.slice(folder.length+1)).filter(f=>imageFile.test(f));
  }
  return {oid:commit.sha, records:validated(records), files};
}

function encode(records) {
  const bytes = new TextEncoder().encode(JSON.stringify(records,null,2)+'\n');
  if (bytes.length > 512*1024) throw invalid('清单过大，请精简后重试');
  let binary = '';
  for (let i=0;i<bytes.length;i+=8192) binary += String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
}

export async function publish(token,body) {
  if (!body || Object.keys(body).sort().join(',') !== 'images,oid,records' ||
      !Array.isArray(body.images) || !/^[a-f0-9]{40}$/.test(body.oid) || typeof body.oid !== 'string') throw invalid('发布参数错误');
  const {oid,images} = body;
  const records = validated(body.records);
  await owner(token);
  const current = await snapshot(token,oid);
  let media;
  try { media = await prepareMedia(records,current.files,images); }
  catch (error) { throw invalid(error.message); }
  if (JSON.stringify(current.records) === JSON.stringify(records)) return {oid,unchanged:true};
  const input = {
    branch:{repositoryNameWithOwner:repository,branchName:branch}, expectedHeadOid:oid,
    message:{headline:'更新导航网址与图片'},
    fileChanges:{additions:[{path:filename,contents:encode(records)},...media]},
  };
  const query = `mutation Publish($input: CreateCommitOnBranchInput!) {
    createCommitOnBranch(input:$input) { commit { oid } }
  }`;
  const response = await api(token,'/graphql',{query,variables:{input}});
  const id = response.data?.createCommitOnBranch?.commit?.oid;
  if (response.errors?.length || !id) {
    if ((await head(token)).sha !== oid) throw conflict();
    throw upstream();
  }
  return {oid:id,url:`https://github.com/${repository}/commit/${id}`};
}
