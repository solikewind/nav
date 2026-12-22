export const sizes = {
  icon: {folder:'icons', width:128, height:128, max:64 * 1024},
  cover: {folder:'covers', width:960, height:540, max:256 * 1024},
};
export const batchLimit = 1024 * 1024;

export async function imageName(bytes, ext) {
  const hash = await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,'0')).join('') + '.' + ext;
}

export function references(records, kind) {
  return new Set(records.flatMap(g=>g.sites.map(s=>s[kind])).filter(Boolean));
}
