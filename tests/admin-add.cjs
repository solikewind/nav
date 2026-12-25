// 本机浏览器验证：读标题、连续录入及分类选择。所有站外请求都拦截，发布接口不得调用。
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const preview=require('./preview.cjs');
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
const click=(p,name)=>btn(p,name).click();
const paste=(p,text)=>p.evaluate(text=>{
  const data=new DataTransfer();data.setData('text/plain',text);
  return !document.activeElement.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
},text);
const snap=async(p,name)=>process.env.NAV_SHOTS&&p.screenshot({path:`${process.env.NAV_SHOTS}/${name}.png`,animations:'disabled'});
const value=(p,selector,expected)=>p.waitForFunction(([s,v])=>document.querySelector(s).value===v,[selector,expected]);
const closed=p=>p.locator('#editor').waitFor({state:'hidden'});
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const width=p=>p.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],dialog[open] .fields,dialog[open] footer')].every(n=>n.scrollWidth<=n.clientWidth+1));

(async()=>{
  const {server,url}=await preview();let browser;
  const errors=[],titles=[],icons=[];
  try {
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
    async function open(mobile=false) {
      const p=await browser.newPage({viewport:mobile?{width:320,height:700}:{width:1440,height:930},hasTouch:mobile,isMobile:mobile});
      p.setDefaultTimeout(4200);
      p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>{errors.push(d.message());d.dismiss();});
      await p.route('**/*',async r=>{
        const req=r.request();
        if(!req.url().startsWith(url)||req.url().endsWith('/api/publish')){errors.push(req.url());return r.abort();}
        if(req.url().endsWith('/api/favicon'))icons.push(req.postDataJSON());
        if(!req.url().endsWith('/api/title'))return r.continue();
        const input=req.postDataJSON();titles.push(input);assert.equal(req.headers()['x-csrf-token'],'preview');
        const {hostname,pathname}=input;
        if(pathname==='/slow')await delay(850);
        if(pathname.endsWith('/none'))return r.fulfill({status:404,json:{error:'未获取'}});
        const title=hostname==='github.com'?'GitHub - yuin/goldmark: Markdown parser · GitHub':`网页 ${pathname}`;
        return r.fulfill({json:{title}});
      });
      await p.goto(url);await p.locator('#workspace').waitFor();return p;
    }
    const p=await open();
    for(const text of ['笔记','ftp://notes.example.org/','https://a.example.org/\nhttps://b.example.org/','https://user:pass@example.org/'])assert.equal(await paste(p,text),false);
    await p.focus('#search');assert.equal(await paste(p,'https://notes.example.org/'),false);assert.ok(await p.isHidden('#editor'));
    await click(p,'在线工具');await p.click('#title');
    const original='https://notes.example.org/guide?q=hello#section';
    assert.equal(await paste(p,` ${original} `),true);await value(p,'#site-name','网页 /guide');
    assert.equal(await p.inputValue('#url'),original);assert.equal(await p.inputValue('#site-path'),'["在线工具"]');
    await p.locator('#photo').waitFor();assert.deepEqual(titles,[{hostname:'notes.example.org',pathname:'/guide'}]);
    assert.deepEqual(icons,[{hostname:'notes.example.org'}]);
    await p.fill('#url','https://notes.example.org/another?ignore=1');await value(p,'#site-name','网页 /another');
    await p.fill('#url','https://notes.example.org/another#fragment');await p.waitForTimeout(550);
    assert.equal(titles.length,2);assert.equal(icons.length,1);
    await p.click('#title');await closed(p);await paste(p,'https://www.example.org/different');
    await p.locator('#editor').waitFor();assert.equal(await p.inputValue('#url'),'https://notes.example.org/another#fragment');
    assert.equal(await p.inputValue('#site-name'),'网页 /another');assert.match(await p.innerText('#editor'),/未替换/);
    await p.fill('#url',original);await value(p,'#site-name','网页 /guide');
    console.log('✓ 粘贴单个 HTTP(S) 网址，不抢输入框或已有暂存；只按域名和路径取标题，同域换页正确更新');

    await click(p,'查找分类');await p.locator('#path-search').waitFor();
    const dialog=p.locator('#path-dialog');
    await click(dialog,'展开 编程开发');await click(dialog,'展开 编程开发 › Go 语言');
    await click(dialog,'选择 编程开发 › Go 语言 › 开源项目');
    const group='["编程开发","Go 语言","开源项目"]';assert.equal(await p.inputValue('#site-path'),group);
    await p.check('#pin');await p.fill('#desc','第一篇');await click(p,'大图封面');await snap(p,'add-form');
    await click(p,'保存并继续添加');await value(p,'#url','');await p.locator('#url:focus').waitFor();
    assert.equal(await p.inputValue('#site-path'),group);assert.equal(await p.inputValue('#site-name'),'');
    assert.equal(await p.inputValue('#desc'),'');assert.ok(!await p.isChecked('#pin'));assert.ok(await p.isHidden('#photo'));
    assert.equal(await p.getAttribute('[data-layout=""]','aria-pressed'),'true');await p.locator('#pending').waitFor();
    await click(p,'查找分类');await p.locator('#path-recent button').first().waitFor();await snap(p,'tree');
    await p.fill('#path-search','找不到的分类');assert.match(await dialog.innerText(),/没有匹配/);
    await p.fill('#path-search','go 语言 规范');await p.press('#path-search','Enter');
    assert.equal(await p.inputValue('#site-path'),'["编程开发","Go 语言","规范与手册"]');
    await p.fill('#url','https://github.com/yuin/goldmark');await click(p,'保存到草稿');await p.locator('#editor [data-saved]').waitFor();
    assert.equal(await p.inputValue('#site-name'),'goldmark');assert.ok(await p.isHidden('#save-next'));
    await click(p,'关闭编辑');await closed(p);await p.reload();await click(p,'添加网站');await click(p,'查找分类');
    assert.deepEqual(await p.locator('#path-recent button').allTextContents(),['规范与手册','开源项目']);
    await p.locator('#path-recent button').last().click();assert.equal(await p.inputValue('#site-path'),group);
    await click(p,'取消');await closed(p);await click(p,'查看变化');assert.match(await p.innerText('#diff'),/guide\?q=hello#section/);
    await p.close();console.log('✓ 三级分类展开、搜索回车、最近使用，连续保存清空其他字段；立即保存也取到项目名，原网址不变');

    const r=await open();await click(r,'添加网站');
    const slow=()=>Promise.all([r.waitForRequest('**/api/title'),r.fill('#url','https://notes.example.org/slow')]);
    await slow();await r.fill('#url','https://notes.example.org/now');await value(r,'#site-name','网页 /now');await r.waitForTimeout(500);
    assert.equal(await r.inputValue('#site-name'),'网页 /now');
    await slow();await r.fill('#site-name','我自己的名称');await r.waitForTimeout(900);await r.fill('#url','https://docs.example.org/change');
    await r.waitForTimeout(600);assert.equal(await r.inputValue('#site-name'),'我自己的名称');
    await click(r,'取消');await closed(r);await click(r,'添加网站');await r.fill('#url','https://notes.example.org/none');
    await click(r,'保存并继续添加');await value(r,'#url','');await btn(r,'编辑 notes.example.org').waitFor();
    await r.fill('#url','https://notes.example.org/after');await r.keyboard.press('Escape');await closed(r);
    await click(r,'继续填写');await value(r,'#site-name','网页 /after');
    await r.fill('#url','https://github.com/yuin/none');await value(r,'#site-name','none');
    assert.equal(await r.innerText('#title-status'),'从网址识别');
    await r.keyboard.press('Escape');await closed(r);await click(r,'继续填写');
    assert.equal(await r.innerText('#title-status'),'从网址识别');
    await r.fill('#url','https://github.com/yuin/none/issues/none');await r.waitForResponse('**/api/title');
    assert.equal(await r.inputValue('#site-name'),'');
    await slow();await click(r,'编辑 Go 官网');await r.waitForTimeout(930);assert.equal(await r.inputValue('#site-name'),'Go 官网');
    await r.close();console.log('✓ 过期标题不串到新网址、手写名或已有条目；读取失败可回退域名，暂存后继续读取');

    const f=await open();await click(f,'添加网站');await f.fill('#url','https://notes.example.org/slow');
    await click(f,'保存并继续添加');await click(f,'跳过标题并保存');await value(f,'#url','');await f.waitForTimeout(900);
    assert.equal(await f.inputValue('#site-name'),'');await btn(f,'编辑 notes.example.org').waitFor();
    await f.fill('#url','https://notes.example.org/later');await f.fill('#site-name','不丢这条');
    await f.evaluate(()=>{IDBObjectStore.prototype.put=()=>{throw Error('空间不足');};});
    await click(f,'保存并继续添加');await f.locator('#editor .error').filter({hasText:'草稿未保存'}).waitFor();
    assert.equal(await f.inputValue('#site-name'),'不丢这条');assert.equal(await f.inputValue('#url'),'https://notes.example.org/later');
    await f.close();console.log('✓ 跳过取标题不会影响下一条，连续添加写入失败时原表单不清空');

    const m=await open(true);await click(m,'添加网站');await m.fill('#url','https://notes.example.org/guide');
    await click(m,'查找分类');await m.fill('#path-search','工具');await snap(m,'mobile-paths');assert.ok(await width(m));
    await m.keyboard.press('Escape');assert.ok(await m.isVisible('#editor'));assert.equal(await m.inputValue('#url'),'https://notes.example.org/guide');
    await click(m,'查找分类');await m.fill('#path-search','AI');await click(m.locator('#path-dialog'),'选择 在线工具 › AI 助手');
    await value(m,'#site-name','网页 /guide');assert.ok(await width(m));await snap(m,'mobile-form');
    await click(m,'保存并继续添加');await value(m,'#url','');assert.ok(await width(m));assert.equal(await m.inputValue('#site-path'),'["在线工具","AI 助手"]');
    await m.close();assert.deepEqual(errors,[]);console.log('✓ 320px 手机分类搜索、弹层独立关闭、连续添加，不溢出，不自动发布');
  } finally {await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
