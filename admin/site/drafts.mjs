import {key} from '../../js/editor.mjs';

// 只有事务完成才能显示“已保存”。不存登录信息或 CSRF 值。
export async function draftStore(uid) {
  const db = await new Promise((resolve,reject)=>{
    const req = indexedDB.open('goxny-drafts',1);
    req.onupgradeneeded = () => req.result.createObjectStore('drafts');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
  const id = `solikewind/nav:${uid}`;
  function run(mode,action) {
    return new Promise((resolve,reject)=>{
      const tx = db.transaction('drafts',mode);
      const request = action(tx.objectStore('drafts'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  }
  return {
    get:()=>run('readonly',s=>s.get(id)),
    save:data=>run('readwrite',s=>data?s.put(data,id):s.delete(id)),
  };
}

// 同一组有并发改动时必须人工选择。只有一侧变化的分组无需重录。
export function mergeDraft(base, mine, remote, preferMine=new Set(), localOrder) {
  const map = records => new Map(records.map(g=>[key(g.path),g]));
  const a=map(base), b=map(mine), c=map(remote), conflicts=[], records=[];
  // 只有一方调整过顺序时预选该方；双方都动过则优先 GitHub，可手动切换。
  const original=key([...a.keys()]);
  localOrder ??= key([...c.keys()])===original && key([...b.keys()])!==original;
  const order = localOrder ? [...b.keys(),...c.keys()] : [...c.keys(),...b.keys()];
  for (const id of new Set(order)) {
    const before=a.get(id), local=b.get(id), latest=c.get(id);
    const changed=key(local)!==key(before);
    const both=changed && key(latest)!==key(before) && key(local)!==key(latest);
    if (both) conflicts.push({id,before,local,latest});
    const group=changed && (!both || preferMine.has(id)) ? local : latest;
    if (group) records.push(group);
  }
  return {records,conflicts,localOrder};
}
