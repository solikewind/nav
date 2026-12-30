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

async function checkNavigation(browser, url) {
  const page = await browser.newPage({viewport:{width:1240,height:620}, reducedMotion:'reduce'});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(3000);
  const group = (path, n) => ({path, sites:Array.from({length:n}, (_, i) => ({
    name:`${path.at(-1)} ${i}`, url:`https://example.org/${i}`,
  }))});
  const data = [group(['编程开发'], 1), group(['编程开发','Go 语言','文档'], 3), group(['编程开发','Go 语言','开源项目'], 24),
    group(['编程开发','前端'], 9), group(['在线工具箱','文档'], 4), group(['工具箱'], 12)];
  data[0].sites[0].pin = 1;
  await page.route('**/data/navigation.json', route => route.fulfill({json:data}));
  await page.goto(url);
  const tab = name => page.locator('#primary').getByRole('button', {name, exact:true});
  const side = name => page.locator('#sidebar').getByRole('button', {name, exact:true});
  const menu = page.locator('#quick-panel');
  const current = page.locator('#sidebar [aria-current]');
  const cards = page.locator('.card');
  const scrollY = () => page.evaluate(() => window.scrollY);
  const title = () => page.locator('#heading').textContent();
  const atGroup = async i => page.locator('.subgroup').nth(i).evaluate(group => {
    window.scrollBy(0, group.getBoundingClientRect().top - 86);
  });
  const active = async name => {
    await page.waitForFunction(name => document.querySelector('#sidebar [aria-current] .label')?.textContent === name, name);
    assert.equal(await current.count(), 1);
  };
  await tab('编程开发').waitFor();
  assert.ok(await page.locator('#tab-indicator').isVisible(), '共用一个可滑动的分类指示条');
  await tab('编程开发').hover();
  await tab('工具箱').hover();
  await page.waitForTimeout(390);
  assert.ok(await menu.isHidden(), '路过分类不弹出菜单');
  await tab('编程开发').hover();
  await menu.waitFor();
  assert.equal(await title(), '常用收藏', '悬停不会切换分类');
  assert.deepEqual(await menu.locator('.amount').allTextContents(), ['27','9','37']);
  const adjacent = await tab('在线工具箱').boundingBox();
  await page.mouse.move(adjacent.x + 2, adjacent.height - 3);
  await page.mouse.move(adjacent.x + 2, adjacent.height + 15);
  assert.ok(await menu.isVisible(), '斜向移动到快选时，经过相邻标签不应立即关闭菜单');
  await menu.getByText('Go 语言', {exact:true}).click();
  assert.ok(await menu.isHidden());
  assert.equal(await cards.count(), 27);
  const line = await page.locator('#tab-indicator').boundingBox();
  const selected = await tab('编程开发').boundingBox();
  assert.ok(Math.abs(line.x - selected.x) < 2 && Math.abs(line.width - selected.width) < 2);
  await side('开源项目').click();
  assert.equal(await cards.count(), 24);
  assert.deepEqual(await page.locator('#breadcrumbs button').allTextContents(), ['编程开发','Go 语言']);
  await side('收起Go 语言').click();
  await page.evaluate(() => window.scrollTo(0, 240));
  await tab('在线工具箱').click();
  await side('文档').click();
  await tab('编程开发').click();
  assert.equal(await title(), '开源项目');
  assert.equal(await scrollY(), 240, '跨大类恢复正文滚动位置');
  assert.ok(await side('展开Go 语言').isVisible(), '记住手动折叠的目录');
  await page.locator('#breadcrumbs button').last().click();
  assert.equal(await title(), 'Go 语言');
  assert.equal(await cards.count(), 27);
  assert.equal(await scrollY(), 0);
  await page.locator('#breadcrumbs button').click();
  assert.equal(await cards.count(), 37, '上一级包含大类直属网址');
  assert.equal(await page.locator('#category-home .amount').textContent(), '37');
  await side('前端').click();
  await tab('编程开发').click();
  assert.equal(await cards.count(), 37, '点击当前大类回到全部');
  await tab('在线工具箱').click();
  assert.equal(await title(), '文档');
  await tab('编程开发').press('ArrowDown');
  await menu.waitFor();
  await page.keyboard.press('Escape');
  assert.ok(await menu.isHidden());
  assert.equal(await title(), '文档');
  await tab('编程开发').hover();
  await menu.getByText('查看全部', {exact:true}).click();
  assert.equal(await cards.count(), 37);
  console.log('✓ 顶部指示条、悬停直达、键盘、跨分类记忆及面包屑');

  if (await side('展开Go 语言').isVisible()) await side('展开Go 语言').click();
  await atGroup(2);
  await active('开源项目');
  assert.equal(await cards.count(), 37, '随滚动高亮不能修改筛选范围');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await active('前端');
  const width = async () => (await page.locator('.content').boundingBox()).width;
  const before = await width();
  await side('收起侧栏').click();
  assert.ok(await width() > before + 100);
  await tab('工具箱').click();
  await tab('编程开发').click();
  assert.ok(await page.locator('#sidebar').isHidden(), '整栏折叠状态按大类保留');
  await page.getByRole('button', {name:'展开侧栏'}).click();
  assert.equal(await width(), before);
  assert.ok(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight - scrollY < 2), '重排后仍停留在正在浏览的最后一组');
  await side('文档').click();
  await page.locator('#category-home').click();
  assert.equal(await cards.count(), 37);
  await tab('更多分类').click();
  await tab('全部网址').click();
  assert.equal(await cards.count(), 53);
  await atGroup(4);
  await active('文档');
  assert.match(await current.locator('xpath=ancestor::li[last()]').innerText(), /在线工具/);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await active('工具箱');
  await page.evaluate(() => window.scrollTo(0, 0));
  await active('全部网址');
  await page.setViewportSize({width:1240, height:1060});
  const seen = await page.evaluate(async () => {
    const names = new Set();
    for (let y = 0; y < document.documentElement.scrollHeight - innerHeight; y += 32) {
      window.scrollTo(0, y);
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      const id = document.querySelector('#sidebar [aria-current]')?.dataset.target;
      names.add(id);
    }
    return [...document.querySelectorAll('.subgroup')].filter(b => !names.has(b.dataset.group)).map(b => b.querySelector('h3').innerText);
  });
  assert.deepEqual(seen, [], '大屏缓慢滚到底部时，不能略过倒数第二、三组');
  await page.setViewportSize({width:1240, height:620});
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('combobox').fill('开源');
  assert.ok(await page.locator('#sidebar').isHidden());
  await page.getByRole('button',{name:'清除输入'}).click();
  await active('全部网址');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.setViewportSize({width:1100, height:285});
  await page.evaluate(() => window.scrollTo(0, 120));
  await page.waitForFunction(() => !document.getAnimations().length);
  const directoryScroll = page.locator('#branches');
  const sideY = await directoryScroll.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  });
  assert.ok(sideY > 50);
  assert.ok((await side('收起侧栏').boundingBox()).y >= (await page.locator('.masthead').boundingBox()).height, '长目录仍能随时收起侧栏');
  await side('展开在线工具箱').click();
  await page.waitForFunction(() => !document.getAnimations().length);
  assert.ok(await directoryScroll.evaluate(el => el.scrollTop) >= sideY - 1, '手动展开较远的目录，不应跳回当前高亮行');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.setViewportSize({width:320, height:640});
  await page.getByRole('button',{name:'打开分类目录'}).click();
  await side('开源项目').click();
  assert.equal(await page.locator('#breadcrumbs button').count(), 3);
  assert.ok(await page.locator('#breadcrumbs').evaluate(el => el.clientHeight < 32), '手机上的上级路径只占一行');
  await tab('编程开发').click();
  await page.getByRole('button',{name:'打开分类目录'}).click();
  await side('开源项目').click();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.locator('#breadcrumbs button').last().click();
  assert.equal(await title(), 'Go 语言');
  assert.equal(await cards.count(), 27);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.setViewportSize({width:1240,height:620});
  await page.waitForFunction(() => !document.getAnimations().length);
  const moving = await page.locator('#tabs').evaluate(tabs => {
    [...tabs.children].find(tab => tab.innerText === '在线工具箱').click();
    return document.querySelector('#tab-indicator').getAnimations().map(anim => anim.transitionProperty);
  });
  assert.ok(moving.includes('transform') && moving.includes('width'), '同一条指示线应平移并改变宽度');
  await page.reload();
  await page.locator('.shortcut').waitFor();
  assert.equal(await title(), '常用收藏', '每次重新打开页面仍从常用开始');
  const phone = await browser.newPage({viewport:{width:320,height:640},isMobile:true,hasTouch:true});
  phone.setDefaultTimeout(3000);
  await phone.route('**/data/navigation.json', route => route.fulfill({json:data}));
  await phone.goto(url);
  await phone.locator('#more').tap();
  await phone.locator('[data-category="all"]').tap();
  await phone.locator('#menu').tap();
  await phone.getByRole('button',{name:'开源项目',exact:true}).tap();
  const path = phone.locator('#breadcrumbs');
  assert.ok(await path.evaluate(el => el.clientHeight < 32 && el.scrollWidth <= el.clientWidth), '触屏窄屏三级路径不换行或溢出');
  await path.getByRole('button',{name:'返回编程开发'}).tap();
  assert.equal(await phone.locator('.card').count(), 37);
  const phoneTab = name => phone.locator('#primary').getByRole('button', {name, exact:true});
  await phoneTab('编程开发').tap();
  await phone.evaluate(() => window.scrollTo(0, 505));
  await phoneTab('更多分类').tap();
  await phoneTab('在线工具箱').tap();
  await phoneTab('编程开发').tap();
  assert.equal(await phone.evaluate(() => window.scrollY), 505, '手机从更多分类切换时保留原位置');
  await phone.close();
  assert.deepEqual(errors, []);
  await page.close();
  console.log('✓ 大类/全站滚动跟随、同名分组、收起侧栏、手机路径和搜索隔离');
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
  const pins = page.locator('.shortcut .site-name');
  const more = button('更多分类');
  const showAll = async () => { await more.click(); await button('全部网址').click(); };
  const panel = page.locator('#sidebar');
  const color = () => page.locator('.brand span').evaluate(el => getComputedStyle(el).color);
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
  const pinned = sites.filter(s => s.pin);
  assert.equal(await cards.count(), pinned.length || sites.length, '默认只显示置顶；没有置顶时显示全部');
  assert.ok(await panel.isHidden(), '常用收藏不占用侧栏');
  assert.deepEqual(await pins.allTextContents(), sites.filter(s => s.pin).sort((a,b) => a.pin - b.pin).map(s => s.name));
  assert.ok(await cards.evaluateAll(links => links.every(a => a.target === '_blank' && a.relList.contains('noopener'))));
  assert.equal(await button('站内').count(), 0, '不再切换搜索模式');
  assert.equal((await bing.innerText()).trim(), 'Bing');
  assert.ok(await bing.isDisabled());
  assert.equal(await search.getAttribute('aria-expanded'), 'false');
  await noOverflow();
  await screenshot(page, 'desktop');
  const blue = await color();
  await button('青绿').click();
  const jade = await color();
  assert.notEqual(blue, jade);
  await screenshot(page, 'jade');
  await button('列表视图').click();
  assert.equal(await button('列表视图').getAttribute('aria-pressed'), 'true');
  assert.equal(await cards.count(), pinned.length || sites.length);
  await screenshot(page, 'list');
  await button('卡片视图').click();
  await showAll();
  assert.equal(await cards.count(), sites.length, '更多中仍能浏览整个清单');
  await page.evaluate(() => window.scrollTo(0, 94));
  await page.keyboard.press('/');
  const masthead = await page.locator('.masthead').boundingBox();
  assert.ok((await search.boundingBox()).y >= masthead.y + masthead.height, '快捷键聚焦后不能被吸顶导航挡住');
  await search.press('Escape');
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
  assert.equal(await button('青绿').getAttribute('aria-pressed'), 'true');
  await screenshot(page, 'dark');
  if (shots && sites.length) {
    await search.fill('Go');
    await screenshot(page, 'search-dark');
    await button('清除输入').click();
  }
  await button('切换到浅色模式').click();
  assert.equal(await color(), jade, '明暗切换不覆盖配色');
  await button('湖蓝').click();
  assert.equal(await color(), blue);
  await button('私人').click();
  assert.equal(await cards.count(), 0, '私人占位页不能显示公开收藏');
  await page.getByText('私人收藏尚未启用').waitFor();
  await page.locator('.brand').click();
  await page.locator('#results[aria-busy="false"]').waitFor();
  for (const [width, columns] of [[1440,4],[1024,4],[768,4],[390,2],[320,2]]) {
    await page.setViewportSize({width, height:936});
    await noOverflow();
    const header = await page.locator('.hero').boundingBox();
    assert.ok(header.height <= 108, `${width}px 下的搜索区应紧凑`);
    assert.ok((await more.boundingBox()).y < header.y, '分类在搜索上方');
    const form = await page.locator('.search').boundingBox();
    assert.ok(Math.abs(form.x + form.width / 2 - width / 2) < 2, '搜索栏居中');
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
  await button('开发').click();
  assert.equal(await cards.count(), 2);
  await button('打开分类目录').click();
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({state:'hidden'});
  await search.fill('goldmark');
  await more.click();
  await page.keyboard.press('Escape');
  assert.equal(await search.inputValue(), 'goldmark');
  await button('清除输入').click();
  await button('打开分类目录').click();
  await screenshot(page, 'drawer');
  await button('收起Go').click();
  assert.equal(await button('开源项目').count(), 0);
  await button('展开Go').click();
  await button('开源项目').click();
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.equal(await cards.count(), 1);
  assert.ok(await page.locator('main :focus').textContent().then(t => t.includes('开源项目')));
  await page.setViewportSize({width:1440,height:936});
  await search.fill('hl');
  assert.equal(await cards.first().innerText(), 'HLTV', '子分类下搜索仍跨一级分类');
  await button('清除输入').click();
  assert.equal(await cards.count(), 1);
  assert.match(await cards.first().innerText(), /goldmark/);
  await button('开发').click();
  assert.ok(await panel.isVisible());
  await button('工具').click();
  assert.equal(await cards.first().innerText(), '纯文字');
  await button('游戏').click();
  assert.ok(await panel.isHidden());
  assert.equal(await cards.count(), 1);
  await showAll();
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
  await button('开发').click();
  await button('Go').click();
  assert.equal(await search.inputValue(), '');
  assert.equal(await cards.count(), 1);
  await showAll();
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
  assert.deepEqual(await phone.locator('.shortcut .site-name').allTextContents(), ['goldmark']);
  await phone.getByRole('button', {name:'切换到青绿'}).tap();
  await phone.getByRole('button', {name:'切换到湖蓝'}).waitFor();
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
    assert.deepEqual(await client.locator('.shortcut .site-name').allTextContents(), ['新收藏','goldmark']);
    await client.getByRole('button',{name:'更多分类'}).click();
    await client.getByRole('button',{name:'全部网址'}).click();
    assert.equal(await client.locator('.card').count(), 4);
  }
  await phone.close();
  console.log('✓ 独立桌面和手机上下文刷新相同清单、系统主题响应');

  // 无置顶、一级直属网址、同名子分类、超出顶栏的分类都必须可达。
  body = JSON.stringify([
    {path:['运维'],sites:[{name:'控制台',url:'https://example.org/console'}]},
    {path:['运维','工具'],sites:[{name:'远程工具',url:'https://example.org/work'}]},
    ...Array.from({length:10},(_,i)=>({path:['分类'+i,'工具'],sites:[{name:'测试'+i,url:`https://example.org/${i}`}]})),
  ]);
  await page.reload();
  await page.locator('#results[aria-busy="false"]').waitFor();
  assert.equal(await cards.count(), 12);
  await page.locator('#primary').getByRole('button', {name:'运维',exact:true}).click();
  assert.deepEqual(await cards.locator('.site-name').allTextContents(), ['控制台','远程工具']);
  await more.click();
  await button('分类9').click();
  assert.equal(await cards.first().innerText(), '测试9');
  await noOverflow();
  await page.setViewportSize({width:1280,height:800});
  await button('工具').click();
  assert.equal(await cards.count(), 1);
  const searchWidth = () => page.locator('.search').evaluate(form => form.getBoundingClientRect().width);
  const restWidth = await searchWidth();
  await search.focus();
  assert.equal(await searchWidth(), restWidth, '减少动态效果时搜索栏不变宽');
  await search.blur();
  await page.emulateMedia({reducedMotion:'no-preference'});
  await search.focus();
  await page.waitForFunction(width => document.querySelector('.search').getBoundingClientRect().width > width + 20, restWidth);
  await search.fill('工具');
  assert.equal(await options.count(), 5);
  await search.press('ArrowDown');
  await button('青绿').click();
  assert.ok(await list.isVisible(), '切换配色不打断正在看的联想');
  assert.equal(await options.first().getAttribute('aria-selected'), 'true');
  assert.equal(await search.inputValue(), '工具');
  await page.setViewportSize({width:320,height:720});
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await noOverflow();
  await button('查看全部 11 个站内结果').click();
  assert.equal(await cards.count(), 11);
  assert.ok(await list.isHidden());
  await button('清除输入').click();
  assert.equal(await cards.first().innerText(), '测试9');
  await page.emulateMedia({reducedMotion:'reduce'});
  console.log('✓ 无置顶回退、一级直属网址、更多分类、搜索动效与全部匹配');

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
  assert.equal(await pins.first().textContent(), '<b>文本</b>');
  await showAll();
  await page.locator('.card img').waitFor({state:'detached'});
  assert.equal(await cards.count(), 2);
  await search.fill(longName);
  await options.locator('img').waitFor({state:'detached'});
  assert.equal(await options.count(), 2, '失效或缺少图标不影响网址直达');
  assert.equal(await list.locator('b').count(), 0);
  assert.ok(await list.evaluate(el => el.scrollWidth <= el.clientWidth));
  await noOverflow();
  await more.click();
  await noOverflow();
  await page.keyboard.press('Escape');
  body = JSON.stringify([{path:['图'],layout:'cover',sites:[
    {name:'样例',url:'https://example.org/',cover:'test.png',pin:1,icon:'go.svg'},
    {name:'失败回退',url:'https://example.org/',cover:'missing.webp',icon:'go.svg'}
  ]}]);
  await page.route('**/covers/test.png',route=>route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDvC0AAAAABJRU5ErkJggg==','base64')}));
  await page.reload();
  assert.equal(await page.locator('.shortcut img').getAttribute('src'),'./icons/go.svg');
  await button('图').click();
  await page.locator('.card.cover img').first().waitFor();
  await page.locator('.card:not(.cover) img[src$="go.svg"]').waitFor();
  await search.fill('样例');
  await page.locator('.card.cover img').waitFor();
  await noOverflow();
  await page.setViewportSize({width:1440,height:936});
  // 只在配置过正式 Worker 根地址后才提供入口；手机复用同一菜单。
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
    await more.click();
    assert.equal(await link.isVisible(), enabled, '管理入口: '+address);
    if (enabled) {
      assert.equal(await link.evaluate(a=>a.href), address+'/');
      await page.keyboard.press('Escape');
      await page.setViewportSize({width:320,height:640});
      await more.click();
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
    const url = `http://127.0.0.1:${server.address().port}/nav/`;
    await checkNavigation(browser, url);
    await check(browser, url);
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
