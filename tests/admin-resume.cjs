// 使用离线预览，检查暂存、恢复、明确放弃和模拟发布的边界。
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const preview=require('./preview.cjs');
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
const click=(p,name)=>btn(p,name).click();
const closed=p=>p.locator('.panel:visible').first().waitFor({state:'hidden'});
const blank=async p=>{await p.locator('.toolbar').click({position:{x:3,y:3}});await closed(p);};
const snap=async(p,name)=>process.env.NAV_SHOTS && p.screenshot({path:`${process.env.NAV_SHOTS}/${name}.png`,animations:'disabled'});

(async()=>{
  const {server,url,state}=await preview();let browser;
  const errors=[],prompts=[],writes=[];
  try {
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
    async function open(mobile=false) {
      const p=await browser.newPage({viewport:mobile?{width:360,height:800}:{width:1440,height:900},
        isMobile:mobile,hasTouch:mobile,reducedMotion:mobile?'reduce':'no-preference'});
      p.setDefaultTimeout(4000);p.on('pageerror',e=>errors.push(e.message));
      p.on('dialog',d=>{prompts.push(d.message());d.accept();});
      await p.route('**/*',r=>{
        if(!r.request().url().startsWith(url))return r.abort();
        if(r.request().url()===url+'api/publish')writes.push(r.request().postDataJSON());
        return r.continue();
      });
      await p.goto(url);await p.locator('#workspace').waitFor();return p;
    }
    const p=await open();
    await click(p,'添加网站');await blank(p);assert.ok(await p.isHidden('#resume'));
    await click(p,'添加网站');await p.fill('#url','https://notes.example.org/one');
    await p.fill('#site-name','还在整理');await p.fill('#desc','留着明天写');await p.check('#pin');
    await p.selectOption('#site-path',{label:'在线工具'});await p.locator('#photo').waitFor();
    const photo=await p.getAttribute('#current','src');assert.match(photo,/^data:image/);
    await click(p,'从图片库选');await p.keyboard.press('Escape');assert.ok(await p.isVisible('#editor'));
    await blank(p);await p.locator('#resume').waitFor();assert.ok(await p.isHidden('#pending'));
    await snap(p,'paused');await p.reload();await click(p,'游戏娱乐');await click(p,'添加网站');
    assert.equal(await p.inputValue('#url'),'https://notes.example.org/one');assert.equal(await p.inputValue('#desc'),'留着明天写');
    assert.ok(await p.isChecked('#pin'));assert.equal(await p.inputValue('#site-path'),JSON.stringify(['在线工具']));
    assert.equal(await p.getAttribute('#current','src'),photo);await snap(p,'resumed');
    await p.fill('#url','https://new.example.org/');assert.ok(await p.isHidden('#photo'));
    await click(p,'关闭编辑');await closed(p);await p.click('#resume');await p.locator('#photo').waitFor();
    assert.equal(await p.inputValue('#url'),'https://new.example.org/');
    await click(p,'取消');await closed(p);await click(p,'添加网站');assert.equal(await p.inputValue('#url'),'');
    assert.ok(await p.isHidden('#photo'));assert.equal(await p.inputValue('#site-path'),JSON.stringify(['游戏娱乐']));
    await click(p,'关闭编辑');await p.close();
    console.log('✓ 空白关闭、弹层隔离、跨分类及刷新恢复新网站和配图，取消清空且不产生发布草稿');

    const a=await open();await click(a,'编辑 Go Packages');await a.fill('#desc','第二个暂存');
    await click(a,'编辑 Go 官网');await a.fill('#desc','第一个暂存');await click(a,'收藏 Go Packages');
    await btn(a,'取消收藏 Go Packages').waitFor();assert.ok(await a.isVisible('#editor'));
    await click(a,'学习资源');await closed(a);await click(a,'全部网址');
    await a.locator('.site .grip').first().dragTo(a.locator('.site').nth(2),{targetPosition:{x:15,y:50}});
    await a.waitForFunction(()=>document.querySelector('.site strong').textContent==='Go Packages');
    await click(a,'编辑 Go 官网');assert.equal(await a.inputValue('#desc'),'第一个暂存');
    await click(a,'编辑 Go Packages');assert.equal(await a.inputValue('#desc'),'第二个暂存');assert.ok(await a.isChecked('#pin'));
    await click(a,'编辑分类 编程开发');assert.equal(await a.locator('.panel:visible').count(),1,'侧栏切换不叠加两个窗口');
    await a.fill('#category-name','开发工具');await blank(a);
    await a.click('#resume');assert.equal(await a.inputValue('#category-name'),'开发工具');await click(a,'保存分类');
    await a.locator('#category [data-saved]').waitFor();await click(a,'编辑 Go 官网');assert.equal(await a.inputValue('#desc'),'第一个暂存');
    await click(a,'关闭编辑');await closed(a);await click(a,'撤销');await btn(a,'编辑分类 编程开发').waitFor();
    await click(a,'编辑 Go Packages');assert.equal(await a.inputValue('#desc'),'第二个暂存');
    await click(a,'保存到草稿');await a.locator('#editor [data-saved]').waitFor();await click(a,'关闭编辑');await closed(a);
    await a.click('#resume');assert.equal(await a.inputValue('#desc'),'第一个暂存');await click(a,'取消');await closed(a);
    assert.ok(await a.isHidden('#resume'));await a.close();
    console.log('✓ 多条编辑互不覆盖，收藏不收起，拖动、分类改名和撤销后暂存仍对应原条目');

    for(const [mobile,field,value] of [[false,'#site-name','Go 官方网站'],[true,'#url','https://example.org/new']]) {
      const r=await open(mobile);await click(r,'编辑 Go 官网');
      const original=await r.inputValue(field);
      await r.fill(field,value);await click(r,'保存到草稿');await r.locator('#editor [data-saved]').waitFor();
      await r.fill('#desc','改完之后才填的说明');await click(r,'关闭编辑');await closed(r);
      await r.locator('#resume').waitFor();await click(r,'撤销');await r.locator('#redo:enabled').waitFor();
      assert.ok(await r.isVisible('#resume'),'撤销上一笔修改不应清除随后暂存的输入');
      await r.click('#resume');assert.equal(await r.inputValue(field),original);
      assert.equal(await r.inputValue('#desc'),'改完之后才填的说明');
      await click(r,'关闭编辑');await closed(r);await click(r,'重做');await r.locator('#redo:disabled').waitFor();
      await r.reload();await r.click('#resume');assert.equal(await r.inputValue(field),value);
      assert.equal(await r.inputValue('#desc'),'改完之后才填的说明');await r.close();
    }
    console.log('✓ 桌面改名、手机换网址后，撤销、重做和刷新保留后续暂存的说明');

    const m=await open(true);await click(m,'打开分类目录');await click(m,'添加分类');
    await m.fill('#category-name','稍后再建');await m.selectOption('#default-layout','cover');
    await click(m,'关闭分类编辑');await closed(m);await m.locator('#resume').waitFor();await snap(m,'mobile');
    await m.click('#resume');assert.equal(await m.inputValue('#category-name'),'稍后再建');
    assert.equal(await m.inputValue('#default-layout'),'cover');assert.equal(await m.locator('#category').evaluate(n=>n.getAnimations().length),0);
    await click(m,'取消');await click(m,'添加网站');await m.fill('#url','https://half');await m.reload();
    await click(m,'添加网站');assert.equal(await m.inputValue('#url'),'https://half');await m.close();
    console.log('✓ 手机分类暂存、减少动态效果、刷新后恢复未填完的网址');

    const f=await open();await click(f,'添加网站');await f.fill('#site-name','不能丢');
    await f.evaluate(()=>{Storage.prototype.setItem=()=>{throw Error('空间不足');};});
    await f.click('#title');assert.ok(await f.isVisible('#editor'));assert.equal(await f.inputValue('#site-name'),'不能丢');
    await f.locator('#editor .error').filter({hasText:'暂存'}).waitFor();await f.close();
    console.log('✓ 暂存受限时保留当前输入');

    const d=await open();await click(d,'添加分类');await d.fill('#category-name','临时分类');await click(d,'保存分类');
    await btn(d,'编辑分类 临时分类').waitFor();await click(d,'添加网站');await d.fill('#site-name','待归类');
    await d.selectOption('#site-path',{label:'临时分类'});await blank(d);
    await click(d,'撤销');await btn(d,'编辑分类 临时分类').waitFor({state:'hidden'});
    await d.click('#resume');assert.equal(await d.inputValue('#site-name'),'待归类');
    assert.equal(await d.inputValue('#site-path'),'');assert.ok(await d.locator('#site-path:invalid').count());
    await blank(d);await click(d,'添加网站');assert.equal(await d.inputValue('#site-path'),'');
    await d.selectOption('#site-path',{label:'在线工具'});assert.ok(await d.locator('#site-path:valid').count());await d.close();
    console.log('✓ 暂存目标分类被撤销时保留输入，须重新选择分类');

    const q=await open();await click(q,'添加网站');await q.fill('#url','https://unfinished.example.org/');
    await q.locator('#photo').waitFor();await blank(q);await click(q,'收藏 Go Packages');
    await click(q,'发布更改');assert.doesNotMatch(await q.innerText('#diff'),/unfinished/);
    await click(q,'确认发布');await q.getByText(/已模拟发布/).waitFor();assert.equal(writes.length,1);
    assert.deepEqual(writes[0].images,[]);assert.doesNotMatch(JSON.stringify(writes[0]),/unfinished/);
    assert.doesNotMatch(JSON.stringify(state.records),/unfinished/);await q.reload();await click(q,'添加网站');
    assert.equal(await q.inputValue('#url'),'https://unfinished.example.org/');await click(q,'保存到草稿');
    await q.locator('#editor [data-saved]').waitFor();await click(q,'关闭编辑');await closed(q);assert.ok(await q.isHidden('#resume'));
    await click(q,'添加网站');assert.equal(await q.inputValue('#url'),'');await q.close();
    assert.deepEqual(prompts,[]);assert.deepEqual(errors,[]);
    console.log('✓ 暂存内容和图片不参与模拟发布，显式保存后清除暂存；无意外弹窗或页面错误');
  } finally {await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
