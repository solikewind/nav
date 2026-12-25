import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { buildCatalog, searchGroups, suggestSites } from '../js/catalog.mjs';

const site = (name, pin) => ({ name, url: `https://example.org/${encodeURIComponent(name)}`, pin });
const names = sites => sites.map(item => item.name);

test('一至三级均可挂站点；相同路径合并，其他路径和站点保持原序', () => {
  const { groups, pins, skipped } = buildCatalog([
    { path: ['  开发 '], sites: [site('A', 2)] },
    { path: ['开发', 'Go'], sites: [site('B', 1)] },
    { path: ['开发', 'Go', '库'], sites: [site('C', 2), site('D')] },
    { path: ['开发'], sites: [site('E', 2)] },
    { path: ['开发/Go', '库'], sites: [site('F', 0)] },
  ]);
  assert.deepEqual(groups.map(g => g.path), [['开发'], ['开发', 'Go'], ['开发', 'Go', '库'], ['开发/Go', '库']]);
  assert.deepEqual(names(groups[0].sites), ['A', 'E']);
  assert.deepEqual(names(pins), ['B', 'A', 'C', 'E']);
  assert.equal(skipped, 0);
});

test('按名称、说明、主机名及任意父分类搜索，忽略大小写和首尾空格，不匹配 URL 路径', () => {
  const { groups } = buildCatalog([
    { path: ['开发', 'Golang', '库'], sites: [
      { name: 'goldmark', url: 'https://github.com/yuin/goldmark', desc: 'Markdown 解析器' }, site('B'),
    ] },
    { path: ['其它'], sites: [site('C')] },
  ]);
  for (const key of [' GoLDMARK ', 'MarkDown', 'GITHUB.COM', '解析器']) {
    assert.deepEqual(names(searchGroups(groups, key).flatMap(g => g.sites)), ['goldmark']);
  }
  for (const key of ['开发', 'goLANG', '库']) {
    assert.deepEqual(names(searchGroups(groups, key).flatMap(g => g.sites)), ['goldmark', 'B']);
  }
  assert.deepEqual(searchGroups(groups, 'yuin'), []);
  assert.deepEqual(searchGroups(groups, '   '), groups);
  assert.equal(groups[0].sites.length, 2);
});

test('下拉优先站名和常用项，去重后最多 5 条，不改变正文分组顺序', () => {
  const { groups } = buildCatalog([
    { path:['Git 工具'], sites:[site('分类命中'), { ...site('描述命中'), desc:'学习 git' },
      { name:'文档', url:'https://github.com/example/docs' }, site('学 Git'), site('GitLab'), site('GitHub', 1)] },
    { path:['开发'], sites:[site('git'), site('GitHub', 1), site('其它')] },
  ]);
  const term = '  GIT ';
  const matched = searchGroups(groups, term);
  assert.deepEqual(names(suggestSites(matched, term)), ['git', 'GitHub', 'GitLab', '学 Git', '文档']);
  assert.deepEqual(names(matched[0].sites), ['分类命中', '描述命中', '文档', '学 Git', 'GitLab', 'GitHub']);
  assert.deepEqual(names(suggestSites(searchGroups(groups, '工具'), '工具')), ['GitHub', '分类命中', '描述命中', '文档', '学 Git']);
  assert.deepEqual(suggestSites(groups, '   '), []);
  assert.deepEqual(suggestSites([], 'abc'), []);
});

test('非法分组、空名称和无效网址被隔离，文本卡片和合法 http(s) 仍可用', () => {
  const invalid = [null, '', 'https://', 'javascript:alert(1)', 'mailto:a@b.c', 'http:bad', '/a', 'https://a b', 'ftp://x', 'https://u:p@example.com'];
  const { groups, skipped } = buildCatalog([
    null, {}, { path: ['a', 'b', 'c', 'd'], sites: [site('X')] },
    { path: [''], sites: [site('X')] }, { path: ['无效'], sites: 'bad' },
    { path: ['a'], sites: [null, {name: '  ', url: 'https://example.com'}, ...invalid.map(url => ({name: 'x', url})),
      { name: ' 中文 ', url: ' https://example.org/中文 ' }, { name: 'OK', url: 'http://example.org' }] },
  ]);
  assert.equal(skipped, 7 + invalid.length);
  assert.deepEqual(names(groups.flatMap(g => g.sites)), ['中文', 'OK']);
  assert.equal(new URL(groups[0].sites[0].url).hostname, 'example.org');
  assert.equal(groups[0].sites[1].url, 'http://example.org/');
});

test('只接受本地图片文件名和正整数 pin，错误可选字段降级为文字链接', () => {
  const invalid = ['../go.svg', '/icon.png', 'x\\y.png', 'https://example.com/x.svg', 'a.svg?redirect', 'a.txt', 'x%2Fbad.svg'];
  const sites = invalid.map((icon, i) => ({ ...site('test', [0, null, -1, 1.2, '2', false, ''][i]), icon, desc: {} }));
  sites.push({ ...site('plain'), icon: '站点-1.svg' });
  const { groups, pins } = buildCatalog([{path: ['图标'], sites}]);
  assert.equal(groups[0].sites.length, sites.length);
  for (const item of groups[0].sites.slice(0, -1)) assert.ok(!item.icon && !item.desc);
  assert.equal(groups[0].sites.at(-1).icon, '站点-1.svg');
  assert.equal(pins.length, 0);
});

test('清单格式错误不同于一个空数组', () => {
  for (const value of [null, {}, '坏数据']) assert.throws(() => buildCatalog(value), TypeError);
  assert.deepEqual(buildCatalog([]), {groups: [], pins: [], skipped: 0});
});

test('正式清单无跳过的条目，所有配置的本地图标存在', async () => {
  const raw = JSON.parse(await readFile(new URL('../data/navigation.json', import.meta.url), 'utf8'));
  const { skipped } = buildCatalog(raw);
  assert.equal(skipped, 0);
  for (const { sites } of raw) {
    for (const item of sites) {
      if (!item.icon) continue;
      const { groups } = buildCatalog([{ path: ['test'], sites: [item] }]);
      assert.equal(groups[0].sites[0].icon, item.icon);
      await access(new URL(`../icons/${item.icon}`, import.meta.url));
    }
  }
});
