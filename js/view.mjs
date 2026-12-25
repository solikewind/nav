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
  ['镜像下载', 'cloud'], ['游戏娱乐', 'game'],
]);

// 目录和正文共用节点，包含没有直属网址的中间层，以便每一级都能定位。
export function makeTree(groups) {
  const roots = [];
  let seq = 0;
  for (const { path, sites } of groups) {
    let siblings = roots;
    for (const [level, name] of path.entries()) {
      let node = siblings.find(item => item.name === name);
      if (!node) {
        node = {id: `group-${++seq}`, name, children: [], sites: [], symbol: categoryIcons.get(name) ?? 'folder'};
        siblings.push(node);
      }
      if (level === path.length - 1) node.sites = sites;
      siblings = node.children;
    }
  }
  return roots;
}

export function directory(nodes, depth = 0) {
  const list = element('ul');
  for (const [index, node] of nodes.entries()) {
    const item = element('li');
    const row = element('div', 'nav-row');
    const jump = element('button', 'jump');
    jump.dataset.target = node.id;
    if (!depth) jump.append(icon(node.symbol));
    jump.append(element('span', '', node.name));
    row.append(jump);
    item.append(row);
    if (node.children.length) {
      const toggle = element('button', 'toggle');
      const children = directory(node.children, depth + 1);
      children.id = `list-${node.id}`;
      toggle.setAttribute('aria-controls', children.id);
      toggle.append(icon('chevron'));
      function expand(open) {
        children.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        toggle.setAttribute('aria-label', `${open ? '收起' : '展开'}${node.name}`);
      }
      expand(depth > 0 || index === 0);
      toggle.addEventListener('click', () => expand(children.hidden));
      jump.addEventListener('click', () => expand(true));
      row.append(toggle);
      item.append(children);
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

export function suggestion(site, index) {
  const link = siteAnchor(site, 'suggestion');
  link.id = `match-${index}`;
  link.tabIndex = -1;
  link.setAttribute('role', 'option');
  link.setAttribute('aria-selected', 'false');
  const badge = element('span', 'match-icon');
  badge.setAttribute('aria-hidden', 'true');
  badge.dataset.initial = [...site.name][0].toUpperCase();
  showIcon(badge, site);
  link.append(badge, element('span', 'site-name', site.name), element('span', 'host', site.hostname), icon('arrow'));
  return link;
}

function siteLink(site, compact) {
  const link = siteAnchor(site, compact ? 'shortcut' : 'card');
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
  if (!compact && site.desc) copy.append(element('span', 'description', site.desc));
  link.append(copy);
  if (!compact) link.append(icon('arrow'));
  return link;
}

function heading(symbol, label) {
  const h = element('h2');
  h.append(icon(symbol), label);
  return h;
}

function section(node, path) {
  const block = element('div', path.length ? 'subgroup' : 'category');
  block.id = node.id;
  block.tabIndex = -1;
  if (!path.length) {
    block.append(heading(node.symbol, node.name));
  } else if (node.sites.length) {
    const h = element('h3');
    if (path.length === 2) h.append(element('span', '', path[1]), icon('chevron'));
    h.append(node.name);
    block.append(h);
  }
  if (node.sites.length) {
    const grid = element('div', 'cards');
    grid.append(...node.sites.map(site => siteLink(site, false)));
    block.append(grid);
  }
  for (const child of node.children) block.append(section(child, [...path, node.name]));
  return block;
}

export function results(nodes, pins) {
  const content = document.createDocumentFragment();
  if (pins.length) {
    const favorites = element('div');
    favorites.id = 'favorites';
    favorites.tabIndex = -1;
    const links = element('div', 'shortcuts');
    links.append(...pins.map(site => siteLink(site, true)));
    favorites.append(heading('star', '常用收藏'), links);
    content.append(favorites);
  }
  for (const root of nodes) content.append(section(root, []));
  return content;
}
