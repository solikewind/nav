// 可选的浏览器回归测试。只监听本机临时端口，绝不改写清单。
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFile, mkdir } = require('node:fs/promises');
const path = require('node:path');
const { once } = require('node:events');

const mime = { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml' };
const root = path.resolve(__dirname, '..');
const server = createServer(async (req, res) => {
  try {
    const file = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).slice('/nav/'.length) || 'index.html';
    if (!req.url.startsWith('/nav/') || file.includes('..') || file.startsWith('.')) throw Error('bad path');
    const content = await readFile(path.join(root, file));
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream' });
    res.end(content);
  } catch {
    res.writeHead(404).end();
  }
});

const shots = process.env.NAV_SHOTS;
async function screenshot(page, name) {
  if (!shots) return;
  await mkdir(shots, {recursive: true});
  await page.evaluate(() => Promise.all([...document.images].map(img => img.decode())));
  await page.screenshot({path: path.join(shots, name + '.png'), animations: 'disabled'});
}

async function check(browser, url) {
  const errors = [];
  const page = await browser.newPage({viewport:{width:1440, height:936}, colorScheme:'light', reducedMotion:'reduce'});
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', request => { if (!request.url().startsWith(url)) errors.push(request.url()); });
  page.setDefaultTimeout(3600);
  const button = name => page.getByRole('button', {name, exact:true});
  const search = page.getByRole('combobox');
  const bing = button('用 Bing 搜索');
  const options = page.getByRole('option');
  const list = page.getByRole('listbox');
  const cards = page.locator('.card');
  const pins = page.locator('.shortcut');
  const bingRequests = [];
  // 连新标签的第一次请求也在本地拦截，不把测试词发到公网。
  await page.context().route('https://www.bing.com/**', route => {
    bingRequests.push(route.request());
    return route.fulfill({contentType:'text/plain', body:'Bing test'});
  });
  const noOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const json = JSON.parse(await readFile(path.join(root, 'data/navigation.json'), 'utf8'));
  const sites = json.flatMap(group => group.sites);
  const response = await page.goto(url);
  assert.equal(response.status(), 200, '子路径入口必须存在');
  await page.locator('#results[aria-busy="false"]').waitFor();
  assert.equal(await cards.count(), sites.length);
  assert.deepEqual(await pins.allTextContents(), sites.filter(s => s.pin).sort((a,b) => a.pin - b.pin).map(s => s.name));
  assert.ok(await cards.evaluateAll(links => links.every(a => a.target === '_blank' && a.relList.contains('noopener'))));
  assert.equal(await button('站内').count(), 0, '不再切换搜索模式');
  assert.equal((await bing.innerText()).trim(), 'Bing');
  assert.ok(await bing.isDisabled());
  assert.equal(await search.getAttribute('aria-expanded'), 'false');
  await noOverflow();
  await screenshot(page, 'desktop');
  if (shots && sites.length) {
    await search.fill('git');
    await screenshot(page, 'search');
    await search.press('ArrowDown');
    await screenshot(page, 'search-selected');
    await button('清除输入').click();
  }
  if (sites.length) {
    const external = await cards.first().getAttribute('href');
    await page.context().route(external, route => route.fulfill({contentType:'text/plain',body:'local link target'}));
    const newTab = page.waitForEvent('popup');
    await cards.first().focus();
    await page.keyboard.press('Enter');
    const popup = await newTab;
    assert.equal(popup.url(), external);
    await popup.close();
    assert.equal(page.url(), url);
  }
  assert.equal(await page.locator('.card img').count(), sites.filter(s => s.icon).length);
  await button('切换到深色模式').click();
  await page.reload();
  await page.locator('#results[aria-busy="false"]').waitFor();
  await button('切换到浅色模式').waitFor();
  await screenshot(page, 'dark');
  if (shots && sites.length) {
    await search.fill('Go');
    await screenshot(page, 'search-dark');
    await button('清除输入').click();
  }
  await button('切换到浅色模式').click();
  for (const [width, columns] of [[1440,3],[1024,2],[768,2],[390,1],[320,1]]) {
    await page.setViewportSize({width, height:936});
    await noOverflow();
    const header = await page.locator('.hero').boundingBox();
    assert.ok(header.height <= (width > 900 ? 96 : 112), `${width}px 下的搜索区应紧凑`);
    const input = await search.boundingBox();
    const submit = await bing.boundingBox();
    assert.ok(input.width >= 100 && input.x + input.width <= submit.x && submit.y < input.y + input.height && submit.y + submit.height > input.y);
    if (sites.length) assert.equal(await page.locator('.cards').first().evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), columns);
    if (width === 390 && shots) {
      await screenshot(page, 'mobile');
      await search.fill('git');
      await screenshot(page, 'search-mobile');
      await button('清除输入').click();
    }
  }
  console.log('✓ /nav/ 实际清单、外链、主题、5 种屏宽');

  const fixture = [
    {path:['开发','Go','开源项目'], sites:[{name:'goldmark',url:'https://github.com/yuin/goldmark',desc:'Markdown 解析器',pin:1,icon:'github.svg'}]},
    {path:['开发','工具'], sites:[{name:'纯文字',url:'https://example.org/'}]},
    {path:['游戏'], sites:[{name:'HLTV',url:'https://www.hltv.org/'}]},
  ];
  let body = JSON.stringify(fixture);
  const respond = route => route.fulfill({contentType:'application/json',body});
  await page.route('**/data/navigation.json', respond);
  await page.reload();
  await cards.first().waitFor();
  await search.fill('goldmark');
  await button('打开分类目录').click();
  await page.keyboard.press('Escape');
  assert.equal(await search.inputValue(), 'goldmark');
  await page.locator('dialog').waitFor({state:'hidden'});
  await button('打开分类目录').click();
  await screenshot(page, 'drawer');
  await button('收起开发').click();
  assert.equal(await button('Go').count(), 0);
  await button('展开开发').click();
  await button('开源项目').click();
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.ok(await page.locator('main :focus').textContent().then(t => t.includes('开源项目')));
  await page.setViewportSize({width:1440,height:936});
  await button('全部网址').click();
  await page.keyboard.press('/');
  await page.keyboard.type('goldmark');
  assert.equal(await search.inputValue(), 'goldmark');
  assert.equal(await cards.count(), 1);
  assert.equal(await pins.count(), 0);
  assert.equal(await search.getAttribute('aria-expanded'), 'true');
  assert.equal(await options.count(), 1, '不重复列出置顶、Bing 或搜索词');
  assert.equal(await options.locator('img').getAttribute('src'), './icons/github.svg');
  assert.match(await options.innerText(), /github\.com/);
  assert.doesNotMatch(await list.innerText(), /Bing/i);
  await search.fill('  GITHUB.COM ');
  assert.equal(await cards.count(), 1);
  await search.fill('开发');
  assert.equal(await cards.count(), 2);
  assert.equal(await options.count(), 2);
  await search.press('ArrowDown');
  assert.equal(await search.getAttribute('aria-activedescendant'), await options.first().getAttribute('id'));
  await search.press('ArrowDown');
  assert.equal(await options.last().getAttribute('aria-selected'), 'true');
  await search.press('ArrowUp');
  assert.equal(await options.first().getAttribute('aria-selected'), 'true');
  await search.dispatchEvent('keydown', { key:'ArrowDown', isComposing:true });
  assert.equal(await options.first().getAttribute('aria-selected'), 'true', '中文输入法选词时不切换网站');
  await search.press('ArrowUp');
  assert.equal(await options.last().getAttribute('aria-selected'), 'true', '越过首项时仍选中站点，避免回车误搜 Bing');
  await search.press('ArrowDown');
  assert.equal(await options.first().getAttribute('aria-selected'), 'true');
  await search.fill('Markdown');
  assert.equal(await search.getAttribute('aria-activedescendant'), null);
  assert.equal(await cards.count(), 1);
  await search.fill('找不到');
  assert.ok(await list.isHidden());
  assert.ok(await bing.isEnabled());
  await button('清空搜索').click();
  assert.equal(await cards.count(), 3);
  await search.fill('hl');
  await page.keyboard.press('Escape');
  assert.equal(await search.inputValue(), 'hl');
  assert.ok(await list.isHidden());
  assert.equal(await cards.count(), 1);
  await page.keyboard.press('Escape');
  assert.equal(await search.inputValue(), '');
  await search.fill('hl');
  await button('Go').click();
  assert.equal(await search.inputValue(), '');
  assert.equal(await cards.count(), 3);
  console.log('✓ 目录收起、展开、定位、手机弹层、键盘、跨字段搜索');

  const firstURL = fixture[0].sites[0].url;
  async function openSite(client, activate) {
    await client.context().route(firstURL, route => route.fulfill({contentType:'text/plain',body:'site'}));
    const opened = client.waitForEvent('popup');
    await activate();
    const popup = await opened;
    assert.equal(popup.url(), firstURL);
    assert.equal(await popup.evaluate(() => window.opener), null);
    await popup.close();
    assert.ok(await client.getByRole('listbox').isHidden());
  }
  await search.fill('开发');
  await search.press('ArrowDown');
  await openSite(page, () => search.press('Enter'));
  assert.equal(await search.inputValue(), '开发');
  await search.click();
  await openSite(page, () => options.first().locator('img').click());
  await search.fill('goldmark');
  await search.press('Tab');
  assert.ok(await list.isHidden());
  assert.equal(await cards.count(), 1);
  await search.fill('   ');
  await search.press('Enter');
  assert.ok(await bing.isDisabled());
  assert.equal(await cards.count(), 3);
  assert.ok(await list.isHidden());
  assert.equal(bingRequests.length, 0, '输入、网站直达和空白提交不发出 Bing 请求');
  const term = 'Go 语言 C++ & #文档? 100%';
  for (const [width, text, enter] of [[1440, 'goldmark', true], [320, term, false], [320, '开发', false]]) {
    await page.setViewportSize({width, height:936});
    await search.fill(`  ${text}  `);
    if (text === '开发') await search.press('ArrowDown');
    assert.equal(await cards.count(), text === term ? 0 : text === '开发' ? 2 : 1);
    await noOverflow();
    const opened = page.waitForEvent('popup');
    if (enter) await search.press('Enter');
    else await bing.click();
    const popup = await opened;
    const target = new URL(popup.url());
    assert.equal(target.origin + target.pathname, 'https://www.bing.com/search');
    assert.deepEqual([...target.searchParams], [['q', text]]);
    assert.equal(await popup.evaluate(() => window.opener), null);
    await popup.close();
    assert.equal(page.url(), url);
    assert.equal(await search.inputValue(), `  ${text}  `);
    assert.ok(await list.isHidden());
  }
  assert.equal(bingRequests.length, 3);
  assert.ok(bingRequests.every(req => !req.headers().referer));
  await page.keyboard.press('Escape');
  assert.equal(await search.inputValue(), '');
  await search.fill('hl');
  await button('清除输入').click();
  assert.equal(await cards.count(), 3);
  assert.ok(await list.isHidden());
  console.log('✓ 站内实时匹配、键盘和图标直达、仅主动提交 Bing、窄屏、查询编码、新标签隔离');

  // 两个独立上下文模拟电脑和手机。发布前后只改变返回的 JSON，不共享浏览器数据。
  const phone = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,colorScheme:'dark'});
  await phone.route('**/data/navigation.json', respond);
  await phone.goto(url);
  await phone.locator('.shortcut').first().waitFor();
  assert.deepEqual(await phone.locator('.shortcut').allTextContents(), ['goldmark']);
  assert.equal(await phone.locator('html').getAttribute('data-theme'), 'dark');
  await phone.getByRole('combobox').fill('gold');
  await openSite(phone, () => phone.getByRole('option').tap());
  await phone.emulateMedia({colorScheme:'light'});
  await phone.getByRole('button', {name:'切换到深色模式'}).waitFor();
  fixture[0].sites[0].pin = 2;
  fixture[1].sites.push({name:'新收藏',url:'https://example.com/new',pin:1});
  body = JSON.stringify(fixture);
  for (const client of [page, phone]) {
    await client.reload();
    await client.locator('#results[aria-busy="false"]').waitFor();
    assert.deepEqual(await client.locator('.shortcut').allTextContents(), ['新收藏','goldmark']);
    assert.equal(await client.locator('.card').count(), 4);
  }
  await phone.close();
  console.log('✓ 独立桌面和手机上下文刷新相同清单、系统主题响应');

  body = '{';
  await page.reload();
  await button('重试').waitFor();
  assert.equal(await cards.count(), 0);
  await search.fill('Go');
  assert.ok(await bing.isEnabled(), '清单加载失败时仍能用 Bing');
  assert.ok(await button('重试').isVisible(), '输入不能覆盖清单加载错误');
  body = '[]';
  await button('重试').click();
  await page.getByText('还没有收录网址').waitFor();
  assert.equal(await search.inputValue(), 'Go');
  assert.ok(await search.isEnabled());
  const longName = '非常长的标题'.repeat(12);
  body = JSON.stringify([{path:[longName], sites:[
    {name:'非法地址',url:'javascript:alert(0)'}, {name:longName,url:'https://example.org/',icon:'missing.svg'},
    {name:'<b>文本</b>',url:'https://example.com/',pin:1},
  ]}]);
  await page.setViewportSize({width:320,height:640});
  await page.reload();
  await cards.first().waitFor();
  await page.locator('.card img').waitFor({state:'detached'});
  assert.equal(await cards.count(), 2);
  assert.equal(await pins.first().textContent(), '<b>文本</b>');
  await search.fill(longName);
  await options.locator('img').waitFor({state:'detached'});
  assert.equal(await options.count(), 2, '失效或缺少图标不影响网址直达');
  assert.equal(await list.locator('b').count(), 0);
  assert.ok(await list.evaluate(el => el.scrollWidth <= el.clientWidth));
  await noOverflow();
  await button('打开分类目录').click();
  await noOverflow();
  await page.keyboard.press('Escape');
  body = JSON.stringify([{path:['图'],layout:'cover',sites:[
    {name:'样例',url:'https://example.org/',cover:'test.png',pin:1,icon:'go.svg'},
    {name:'失败回退',url:'https://example.org/',cover:'missing.webp',icon:'go.svg'}
  ]}]);
  await page.route('**/covers/test.png',route=>route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDvC0AAAAABJRU5ErkJggg==','base64')}));
  await page.reload();
  await page.locator('.card.cover img').first().waitFor();
  await page.locator('.card:not(.cover) img[src$="go.svg"]').waitFor();
  assert.equal(await page.locator('.shortcut img').getAttribute('src'),'./icons/go.svg');
  await search.fill('样例');
  await page.locator('.card.cover img').waitFor();
  await noOverflow();
  await page.setViewportSize({width:1440,height:936});
  // 只在配置过正式 Worker 根地址后才提供入口；手机复用同一侧栏。
  const link = page.locator('#admin-link');
  const html = await readFile(path.join(root, 'index.html'), 'utf8');
  for (const [address, enabled] of [
    ['', false], ['http://goxny-nav-admin.demo.workers.dev', false],
    ['https://goxny-nav-admin.demo.workers.dev.example.org', false],
    ['https://goxny-nav-admin.demo.workers.dev', true],
  ]) {
    await page.route(url, route => route.fulfill({contentType:'text/html; charset=utf-8',
      body:html.replace(/data-admin-origin="[^"]*"/, 'data-admin-origin="'+address+'"')}), {times:1});
    await page.goto(url);
    await page.locator('#results[aria-busy="false"]').waitFor();
    assert.equal(await link.isVisible(), enabled, '管理入口: '+address);
    if (enabled) {
      assert.equal(await link.evaluate(a=>a.href), address+'/');
      await page.setViewportSize({width:320,height:640});
      await button('打开分类目录').click();
      await page.getByRole('link',{name:'管理',exact:true}).waitFor();
      assert.equal(await page.locator('.return-blog').getAttribute('href'),'https://goxny.top/');
      await noOverflow();
      await page.keyboard.press('Escape');
    }
  }
  console.log('✓ 首页管理入口按配置显示，手机目录保留返回博客');
  assert.deepEqual(errors, []);
  console.log('✓ 无效 JSON、重试、空清单、变更刷新、长文本、失效图标、非法地址');
}

(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.CHROME_PATH});
    await check(browser, `http://127.0.0.1:${server.address().port}/nav/`);
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
