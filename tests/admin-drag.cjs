// 触控事件走浏览器自己的手势识别；预览只使用本地清单和内存服务。
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const preview=require('./preview.cjs');
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
const names=p=>p.locator('.site strong').allTextContents();
const box=locator=>locator.boundingBox();
const pointer=async(p,locator)=>{
  const b=await box(locator);await p.mouse.move(b.x+b.width/2,b.y+b.height/2);await p.mouse.down();
};
const idle=p=>p.waitForFunction(()=>!document.querySelector('.drag-preview,.moving,.holding,.into,.sorting'));
async function shot(p,name) {
  if(!process.env.NAV_SHOTS)return;
  await p.evaluate(()=>Promise.all(document.getAnimations().map(a=>a.finished)));
  await p.screenshot({path:`${process.env.NAV_SHOTS}/${name}.png`});
}

(async()=>{
  const {url,server}=await preview();let browser;
  const errors=[];
  try {
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
    async function open(mobile=false) {
      const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:900},isMobile:mobile,hasTouch:mobile});
      page.setDefaultTimeout(3000);page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*',r=>r.request().url().startsWith(url)&&r.request().method()==='GET'?r.continue():r.abort());
      await page.goto(url);await page.locator('.site').first().waitFor();return page;
    }
    const p=await open(),rows=p.locator('.site'),go=(await names(p)).slice(0,3);
    const first=await box(rows.first()),third=await box(rows.nth(2));
    await pointer(p,rows.first().locator('.copy'));
    await p.locator('.site.moving').waitFor();
    const ghost=p.locator('.drag-preview');assert.ok((await ghost.innerText()).includes(go[0]));
    const before=await box(ghost);await p.mouse.move(third.x+65,third.y+third.height-6);
    await p.locator('.insert-after').waitFor();
    await p.waitForFunction(y=>Math.abs(document.querySelectorAll('.site')[1].getBoundingClientRect().top-y)<1,first.y);
    assert.ok((await box(ghost)).y>before.y+60,'浮层应跟随指针');
    assert.ok(Math.abs((await box(rows.first())).y-third.y)<1,'预留的空位在目标位置');
    assert.deepEqual((await names(p)).slice(0,3),go,'让位阶段不提交排序');
    await shot(p,'drag-list');
    await p.keyboard.press('Escape');await p.mouse.up();await idle(p);
    assert.ok(await p.isHidden('#pending') && await p.isHidden('#editor'));
    await pointer(p,rows.first().locator('.copy'));await ghost.waitFor();await p.mouse.up();await idle(p);
    assert.ok(await p.isHidden('#pending') && await p.isHidden('#editor'),'长按但未移位不提交、不打开表单');
    await pointer(p,rows.first().locator('.copy'));await p.keyboard.press('Escape');await p.mouse.up();await idle(p);
    assert.ok(await p.isHidden('#editor'),'长按识别期间按 Esc 也不应触发短按');
    await pointer(p,rows.first().locator('.copy'));await ghost.waitFor();
    await p.mouse.move(third.x+90,third.y+third.height-4);await p.mouse.up();
    await p.waitForFunction(name=>document.querySelector('.site strong').textContent===name,go[1]);
    assert.ok(await rows.first().evaluate(n=>n.getAnimations().length>0),'快速松手后其他行仍平滑让位');
    await idle(p);
    assert.deepEqual((await names(p)).slice(0,3),[go[1],go[2],go[0]]);
    assert.ok(await p.isHidden('#editor'),'长按拖动不应合成编辑点击');
    await btn(p,'撤销').click();await p.locator('#redo:enabled').waitFor();
    await pointer(p,rows.nth(2).locator('.grip'));
    await p.mouse.move(first.x+40,first.y+first.height/2);await p.mouse.up();await idle(p);
    assert.deepEqual((await names(p)).slice(0,3),[go[2],go[0],go[1]],'向上拖到首行中心即放在首位');
    await btn(p,'撤销').click();await p.locator('#redo:enabled').waitFor();
    await pointer(p,rows.first().locator('.favorite'));await p.waitForTimeout(380);
    assert.equal(await ghost.count(),0);await p.mouse.move(5,8);await p.mouse.up();
    await btn(p,'编辑 '+go[0]).click();await p.fill('#desc','拖拽不打断修改');
    await pointer(p,rows.first().locator('.grip'));assert.equal(await ghost.count(),1,'鼠标按住手柄立即拿起');
    const other=await box(rows.nth(3));await p.mouse.move(other.x+15,other.y+20);
    await ghost.getByText(/组内排序/).waitFor();
    const category=await box(btn(p,'游戏娱乐'));await p.mouse.move(category.x+15,category.y+15);
    await p.locator('.tree-item.into').waitFor();assert.match(await ghost.innerText(),/移入.*游戏娱乐/);
    assert.ok((await box(ghost)).x>category.x+category.width,'移入预览不挡住目标分类');
    await shot(p,'drag-folder');await p.mouse.move(4,4);await p.mouse.up();await idle(p);
    assert.ok(await p.isDisabled('#publish'));assert.deepEqual((await names(p)).slice(0,3),go);
    assert.equal(await p.inputValue('#desc'),'拖拽不打断修改');await p.close();
    console.log('✓ 按住主体、跟手让位、取消、落位、撤销、快捷按钮与编辑保护');

    const c=await open();await btn(c,'卡片视图').click();await btn(c,'常用收藏').click();
    const pins=await names(c),cards=c.locator('.site'),end=await box(cards.last());
    await pointer(c,cards.first().locator('.copy'));await c.locator('.drag-preview').waitFor();
    await c.mouse.move(end.x+16,end.y+24);await c.locator('.insert-after').waitFor();
    assert.ok(Math.abs((await box(cards.first())).x-end.x)<1,'跨行落到手指所在的卡片，不退回前一列');
    await shot(c,'drag-cards');await c.mouse.up();await idle(c);
    assert.deepEqual(await names(c),[...pins.slice(1),pins[0]]);
    await btn(c,'全部网址').click();assert.deepEqual((await names(c)).slice(0,3),go);
    await c.fill('#search',go[0]);await pointer(c,cards.first().locator('.copy'));await c.waitForTimeout(360);
    assert.equal(await c.locator('.drag-preview').count(),0);await c.mouse.move(5,5);await c.mouse.up();
    await c.fill('#search','');await btn(c,'展开 编程开发').click();
    const dest=await box(btn(c,'学习资源'));
    await pointer(c,btn(c,'编程开发'));await c.locator('.tree-item.moving').waitFor();
    await c.mouse.move(dest.x+20,dest.y+dest.height-5);await c.locator('.tree-item.insert-after').waitFor();
    const slot=await box(c.locator('.tree-item.moving'));
    await c.mouse.move(slot.x+38,slot.y+18);await c.mouse.up();await idle(c);
    assert.deepEqual((await c.locator('.tree-item .nav-text').allTextContents()).slice(0,3),['学习资源','编程开发','Go 语言']);
    assert.equal(await c.textContent('#title'),'全部网址');await c.close();
    console.log('✓ 多列卡片与收藏独立排序、筛选禁拖、分类长按带子树移动');

    const s=await open();await s.setViewportSize({width:1240,height:380});
    await pointer(s,s.locator('.site .grip').first());await s.mouse.move(410,372);
    await s.waitForFunction(()=>document.querySelector('.content').scrollTop>48);
    await s.keyboard.press('Escape');await s.mouse.up();await idle(s);
    assert.ok(await s.isHidden('#pending'));assert.deepEqual((await names(s)).slice(0,3),go);
    await s.close();console.log('✓ 靠近边缘自动滚动，取消后不改动草稿');

    const m=await open(true),touch=await m.context().newCDPSession(m);
    const send=(type,x,y)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y}]:[]});
    const body=await box(m.locator('.site .copy').first()),x=body.x+26,y=body.y+20;
    const target=await box(m.locator('.site').nth(2));
    await send('touchStart',x,y);await send('touchMove',x,y+3);await m.locator('.site.moving').waitFor();
    await send('touchMove',x,target.y+target.height-4);await m.locator('.insert-after').waitFor();
    assert.equal(await m.locator('.content').evaluate(el=>el.scrollTop),0);
    await shot(m,'drag-touch');await send('touchEnd');await idle(m);
    assert.deepEqual((await names(m)).slice(0,3),[go[1],go[2],go[0]]);assert.ok(await m.isHidden('#editor'));
    await m.emulateMedia({reducedMotion:'reduce'});
    await send('touchStart',x,y);await m.locator('.site.moving').waitFor();
    await send('touchMove',x,target.y+target.height-5);await m.locator('.insert-after').waitFor();
    assert.equal(await m.evaluate(()=>document.getAnimations().length),0);
    await send('touchCancel');await idle(m);assert.deepEqual((await names(m)).slice(0,3),[go[1],go[2],go[0]]);
    await btn(m,'打开分类目录').tap();await btn(m,'关闭分类目录').waitFor();
    const parent=await box(btn(m,'编程开发')),next=await box(btn(m,'学习资源'));
    await send('touchStart',parent.x+85,parent.y+15);await m.locator('.tree-item.moving').waitFor();
    await send('touchMove',next.x+10,next.y+30);await send('touchEnd');await idle(m);
    assert.equal(await m.locator('.tree-item .nav-text').first().innerText(),'学习资源');
    await btn(m,'关闭分类目录').tap();
    await send('touchStart',x,y+170);
    for(let i=1;i<=6;i++)await send('touchMove',x,y+170-i*22);
    await send('touchEnd');await m.waitForFunction(()=>document.querySelector('.content').scrollTop>40);
    assert.ok(await m.isHidden('#editor'));await idle(m);await m.close();
    console.log('✓ 触屏轻微偏移、长按排序、减少动态效果、触摸中断及原生滑动');
    assert.deepEqual(errors,[]);
  } finally {await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
