import {imageSize} from 'image-size';
import {sizes, batchLimit, imageName, references} from '../../js/photos.mjs';

export async function prepareMedia(records, files, images) {
  const needed = {};
  for (const kind of Object.keys(sizes)) {
    needed[kind] = references(records,kind);
    for (const existing of files[kind]) needed[kind].delete(existing);
  }
  let total = 0;
  const additions = [];
  for (const item of images) {
    if (!item || Object.keys(item).sort().join(',') !== 'data,kind' || !['icon','cover'].includes(item.kind) || typeof item.data !== 'string') throw Error('图片参数有误');
    const {kind,data} = item;
    const rule = sizes[kind];
    if (data.length > 4*Math.ceil(rule.max/3)) throw Error('图片过大');
    let bytes, info;
    try {
      const binary = atob(data);
      if (btoa(binary) !== data) throw Error();
      bytes = Uint8Array.from(binary, c=>c.charCodeAt(0));
      info = imageSize(bytes);
    } catch { throw Error('图片格式不正确'); }
    total += bytes.length;
    if (total > batchLimit || bytes.length > rule.max) throw Error('图片过大，请分批添加');
    if (info.width !== rule.width || info.height !== rule.height ||
        !['png','jpg','webp'].includes(info.type)) throw Error('图片类型或尺寸不符');
    const name = await imageName(bytes, info.type);
    // 只允许清单新引用且仓库中还没有的文件，路径完全在服务端生成。
    if (!needed[kind].delete(name)) throw Error('不能覆盖原图或上传未引用的图片');
    additions.push({path:`${rule.folder}/${name}`, contents:data});
  }
  if (needed.icon.size || needed.cover.size) throw Error('清单引用了缺失的图片，请重新选择');
  return additions;
}
