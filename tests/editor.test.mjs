import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildCatalog,searchGroups} from '../js/catalog.mjs';
import {normalize, categories, changeCategory, reorder, moveSite, difference} from '../js/editor.mjs';
const link={name:'Go',url:'https://go.dev/',icon:'go.svg',cover:'lake.webp'};
const root={path:['工具'],sites:[],layout:'cover'};
const sub={path:['工具','文档'],sites:[link,{...link,name:'API',layout:'icon'}]};
test('父级可后置，搜索保留继承样式，单站覆盖优先，空分类不参与公开搜索',()=>{
 const {groups}=buildCatalog([sub,root,{path:['工具','文档','子'],layout:'icon',sites:[{...link,cover:'../bug.webp'}]}]);
 assert.equal(groups.length,2);
 assert.equal(searchGroups(groups,'Go')[0].sites[0].layout,'cover');
 assert.deepEqual(groups[0].sites.map(x=>x.layout),['cover','icon']);
 assert.equal(groups[0].sites[0].cover,'lake.webp');
 assert.ok(!groups[1].sites[0].cover);
 assert.equal(groups[1].sites[0].layout,'icon');
});
test('完整保留旧数据；重路径按序合并，未知字段和错误输入阻止有损写回',async()=>{
 const old=JSON.parse(await readFile('data/navigation.json','utf8'));
 assert.deepEqual(normalize(old),old);
 assert.equal(normalize([sub,sub])[0].sites.length,4);
 for(const bad of [[root,{...root,layout:'icon'}],[{...root,extra:true}],...[{future:true},{url:'file:///tmp'},{icon:'../图.png'},{pin:0},{cover:7},{layout:'wrong'}].map(fields=>[{...sub,sites:[{...link,...fields}]}])]) assert.throws(()=>normalize(bad));
});
test('移动、重命名与排序操作覆盖整棵树，拒绝重名、超深、循环或误删',()=>{
 const list=normalize([sub,{path:['工具','文档','A/B'],sites:[]},{path:['工作'],sites:[]}]);
 assert.deepEqual(categories(list).map(x=>x.at(-1)),['工具','文档','A/B','工作']);
 for (const path of [null,['工作'],['工具','文档','新'],['工作','新']]) assert.throws(()=>changeCategory(list,['工具'],path));
 const renamed=changeCategory(list,['工具'],['开发'],'icon');
 assert.equal(renamed.find(r=>r.path.length===3).path[0],'开发');
 assert.equal(renamed.find(r=>r.path.length===1).layout,'icon');
 const moved=reorder(renamed,['工作'],['开发']);
 assert.equal(moved[0].path[0],'工作');
 assert.equal(moved.at(-1).path[0],'开发');
 const next=moveSite(list,sub.path,0,['工作'],0);
 assert.deepEqual(next.at(-1).sites,[link]);
 assert.equal(list[0].sites.length,2);
 assert.equal(difference(list,next).length,2);
 assert.equal(difference(list,normalize(list)).length,0);
});
