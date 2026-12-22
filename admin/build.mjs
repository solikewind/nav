import {cp, mkdir, rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
// 仅在此隔离目录组装静态资源，不打包 Worker、配置和测试服务。
await rm('.dist',{recursive:true,force:true});
await cp('site','.dist',{recursive:true});
await mkdir('.dist/js',{recursive:true});
await cp('../assets','.dist/assets',{recursive:true});
for (const name of ['catalog','editor','photos']) await cp(`../js/${name}.mjs`,`.dist/js/${name}.mjs`);
