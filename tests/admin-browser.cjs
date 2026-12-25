const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const {mkdir}=require('node:fs/promises');
const preview=require('./preview.cjs');
const shots=process.env.NAV_SHOTS;
async function shot(page,name){
  if(!shots)return;
  await mkdir(shots,{recursive:true});
  await page.screenshot({path:path.join(shots,`admin-${name}.png`),animations:'disabled'});
}
(async()=>{
  const {state,server,url}=await preview();
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
    const errors=[];
    const session=async(mobile=false)=>{
      const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1480,height:960},isMobile:mobile,hasTouch:mobile});
      page.setDefaultTimeout(4000);
      page.on('pageerror',e=>errors.push(e.message));
      page.on('dialog',dlg=>dlg.accept());
      await page.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
      return page;
    };
    const btn=(page,name)=>page.getByRole('button',{name,exact:true});
    const click=(page,name)=>btn(page,name).click();
    const saveSite=async page=>{
      await click(page,'保存到草稿');
      await page.locator('#editor [data-saved]').waitFor();
      assert.ok(await page.isVisible('#editor'),'保存后应继续打开同一编辑器');
      await click(page,'关闭编辑');
    };
    const noOverflow=async p=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll('dialog[open]')].every(d=>d.scrollWidth<=d.clientWidth+1)));
    const p=await session();
    await p.route('**/api/snapshot',r=>r.fulfill({status:401,json:{error:'请使用 GitHub 登录'}}),{times:1});
    const response=await p.goto(url);
    assert.equal(response.status(),200);
    assert.match(response.headers()['content-security-policy'],/default-src 'self'/);
    await p.getByRole('link',{name:'使用 GitHub 登录'}).waitFor();
    await shot(p,'login');
    await p.reload();
    await click(p,'未配图');
    assert.equal(await p.locator('.site').count(),16);
    await click(p,'全部网址');
    assert.equal(await p.locator('.site').count(),75);
    const history=p.getByRole('link',{name:'发布记录'});
    assert.equal(await history.count(),1,'管理页应提供清单提交历史入口');
    assert.equal(await history.getAttribute('href'),'https://github.com/solikewind/nav/commits/main/data/navigation.json');
    await shot(p,'desktop');
    await click(p,'添加网站');
    await p.getByLabel('网站地址').fill('https://example.org/');
    await p.getByLabel('网站地址').blur();
    await p.getByLabel('所属分类').selectOption({label:'游戏娱乐'});
    await click(p,'大图封面');
    await p.locator('#drop').evaluate(async el=>{
      const c=document.createElement('canvas');c.width=1080;c.height=720;
      const ctx=c.getContext('2d');const g=ctx.createLinearGradient(0,0,0,c.height);g.addColorStop(0,'#07a897');g.addColorStop(1,'#092e46');ctx.fillStyle=g;ctx.fillRect(0,0,c.width,c.height);
      const blob=await new Promise(r=>c.toBlob(r));const dt=new DataTransfer();dt.items.add(new File([blob],'sample.png',{type:'image/png'}));
      el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,clipboardData:dt}));
    });
    await click(p,'使用图片');
    await saveSite(p);
    await p.getByText('example.org',{exact:true}).first().waitFor();
    assert.equal(state.records.at(-1).sites.length,3);
    await p.reload();await p.getByText('example.org',{exact:true}).first().waitFor();
    await p.getByRole('searchbox').fill('游戏娱乐');
    await click(p,'编辑 example.org');await shot(p,'drawer');await noOverflow(p);await click(p,'取消');
    console.log('✓ 登录页、16 个未配图、75 张卡、桌面粘贴与刷新恢复草稿');
    const m=await session(true);await m.goto(url);
    await click(m,'添加网站');await m.getByLabel('网站地址').fill('https://m.example.org/');
    await m.getByLabel('网站名称').fill('手机条目');
    await m.getByLabel('所属分类').selectOption({label:'在线工具'});
    await m.locator('#pick').setInputFiles({name:'icon.png',mimeType:'image/png',buffer:await p.locator('.site img').first().screenshot()});
    await click(m,'使用图片');await m.locator('#crop').waitFor({state:'hidden'});await noOverflow(m);await shot(m,'mobile');
    await saveSite(m);await click(m,'发布更改');await click(m,'确认发布');
    await m.getByText(/已模拟发布/).first().waitFor();
    assert.match(state.records.find(g=>g.path.join('/')==='在线工具').sites.at(-1).icon,/^[0-9a-f]{64}\.webp$/);
    await click(p,'发布更改');await click(p,'确认发布');
    await p.getByRole('heading',{name:'有更新需要核对'}).waitFor();
    await click(p,'合并到草稿');
    await click(p,'发布更改');await click(p,'确认发布');await p.getByText(/已模拟发布/).first().waitFor();
    await m.reload();await m.getByText('example.org',{exact:true}).first().waitFor();
    await m.getByText('手机条目',{exact:true}).first().waitFor();
    assert.equal(state.records.flatMap(g=>g.sites).length,77);
    assert.match(state.records.at(-1).sites.at(-1).cover,/^[0-9a-f]{64}\.webp$/);
    await m.setViewportSize({width:320,height:680});await noOverflow(m);
    console.log('✓ 手机选图、模拟发布、双端冲突合并及刷新可见');
    await p.getByRole('searchbox').fill('');await click(p,'添加分类');
    await p.getByLabel('分类名称').fill('我的分类');await click(p,'保存分类');await p.locator('#category [data-saved]').waitFor();await click(p,'关闭分类编辑');
    await btn(p,'我的分类').waitFor();await click(p,'编辑分类 我的分类');await click(p,'删除分类');
    await btn(p,'我的分类').waitFor({state:'detached'});
    await click(p,'编辑分类 游戏娱乐');await click(p,'删除分类');
    await p.getByText(/请先移走网站/).waitFor();await click(p,'取消');
    await click(p,'编辑 example.org');await click(p,'删除网站');
    await btn(p,'编辑 example.org').waitFor({state:'detached'});
    await click(p,'撤销');await btn(p,'编辑 example.org').waitFor();
    assert.ok(await p.locator('#publish').isDisabled());
    console.log('✓ 仅空分类能删除、删除网站可撤销且不改变已发布图片');

    await click(p,'编辑 Steam');await click(p,'编辑封面');
    assert.match(await p.locator('#drop small').textContent(),/12 MiB/);
    await p.locator('#pick').setInputFiles({name:'large.png',mimeType:'image/png',buffer:Buffer.alloc(12*1024*1024+1)});
    await p.getByText(/原图请控制在 12 MiB/).waitFor();
    await p.locator('#drop').evaluate(async el=>{
      const c=document.createElement('canvas');c.width=480;c.height=270;
      const ctx=c.getContext('2d');ctx.fillStyle='#cf7834';ctx.fillRect(0,0,480,270);
      const dt=new DataTransfer();dt.items.add(new File([await new Promise(r=>c.toBlob(r))],'drag.png',{type:'image/png'}));
      el.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt}));
    });
    await click(p,'取消裁剪');assert.ok(await p.locator('#photo').isHidden());
    await click(p,'从图片库选');await p.locator('#gallery-items button').first().click();
    await click(p,'小图标');assert.match(await p.locator('#current').getAttribute('src'),/game\.svg$/);
    await click(p,'大图封面');assert.match(await p.locator('#current').getAttribute('src'),/\.webp$/);
    await saveSite(p);await click(p,'发布更改');
    await p.getByText(/本次新增 0 张图片/).waitFor();await click(p,'取消');await click(p,'撤销');
    console.log('✓ 12 MiB 限制、拖入取消、复用图片、切换样式不丢图');

    await click(p,'编辑 Steam');await click(p,'大图封面');
    await p.locator('#pick').setInputFiles({name:'unused.png',mimeType:'image/png',buffer:await p.locator('#style').screenshot()});
    await click(p,'使用图片');await click(p,'移除图片');await saveSite(p);
    await p.locator('#editor').waitFor({state:'hidden'});await p.locator('#pending').waitFor();
    await p.reload();await click(p,'图片库');
    assert.equal(await p.locator('.gallery.wide button').count(),1,'未引用的草稿图片不应在重新打开后留在图片库');
    await click(p,'全部网址');await click(p,'发布更改');
    await p.route('**/api/publish',r=>r.fulfill({json:{unchanged:true,oid:state.oid}}),{times:1});
    await click(p,'确认发布');
    await p.locator('#review .error:not(:empty)').waitFor();
    assert.ok(await p.locator('#pending').isVisible(),'未确认提交时必须保留修改');
    await p.route('**/api/publish',r=>r.abort(),{times:1});
    await click(p,'确认发布');await p.getByText(/未确认提交成功/).waitFor();
    await p.reload();await click(p,'发布更改');
    let calls=0;
    await p.route('**/api/publish',async r=>{
      calls++;
      await r.fetch(); // 请求已落地，仅丢失返回值。
      await r.abort();
    });
    await p.locator('#confirm').evaluate(b=>{b.click();b.click();});
    await p.getByText(/已重新核对/).waitFor();
    assert.equal(calls,1);
    assert.equal(state.records.at(-1).sites[2].layout,'cover');
    assert.equal(state.files.cover.length,1);
    assert.ok(await p.locator('#publish').isDisabled());
    console.log('✓ 清理未引用草稿图片、失联保留、回读核对成功、阻止重复提交');
    await click(p,'编辑 Steam');await p.getByLabel('网站描述').fill('电脑修改');await saveSite(p);
    await p.locator('#pending').waitFor();
    await m.reload();await click(m,'编辑 Steam');await m.getByLabel('网站描述').fill('手机修改');await saveSite(m);
    await click(m,'发布更改');await click(m,'确认发布');await m.getByText(/已模拟发布/).waitFor();
    await p.reload();await click(p,'合并到草稿');await p.getByText(/请为每个冲突分组/).waitFor();
    assert.equal(state.records.at(-1).sites[2].desc,'手机修改');
    await p.getByLabel('保留版本').selectOption('mine');await click(p,'合并到草稿');
    await p.getByText('电脑修改',{exact:true}).waitFor();
    assert.equal(state.records.at(-1).sites[2].desc,'手机修改','手动合并只是草稿，不能自动提交');
    await click(p,'丢弃草稿');await p.getByText('手机修改',{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    console.log('✓ 同组冲突必须手动选择，合并后仍不自动发布，可以放弃本机修改');

    const shared='https://example.org/';
    state.records=[{path:['资料'],sites:[{name:'甲',url:shared},{name:'乙',url:shared}]},
      {path:['其他'],sites:[{name:'丙',url:'https://example.com/'}]}];
    const d=await session();await d.goto(url);await click(d,'编辑 甲');await click(d,'删除网站');
    await btn(d,'编辑 甲').waitFor({state:'detached'});await click(d,'关闭编辑');
    await click(d,'收藏 丙');await btn(d,'取消收藏 丙').waitFor();
    for(const action of ['查看变化','发布更改']) {
      await click(d,action);
      assert.deepEqual(await d.locator('#diff > p.danger').allTextContents(),[`移除：甲 · ${shared}`]);
      if(action==='查看变化')await click(d,'取消');
    }
    await click(d,'确认发布');await d.getByText(/已模拟发布/).waitFor();
    assert.deepEqual(state.records[0].sites,[{name:'乙',url:shared}]);assert.deepEqual(errors,[]);
    console.log('✓ 同组重复网址删除一条时，查看变化和发布确认都显示移除项，模拟发布保留另一条');
  } finally { await browser?.close();server.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
