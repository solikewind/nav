const text = value => typeof value === 'string' ? value.trim() : '';
export const imageFile = /^[\p{L}\p{N}_-][\p{L}\p{N}_. -]*\.(?:svg|png|webp|jpe?g|ico|gif|avif)$/iu;

export function readSite(input) {
  const name = text(input?.name);
  const url = text(input?.url);
  if (!name || !/^https?:\/\/[^/\s\\]/i.test(url) || /[\s\\]/.test(url)) return null;

  let address;
  try {
    address = new URL(url);
  } catch {
    return null;
  }
  if (!address.hostname || address.username || address.password) return null;

  const icon = text(input.icon);
  const cover = text(input.cover);
  return {
    name,
    url: address.href,
    hostname: address.hostname,
    desc: text(input.desc),
    icon: imageFile.test(icon) ? icon : '',
    cover: imageFile.test(cover) ? cover : '',
    layout: layoutOf(input),
    pin: Number.isSafeInteger(input.pin) && input.pin > 0 ? input.pin : null,
  };
}

function layoutOf(item) {
  return ['icon', 'cover'].includes(item.layout) ? item.layout : undefined;
}

// 父分类可以在子分类之后出现，也可以没有直属网址。
export function layoutResolver(records) {
  const defaults = new Map(records.filter(layoutOf).map(g => [JSON.stringify(g.path), g.layout]));
  return path => {
    for (let i = path.length; i; i--) {
      const layout = defaults.get(JSON.stringify(path.slice(0, i)));
      if (layout) return layout;
    }
    return 'icon';
  };
}

export function buildCatalog(records) {
  if (!Array.isArray(records)) throw new TypeError('网址清单的最外层应为数组');
  const byPath = new Map();
  const pins = [];
  let skipped = 0;

  for (const record of records) {
    const path = Array.isArray(record?.path) ? record.path.map(text) : [];
    if (!path.length || path.length > 3 || path.includes('') || !Array.isArray(record.sites)) {
      skipped++;
      continue;
    }
    // 不能按斜线拼接：分类名自身可以包含 /。
    const key = JSON.stringify(path);
    const group = byPath.get(key) ?? { path, sites: [] };
    for (const item of record.sites) {
      const site = readSite(item);
      if (!site) {
        skipped++;
        continue;
      }
      group.sites.push(site);
      if (site.pin) pins.push(site);
    }
    if (layoutOf(record)) group.layout = record.layout;
    byPath.set(key, group);
  }

  const all = [...byPath.values()];
  const resolve = layoutResolver(all);
  const groups = all.filter(group => group.sites.length);
  for (const {path, sites} of groups) {
    const layout = resolve(path);
    for (const site of sites) site.layout ??= layout;
  }
  pins.sort((a, b) => a.pin - b.pin);
  return { groups, pins, skipped };
}

export function searchGroups(groups, query) {
  const term = query.trim().toLowerCase();
  if (!term) return groups;
  const matches = field => field.toLowerCase().includes(term);
  return groups.map(({ path, sites }) => ({
    path,
    sites: path.some(matches) ? sites : sites.filter(site =>
      matches(site.name) || matches(site.desc) || matches(site.hostname)),
  })).filter(group => group.sites.length);
}

// 只给下拉中的快捷入口排序；正文仍按原分类和清单顺序展示全部匹配。
export function suggestSites(matchedGroups, query) {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  function rank(site) {
    const name = site.name.toLowerCase();
    if (name === term) return 0;
    if (name.startsWith(term)) return 1;
    if (name.includes(term)) return 2;
    if (site.hostname.includes(term)) return 3;
    if (site.desc.toLowerCase().includes(term)) return 4;
    return 5; // 仅分类命中
  }
  const sites = matchedGroups.flatMap(group => group.sites);
  sites.sort((a, b) => rank(a) - rank(b) || (a.pin ?? Number.MAX_SAFE_INTEGER) - (b.pin ?? Number.MAX_SAFE_INTEGER));
  const picks = [];
  for (const site of sites) {
    if (!picks.some(item => item.url === site.url)) picks.push(site);
    if (picks.length === 5) break;
  }
  return picks;
}
