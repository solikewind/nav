export const sizes = {
  icon: {folder:'icons', width:128, height:128, max:64 * 1024},
  cover: {folder:'covers', width:960, height:540, max:256 * 1024},
};
export const batchLimit = 1024 * 1024;

// 只接收 URL 解析后的 ASCII 域名，排除 IP、单段主机名、特殊用途后缀、端口和路径。
export function isIconHost(host) {
  if(typeof host!=='string'||host.length>253) return false;
  const labels=host.split('.'),tld=labels.at(-1);
  return labels.length>=2 && labels.every(s=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)) &&
    /^(?:[a-z]{2,63}|xn--.+)$/.test(tld) &&
    !['localhost','localdomain','local','lan','home','corp','internal','intranet','private','onion','arpa','alt','example','invalid','test'].includes(tld);
}

export async function imageName(bytes, ext) {
  const hash = await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,'0')).join('') + '.' + ext;
}

export function references(records, kind) {
  return new Set(records.flatMap(g=>g.sites.map(s=>s[kind])).filter(Boolean));
}
