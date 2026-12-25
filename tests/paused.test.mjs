import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pausedForms} from '../admin/site/paused.mjs';
import {categoryRef,siteRef,move} from '../admin/site/ordering.mjs';
import {changeCategory,key} from '../js/editor.mjs';

const a=['一级','二级'],b=['其他'];
const item={name:'同名',url:'https://example.org/'};
function fixture() {
  const state={uid:'one',records:[{path:a,sites:[item,item,item]},{path:b,sites:[]}]};
  const data=new Map();
  const storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  const open=()=>pausedForms(state,storage);
  return {state,storage,open,cache:open()};
}

test('多条暂存按原位置跟随移动和反向操作；同名同网址也不串项',()=>{
  const {cache,state,open}=fixture();
  const first=siteRef(a,0),second=siteRef(a,1);
  cache.put({ref:first,patch:{desc:'甲'}});cache.put({ref:second,patch:{desc:'乙'}});
  const {records,movement}=move(state.records,null,first,b);
  state.records=records;cache.rebase({movement});
  assert.deepEqual(cache.latest,first);
  const copy=open();assert.equal(copy.take(first).patch.desc,'乙');
  assert.equal(copy.take(siteRef(b,0)).patch.desc,'甲');assert.equal(copy.count,0);
  state.records=move(records,null,siteRef(b,0),a,0).records;
  cache.rebase({movement},true);assert.equal(cache.take(second).patch.desc,'乙');
  assert.equal(cache.take(first).patch.desc,'甲');
});

test('改名、换网址并跨组移动后，撤销和重做都保留原条目及相邻重复项的暂存',()=>{
  const {state,cache,open}=fixture();
  const from=siteRef(a,1),before={records:state.records,focus:from};
  const {records,movement}=move(state.records,null,from,b);
  records[1].sites[0]={name:'改名',url:'https://example.org/new'};
  const step={before,after:{records,focus:movement.to},movement};
  state.records=records;
  cache.put({ref:movement.to,patch:{desc:'移走的条目'}});
  cache.put({ref:siteRef(a,1),patch:{desc:'相邻的条目'}});
  state.records=before.records;cache.rebase(step,true);
  assert.deepEqual(open().refs,[from,siteRef(a,2)]);
  state.records=records;cache.rebase(step);
  const restored=open();
  assert.equal(restored.take(movement.to).patch.desc,'移走的条目');
  assert.equal(restored.take(siteRef(a,1)).patch.desc,'相邻的条目');
});

test('重命名父级同步修正暂存的条目、目标分类和上级分类，新增网站只有一个入口',()=>{
  const {cache,state,open}=fixture();
  const rename={from:['一级'],to:['改名']};
  cache.put({ref:categoryRef(a),patch:{name:'子级'}});
  cache.put({ref:categoryRef(null),patch:{name:'新分类',parent:key(a)}});
  cache.put({ref:siteRef(b,-1),patch:{path:key(a),url:'https://new'}});
  state.records=changeCategory(state.records,rename.from,rename.to);cache.rebase({rename});
  const copy=open(),target=['改名','二级'];
  assert.equal(copy.take(categoryRef(target)).patch.name,'子级');
  assert.equal(copy.take(categoryRef(null)).patch.parent,key(target));
  assert.equal(copy.take(siteRef(null,-1)).patch.path,key(target));
  assert.equal(copy.count,0);
});

test('暂存按用户隔离，载入其他版本时不把输入套到同位置的新网址',()=>{
  const {state,cache,open}=fixture();
  cache.put({ref:siteRef(a,0),patch:{desc:'仅原站'}});
  state.uid='two';assert.equal(open().count,0);
  state.uid='one';assert.equal(open().count,1);
  state.records[0].sites[0]={name:'新条目',url:'https://other.example.org/'};
  assert.equal(open().count,0);
  cache.rebase();assert.equal(cache.count,0,'切换到其他版本不能像本机撤销一样沿用旧输入');
});

test('已保存的排序不受暂存空间不足影响，不按过期位置恢复输入',()=>{
  const {state,storage,cache,open}=fixture();
  const first=siteRef(a,0),second=siteRef(a,1);
  cache.put({ref:first,patch:{desc:'甲'}});cache.put({ref:second,patch:{desc:'乙'}});
  const {records,movement}=move(state.records,null,first,b);
  state.records=records;
  storage.setItem=()=>{throw Error('空间不足');};
  assert.doesNotThrow(()=>cache.rebase({movement}));
  assert.ok(cache.memoryOnly);assert.equal(open().count,0);
  assert.throws(()=>cache.put({ref:first,patch:{desc:'未写入'}}),/空间不足/);
  assert.equal(cache.take(first).patch.desc,'乙');
  assert.equal(cache.take(siteRef(b,0)).patch.desc,'甲');
  assert.equal(cache.memoryOnly,false);
});
