import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildCatalog,searchGroups} from '../js/catalog.mjs';
import {normalize, categories, changeCategory, reorder, moveSite, difference} from '../js/editor.mjs';
import {siteChanges} from '../admin/site/publish.mjs';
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

test('同网址先匹配未变和同名条目，再区分改名、移除及新增',()=>{
  const a={...link,name:'甲'},b={...link,name:'乙'},changed={...b,desc:'补充说明'};
  assert.deepEqual(siteChanges([a,b],[b]),{updates:[],removed:[a]});
  assert.deepEqual(siteChanges([a,b],[changed]),{updates:[{action:'修改',site:changed}],removed:[a]});
  assert.deepEqual(siteChanges([b],[a,b]),{updates:[{action:'新增',site:a}],removed:[]});
  assert.deepEqual(siteChanges([b],[a]),{updates:[{action:'修改',site:a}],removed:[]});
});

test('完全相同的重复收藏按份数核对，仅换序不产生增删摘要',()=>{
  const copy={...link},other={...link,name:'文档'};
  assert.deepEqual(siteChanges([link,copy],[link]),{updates:[],removed:[copy]});
  assert.deepEqual(siteChanges([link],[link,copy]),{updates:[{action:'新增',site:copy}],removed:[]});
  assert.deepEqual(siteChanges([link,copy,other],[other,link,copy]),{updates:[],removed:[]});
});

test('同组双端编辑需选择，跨组独立修改按远端排序合并',async()=>{
 const {mergeDraft}=await import('../admin/site/drafts.mjs');
 const first=[root,sub];
 const mine=[{...root,sites:[link]},{...sub,sites:[]}];
 const other=[sub,{...root,sites:[{...link,name:'另一个'}]}];
 const check=mergeDraft(first,mine,other);
 assert.equal(check.conflicts.length,1);
 assert.deepEqual(check.records[0].sites,[]);
 assert.equal(check.records[1].sites[0].name,'另一个');
 const chosen=mergeDraft(first,mine,other,new Set([JSON.stringify(root.path)]));
 assert.equal(chosen.records[1].sites[0].name,'Go');
});

test('有网站或子分类时不能删除，删除空叶子仍保留其隐式上级',()=>{
 const leaf={path:['工具','文档','空目录'],sites:[]};
 assert.throws(()=>changeCategory([sub],sub.path,null),/请先移走/);
 assert.throws(()=>changeCategory([leaf],sub.path,null),/请先移走/);
 const groups=changeCategory([leaf],leaf.path,null);
 assert.deepEqual(groups,[{path:sub.path,sites:[]}]);
 assert.deepEqual(changeCategory([root],root.path,null),[]);
});

test('删除与修改同组产生冲突，明确选本机后才删除；两侧删除不复活分组',async()=>{
 const {mergeDraft}=await import('../admin/site/drafts.mjs');
 const edited={...sub,sites:[link]};
 const result=mergeDraft([root,sub],[root],[root,edited]);
 assert.equal(result.conflicts.length,1);
 assert.deepEqual(result.records,[root,edited]);
 const chosen=new Set([JSON.stringify(sub.path)]);
 assert.deepEqual(mergeDraft([root,sub],[root],[root,edited],chosen).records,[root]);
 assert.deepEqual(mergeDraft([sub],[],[]),{records:[],conflicts:[],localOrder:false});
});

test('只有本机重排时保留该顺序，不因远端更新了描述而丢失排序',async()=>{
 const {mergeDraft}=await import('../admin/site/drafts.mjs');
 const one={path:['一'],sites:[link]}, two={path:['二'],sites:[]},three={path:['三'],sites:[]};
 const edited={...one,sites:[{...link,desc:'手机修改'}]};
 const base=[one,two,three], mine=[two,one,three];
 const result=mergeDraft(base,mine,[edited,two,three]);
 assert.deepEqual(result.records,[two,edited,three]);
 assert.equal(result.localOrder,true);
 assert.deepEqual(mergeDraft(base,mine,[edited,two,three],new Set(),false).records,[edited,two,three]);
 assert.deepEqual(mergeDraft(base,mine,[three,two,edited]).records,[three,two,edited]);
});

test('新建子分类、跨父级移动后，分组清单和分类树顺序保持一致',()=>{
  const records=[['甲','原有'],['乙','目录','子'],['丙']].map(path=>({path,sites:[]}));
  const added=changeCategory(records,null,['甲','新增']);
  assert.deepEqual(added.map(g=>g.path),[['甲','原有'],['甲','新增'],['乙','目录','子'],['丙']]);
  const moved=changeCategory(added,['乙','目录'],['甲','目录']);
  assert.deepEqual(moved.map(g=>g.path),[['甲','原有'],['甲','新增'],['甲','目录'],['甲','目录','子'],['乙'],['丙']]);
});
