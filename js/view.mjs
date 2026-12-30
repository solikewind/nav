function element(tag, className, label) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (label) el.textContent = label;
  return el;
}

function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `./assets/ui.svg#${name}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

const categoryIcons = new Map([
  ['编程开发', 'code'], ['学习资源', 'book'], ['在线工具', 'tools'],
  ['镜像下载', 'cloud'], ['游戏娱乐', 'game'], ['软件与系统', 'grid'],
  ['Go 语言', 'code'], ['开发工具', 'tools'], ['前端开发', 'grid'],
  ['Protobuf 与 SDK', 'code'], ['SQL 与数据库', 'list'], ['参考手册', 'book'],
]);

// 目录、面包屑和滚动定位共用节点。直接关联分组对象，不用名称匹配同名目录。
export function makeTree(groups) {
  const all = {id:'all', name:'全部网址', path:[], children:[], count:0, groups};
  const nodes = new Map([[all.id, all]]);
  const groupIds = new Map();
  for (const group of groups) {
    let parent = all;
    all.count += group.sites.length;
    for (const name of group.path) {
      let node = parent.children.find(item => item.name === name);
      if (!node) {
        node = {id:`group-${nodes.size}`, name, parent, path:[...parent.path, name], children:[], count:0, groups:[]};
        parent.children.push(node);
        nodes.set(node.id, node);
      }
      node.count += group.sites.length;
      node.groups.push(group);
      parent = node;
    }
    groupIds.set(group, parent.id);
  }
  return {nodes, groupIds};
}

export function categoryTab(id, name, symbol) {
  const tab = element('button');
  tab.dataset.category = id;
  if (symbol) tab.append(icon(symbol));
  tab.append(element('span', '', name));
  return tab;
}

function navButton(node, withIcon, label = node.name) {
  const button = element('button', 'jump');
  button.dataset.target = node.id;
  if (withIcon) button.append(icon(categoryIcons.get(node.name) ?? 'folder'));
  const amount = element('span', 'amount', String(node.count));
  amount.setAttribute('aria-hidden', 'true');
  button.append(element('span', 'label', label), amount);
  return button;
}

export function quickLinks(node) {
  const all = navButton(node, false, '查看全部');
  all.classList.add('quick-all');
  all.append(icon('chevron'));
  return [...node.children.map(child => navButton(child, true)), all];
}

export function breadcrumbs(scope, root) {
  const path = [];
  for (let node = scope; node && node !== root; node = node.parent) {
    const button = element('button', '', node.parent.name);
    button.dataset.target = node.parent.id;
    button.setAttribute('aria-label', `返回${node.parent.name}`);
    path.unshift(button, icon('chevron'));
  }
  return path;
}

export function setBranch(toggle, open) {
  const row = toggle.parentElement;
  row.nextElementSibling.inert = !open;
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', `${open ? '收起' : '展开'}${row.querySelector('.label').textContent}`);
}

export function directory(nodes, expanded, depth = 0) {
  const list = element('ul');
  for (const [index, node] of nodes.entries()) {
    const item = element('li');
    const row = element('div', 'nav-row');
    const jump = navButton(node, !depth);
    row.append(jump);
    item.append(row);
    if (node.children.length) {
      const toggle = element('button', 'toggle');
      const children = element('div', 'branch');
      children.append(directory(node.children, expanded, depth + 1));
      children.id = `list-${node.id}`;
      toggle.setAttribute('aria-controls', children.id);
      toggle.append(icon('chevron'));
      row.append(toggle);
      item.append(children);
      setBranch(toggle, expanded.get(node.id) ?? index === 0);
    }
    list.append(item);
  }
  return list;
}

function siteAnchor(site, className) {
  const link = element('a', className);
  link.href = site.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.title = `${site.name} · ${site.hostname}`;
  return link;
}

function showIcon(parent, site) {
  if (!site.icon) return;
  const image = element('img');
  image.alt = '';
  image.addEventListener('error', () => image.remove(), {once: true});
  image.src = `./icons/${site.icon}`;
  parent.prepend(image);
}

export function suggestion(site, index, term) {
  const link = siteAnchor(site, 'suggestion');
  link.id = `match-${index}`;
  link.tabIndex = -1;
  link.setAttribute('role', 'option');
  link.setAttribute('aria-selected', 'false');
  const badge = element('span', 'match-icon');
  badge.setAttribute('aria-hidden', 'true');
  badge.dataset.initial = [...site.name][0].toUpperCase();
  showIcon(badge, site);
  const name = element('span', 'site-name', site.name);
  const start = site.name.toLowerCase().indexOf(term.toLowerCase());
  if (start >= 0) {
    const end = start + term.length;
    name.replaceChildren(site.name.slice(0, start), element('mark', '', site.name.slice(start, end)), site.name.slice(end));
  }
  link.append(badge, name, element('span', 'host', site.hostname), icon('arrow'));
  return link;
}

function siteLink(site, compact) {
  const link = siteAnchor(site, compact ? 'card shortcut' : 'card');
  if (!compact && site.layout === 'cover' && site.cover) {
    link.classList.add('cover');
    const image = element('img');
    image.alt = '';
    image.loading = 'lazy';
    image.addEventListener('error', () => {
      image.remove();
      link.classList.remove('cover');
      showIcon(link, site);
    }, {once: true});
    image.src = `./covers/${site.cover}`;
    link.append(image);
  } else showIcon(link, site);
  const copy = element('span', 'copy');
  copy.append(element('span', 'site-name', site.name));
  if (site.desc) copy.append(element('span', 'description', site.desc));
  link.append(copy, icon('arrow'));
  return link;
}

export function results(groups, {compact, depth, groupIds}) {
  const content = document.createDocumentFragment();
  for (const group of groups) {
    const {path, sites} = group;
    const block = element('div', 'subgroup');
    if (groupIds.has(group)) block.dataset.group = groupIds.get(group);
    if (groups.length > 1 && path.length > depth) {
      const heading = element('h3');
      for (const parent of path.slice(depth, -1)) heading.append(element('span', '', parent), icon('chevron'));
      heading.append(path.at(-1));
      block.append(heading);
    }
    const grid = element('div', 'cards');
    grid.append(...sites.map(site => siteLink(site, compact)));
    block.append(grid);
    content.append(block);
  }
  return content;
}
