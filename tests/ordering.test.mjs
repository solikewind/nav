import {test} from 'node:test';
import assert from 'node:assert/strict';
import {move,orderOf,pinned,siteRef,categoryRef,sortAt,relocate} from '../admin/site/ordering.mjs';

const a=['第一组'],b=['第二组'];
const item={name:'相同',url:'https://example.org/'};
const records=[{path:a,sites:[item,{...item,pin:3},{...item,pin:5}]},{path:b,sites:[{...item,pin:1}]}];
test('删除、撤销删除时修正其他网址的暂存坐标，不串到同名邻居',()=>{
  const first=siteRef(a,0),second=siteRef(a,1);
  assert.equal(relocate(first,first,null),null);
  assert.deepEqual(relocate(second,first,null),first);
  assert.deepEqual(relocate(first,null,first),second);
  assert.equal(relocate(null,null,first),null);
});
test('同名同网址时排序和跨组移动仍精确跟踪当前编辑对象',()=>{
  const active=siteRef(a,1);
  assert.deepEqual(move(records,active,siteRef(a,0),a,2).focus,siteRef(a,0));
  assert.deepEqual(move(records,active,siteRef(a,2),a,0).focus,siteRef(a,2));
  assert.deepEqual(move(records,active,siteRef(a,0),b).focus,siteRef(a,0));
  assert.deepEqual(move(records,active,siteRef(b,0),a,1).focus,siteRef(a,2));
  const next=move(records,active,active,b);
  assert.deepEqual(next.focus,siteRef(b,1));assert.equal(next.records[1].sites[1].pin,3);
  assert.equal(records[0].sites[1].pin,3);
});
test('收藏跨分组排序只改变 pin，不改变原始分组位置',()=>{
  const from=siteRef(a,2);
  assert.equal(orderOf(records,from,'pins').index,2);
  const next=sortAt(records,from,from,0,'pins');
  assert.deepEqual(next.focus,from);assert.deepEqual(pinned(next.records),[from,siteRef(b,0),siteRef(a,1)]);
  assert.equal(next.records[0].sites[0].pin,undefined);assert.equal(records[0].sites[2].pin,5);
  assert.equal(orderOf(records,siteRef(a,0),'pins').index,-1);
  assert.equal(orderOf(records,from,'filtered').disabled,true);
  assert.throws(()=>sortAt(records,from,from,0,'filtered'));
});
test('同级分类排序保留整棵子树，包括隐含上级',()=>{
  const groups=[{path:['a','子'],sites:[item]},{path:['a','另一个'],sites:[]},{path:['b'],sites:[]}];
  const ref=categoryRef(['a']);const next=sortAt(groups,ref,ref,1,'group');
  assert.deepEqual(next.records.map(g=>g.path),[['b'],['a','子'],['a','另一个']]);
  assert.deepEqual(next.focus,ref);assert.equal(orderOf(next.records,ref,'group').index,1);
});
test('目标子树不连续时，下移一步不跳过后面的同级分类',()=>{
  const groups=[['a'],['b','1'],['c'],['b','2']].map(path=>({path,sites:[]}));
  const ref=categoryRef(['a']);const next=sortAt(groups,ref,ref,1,'group');
  assert.deepEqual(next.records.map(g=>g.path),[['b','1'],['b','2'],['a'],['c']]);
});
