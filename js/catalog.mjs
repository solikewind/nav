const text = value => typeof value === 'string' ? value.trim() : '';
const imageFile = /^[\p{L}\p{N}_-][\p{L}\p{N}_. -]*\.(?:svg|png|webp|jpe?g|ico|gif|avif)$/iu;

function readSite(input) {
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
  return {
    name,
    url: address.href,
    hostname: address.hostname,
    desc: text(input.desc),
    icon: imageFile.test(icon) ? icon : '',
    pin: Number.isSafeInteger(input.pin) && input.pin > 0 ? input.pin : null,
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
    if (group.sites.length) byPath.set(key, group);
  }

  pins.sort((a, b) => a.pin - b.pin);
  return { groups: [...byPath.values()], pins, skipped };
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
