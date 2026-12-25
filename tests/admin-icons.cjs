const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const {mkdir,readFile}=require('node:fs/promises');
const preview=require('./preview.cjs');

(async()=>{
  const {state,server,url}=await preview();
  const raster=await readFile(path.join(__dirname,'fixtures/favicon.png'));
  const header=Buffer.from('00000100010040400000010020000000000016000000','hex');
  header.writeUInt32LE(raster.length,14);
  const ico={type:'image/x-icon',data:Buffer.concat([header,raster]).toString('base64')};
  const shots=process.env.NAV_SHOTS;
  if(shots)await mkdir(shots,{recursive:true});
  let browser;
  try {
    const initial=[{name:'有图标',url:'https://one.example.org/',icon:'book.svg'},
      {name:'有封面',url:'https://two.example.org/',cover:'sample.png'},
      {name:'甲 A',url:'https://one.example.org/a'}, {name:'甲 B',url:'https://one.example.org/b'},
      {name:'甲 C',url:'https://two.example.org/'}, {name:'甲 D',url:'https://none.example.org/'},
      {name:'乙',url:'https://other.example.org/'}];
    state.records=[{path:['资料'],sites:initial}];state.files.cover.push('sample.png');
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
    const errors=[],requests=[];let writes=0,slow=false;
    const session=async mobile=>{
      const p=await browser.newPage({viewport:mobile?{width:360,height:780}:{width:1440,height:920},isMobile:mobile,hasTouch:mobile});
      p.setDefaultTimeout(4000);
      p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
      await p.route('**/*',async r=>{
        const req=r.request();
        if(!req.url().startsWith(url)){errors.push('外部请求');return r.abort();}
        if(req.url().endsWith('/covers/sample.png'))return r.fulfill({body:raster,contentType:'image/png'});
        if(req.url().endsWith('/api/publish'))writes++;
        if(!req.url().endsWith('/api/favicon'))return r.continue();
        const body=req.postDataJSON();requests.push(body);
        assert.equal(req.headers()['x-csrf-token'],'preview');
        if(slow||body.hostname==='slow.example.org')await new Promise(resolve=>setTimeout(resolve,450));
        if(body.hostname==='none.example.org')return r.fulfill({status:404,json:{error:'未找到可用图标'}});
        if(body.hostname==='ico.example.org')return r.fulfill({json:ico});
        if(body.hostname==='bad.example.org')return r.fulfill({json:{type:'image/png',data:'SGVsbG8='}});
        return r.continue();
      });
      await p.goto(url);await p.locator('#workspace').waitFor();return p;
    };
    const click=(p,name)=>p.getByRole('button',{name,exact:true}).click();
    const shot=(p,name)=>shots&&p.screenshot({path:path.join(shots,`${name}.png`),animations:'disabled'});
    const checkWidth=async p=>assert.ok(await p.evaluate(()=>[document.documentElement, ...document.querySelectorAll('dialog[open],.content,.fields')].every(n=>n.scrollWidth<=n.clientWidth+1)));
    const p=await session(false);
    await click(p,'添加网站');await p.fill('#url','https://ico.example.org/private?q=hide#secret');
    await p.locator('#live-card img').waitFor();
    assert.deepEqual(requests,[{hostname:'ico.example.org'}]);
    await p.waitForFunction(()=>document.querySelector('#current').naturalWidth===128);
    assert.match(await p.locator('#current').getAttribute('src'),/^data:image\/webp;base64,/);
    await shot(p,'single');
    await p.fill('#url','https://bad.example.org/');
    await p.locator('#icon-status').filter({hasText:'手动'}).waitFor();
    assert.ok(await p.isHidden('#photo'),'换域名后清掉前一站的自动图标');
    await p.fill('#url','http://127.0.0.1:9000/');assert.ok(await p.isDisabled('#fetch-icon'));
    await p.fill('#url','https://slow.example.org/');
    await p.waitForRequest('**/api/favicon');
    await p.fill('#url','https://none.example.org/');
    await p.locator('#icon-status').filter({hasText:'手动'}).waitFor();
    assert.ok(await p.isHidden('#photo'),'旧请求不能覆盖新网址');
    await click(p,'保存到草稿');await p.locator('#editor [data-saved]').waitFor();
    await click(p,'关闭编辑');await click(p,'撤销');
    assert.equal(writes,0);console.log('✓ 新增网址自动获取 ICO、仅发送域名、换站防串图、失败仍可保存');

    const full=await p.evaluate(async()=>{
      const {fillMissing}=await import('/favicons.mjs');
      const snap=await (await fetch('/api/snapshot')).json();
      snap.photos=[{kind:'cover',size:1024*1024,name:'draft.webp'}];
      const result=await fillMissing(snap,[{path:['资料'],index:2}]);
      return [result.filled,result.overLimit,result.photos.length,result.records[0].sites[2].icon??''];
    });
    assert.deepEqual(full,[0,1,1,''],'本机已有图片达到发布上限时，不能继续添加新文件或残留引用');

    const fast=await session(false);
    await click(fast,'添加网站');await fast.fill('#url','https://slow.example.org/auto');
    await click(fast,'保存到草稿');await fast.locator('#editor [data-saved]').waitFor();
    assert.ok(await fast.isVisible('#photo'),'立即保存也应等待图标完成');
    await click(fast,'添加网站');await fast.fill('#url','https://slow.example.org/skip');
    await click(fast,'保存到草稿');await click(fast,'跳过图标并保存');
    await fast.locator('#editor [data-saved]').waitFor();await fast.waitForTimeout(550);
    assert.ok(await fast.isHidden('#photo'));await fast.close();
    console.log('✓ 粘贴后立即保存可带图标，也可以跳过等待只存网址');

    await click(p,'编辑 有图标');assert.ok(await p.isHidden('#fetch-icon'));
    await click(p,'编辑 甲 A');assert.ok(await p.isVisible('#fetch-icon'));
    slow=true;
    await Promise.all([p.waitForRequest('**/api/favicon'),click(p,'获取图标')]);
    await click(p,'从图片库选');await p.locator('#gallery-items [aria-label="book.svg"]').click();
    await p.waitForTimeout(550);assert.match(await p.locator('#current').getAttribute('src'),/book.svg$/);
    await click(p,'未配图');await p.locator('#editor').waitFor({state:'hidden'});
    await click(p,'编辑 甲 A');assert.match(await p.locator('#current').getAttribute('src'),/book.svg$/);
    assert.ok(await p.isDisabled('#fill-icons'),'表单有未保存输入时不能批处理');
    await click(p,'取消');
    await click(p,'编辑 甲 B');
    await Promise.all([p.waitForRequest('**/api/favicon'),click(p,'获取图标')]);
    await click(p,'下一条');await p.waitForTimeout(550);assert.ok(await p.isHidden('#photo'));
    slow=false;await click(p,'获取图标');await p.locator('#live-card img').waitFor();
    await click(p,'移除图片');assert.ok(await p.isHidden('#photo'));await click(p,'关闭编辑');
    console.log('✓ 已配图不覆盖、手动配图优先、切换条目忽略晚到请求、可移除');

    await p.fill('#search','甲');requests.length=0;slow=true;
    await p.click('#fill-icons');await p.locator('#icon-progress').waitFor();await shot(p,'progress');
    await p.click('#cancel-icons');await p.locator('#icon-progress').waitFor({state:'hidden'});
    await p.waitForTimeout(500);assert.equal(await p.locator('.site').count(),4);
    assert.ok(await p.isDisabled('#publish'));assert.equal(writes,0);
    slow=false;requests.length=0;
    await p.click('#fill-icons');await p.locator('#notice').filter({hasText:'已补齐 3'}).waitFor();
    assert.equal(await p.locator('.site').count(),1);
    assert.deepEqual(requests.map(x=>x.hostname).sort(),['none.example.org','one.example.org','two.example.org']);
    assert.equal(writes,0);assert.equal(state.records[0].sites[2].icon,undefined);
    await click(p,'撤销');await p.locator('.site').nth(3).waitFor();
    await click(p,'重做');await p.locator('.site').nth(1).waitFor({state:'detached'});
    await p.reload();await click(p,'未配图');assert.equal(await p.locator('.site').count(),2);
    await click(p,'发布更改');await p.getByText(/本次新增 1 张图片/).waitFor();assert.equal(writes,0);
    await click(p,'确认发布');await p.getByText(/已模拟发布/).waitFor();assert.equal(writes,1);
    const sites=state.records[0].sites;
    assert.deepEqual(sites.slice(0,2),initial.slice(0,2));assert.deepEqual(sites.slice(-2),initial.slice(-2));
    assert.match(sites[2].icon,/^[a-f0-9]{64}\.webp$/);assert.ok(sites.slice(2,5).every(s=>s.icon===sites[2].icon));
    console.log('✓ 批量可取消、按筛选去重、失败保留、整批撤销重做、刷新恢复、确认才模拟发布');

    const m=await session(true);await click(m,'打开分类目录');await click(m,'未配图');await checkWidth(m);await shot(m,'mobile-missing');
    await click(m,'编辑 乙');await click(m,'获取图标');await m.locator('#photo').waitFor();await checkWidth(m);await shot(m,'mobile-single');
    await click(m,'保存到草稿');await m.waitForFunction(()=>document.querySelector('#site-name').value==='甲 D');
    assert.equal(writes,1);assert.deepEqual(errors,[]);console.log('✓ 手机窄屏单条补图、保存后跳转下一条、浏览器无异常');
  } finally {await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
