import { buildCatalog, searchGroups, suggestSites } from './catalog.mjs';
import { breadcrumbs, makeTree, results, suggestion } from './view.mjs';
import { setupTabs } from './tabs.mjs';
import { setupSidebar } from './sidebar.mjs';

const $ = selector => document.querySelector(selector);
const query = $('#query');
const suggestions = $('#suggestions');
const matches = $('#matches');
const drawer = $('#drawer');
const output = $('#results');
const back = $('#back');
const trail = $('#breadcrumbs');
const primary = setupTabs(chooseCategory);
const sidebar = setupSidebar(chooseTopic);
const visits = new Map();
const motion = matchMedia('(prefers-reduced-motion: no-preference)');
const showResults = $('#show-results');
let tree;
let activeMatch = null;
let catalog;
let category = 'all';
let visit;
let searching = false;

// 上线验收后只配置管理站根地址。未配置时，首页不向 Worker 发送请求。
const adminLink = $('#admin-link');
const adminOrigin = adminLink?.dataset.adminOrigin ?? '';
if (/^https:\/\/goxny-nav-admin\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/.test(adminOrigin)) {
  adminLink.href = adminOrigin + '/';
  adminLink.hidden = false;
}

function message(text, action, handler) {
  $('#message').hidden = !text;
  $('#message-text').textContent = text ?? '';
  const button = $('#action');
  button.hidden = !action;
  button.textContent = action ?? '';
  button.onclick = handler ?? null;
}

// 每次打开页面独立记忆。筛选和滚动位置不落盘，也不把搜索结果当成分类位置。
function chooseCategory(id, target) {
  if (visit && !searching) visit.y = window.scrollY;
  const reset = id === category || !!target;
  category = id;
  if (!visits.has(id)) visits.set(id, {expanded:new Map(), y:0, sideY:0});
  visit = visits.get(id);
  if (reset) {
    visit.topic = target && target !== id ? tree.nodes.get(target) : undefined;
    visit.y = visit.sideY = 0;
  }
  query.value = '';
  render(!!target);
  window.scrollTo(0, visit.y);
  if (motion.matches) $('.workspace').animate([{opacity:.55}, {opacity:1}], {duration:210, easing:'ease-out'});
}

function chooseTopic(id) {
  visit.topic = id === category || id === visit.topic?.id ? undefined : tree.nodes.get(id);
  visit.y = 0;
  render(true);
  $('#heading').focus({preventScroll:true});
  window.scrollTo(0, 0);
}
trail.addEventListener('click', event => {
  const item = event.target.closest('button');
  if (item) chooseTopic(item.dataset.target);
});

function render(explicit = false) {
  const term = query.value.trim();
  $('#clear').hidden = !query.value;
  $('.search-field kbd').hidden = !!query.value;
  $('#bing-submit').disabled = !term;
  // 清单尚未就绪时仍可搜索网页，不覆盖加载或重试提示。
  if (!catalog) return;
  if (term && !searching) visit.y = window.scrollY;
  searching = !!term;
  const current = tree.nodes.get(category);
  const scope = visit.topic ?? current;
  const privatePage = !term && category === 'private';
  const favorites = !term && category === 'favorites';
  $('#locked').hidden = !privatePage;
  $('#star').toggleAttribute('hidden', !favorites);
  primary.select(term ? null : category);

  let groups = catalog.groups;
  let title = '全部网址';
  if (term) {
    groups = searchGroups(groups, term);
    title = '站内结果';
  } else if (favorites) {
    groups = [{path: [], sites: catalog.pins}];
    title = '常用收藏';
  } else if (privatePage) {
    groups = [];
  } else if (scope) {
    groups = scope.groups;
    title = scope.name;
  }
  const count = groups.reduce((n, group) => n + group.sites.length, 0);
  const picks = suggestSites(groups, term);
  matches.replaceChildren(...picks.map((site, index) => suggestion(site, index, term)));
  showResults.hidden = !term || count <= picks.length;
  showResults.querySelector('span').textContent = `查看全部 ${count} 个站内结果`;
  showSuggestions(document.activeElement === query);
  $('.content-head').hidden = privatePage || !catalog.groups.length;
  trail.hidden = !!term || !visit.topic;
  trail.replaceChildren(...(trail.hidden ? [] : breadcrumbs(scope, current)));
  $('#heading').textContent = title;
  $('#total').textContent = count;
  output.replaceChildren(results(groups, {compact: favorites, depth: term ? 0 : scope?.path.length ?? 0, groupIds:tree.groupIds}));
  sidebar.update(term ? null : current, visit, explicit);
  $('#count').textContent = term && count ? `找到 ${count} 个网址` : '';
  if (groups.length || privatePage) message();
  else if (term && catalog.groups.length) message('没有找到匹配的网站', '清空搜索', clearSearch);
  else message('还没有收录网址');
}

async function load() {
  output.setAttribute('aria-busy', 'true');
  message('正在加载网址…');
  try {
    const response = await fetch('./data/navigation.json', {cache: 'no-cache'});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    catalog = buildCatalog(await response.json());
  } catch (error) {
    console.error('网址清单加载失败', error);
    message('无法加载网址，请检查网络或 data/navigation.json 的格式。', '重试', load);
    output.setAttribute('aria-busy', 'false');
    return;
  }
  tree = makeTree(catalog.groups);
  primary.populate(tree.nodes.get('all').children, catalog.pins.length);
  category = catalog.pins.length ? 'favorites' : 'all';
  visit = {expanded:new Map(), y:0, sideY:0};
  visits.set(category, visit);
  $('#notice').hidden = !catalog.skipped;
  if (catalog.skipped) $('#notice').textContent = `已跳过 ${catalog.skipped} 个无效分组或网址，请检查 data/navigation.json。`;
  render();
  output.setAttribute('aria-busy', 'false');
}

function highlight(link) {
  activeMatch?.setAttribute('aria-selected', 'false');
  activeMatch = link;
  if (!link) {
    query.removeAttribute('aria-activedescendant');
    return;
  }
  link.setAttribute('aria-selected', 'true');
  query.setAttribute('aria-activedescendant', link.id);
  link.scrollIntoView({block: 'nearest'});
}

function showSuggestions(open) {
  highlight(null);
  suggestions.classList.toggle('enter', suggestions.hidden && open);
  suggestions.hidden = !open || !matches.childElementCount;
  query.setAttribute('aria-expanded', String(!suggestions.hidden));
  matches.scrollTop = 0;
}

function clearSearch() {
  query.value = '';
  render();
  query.focus();
}

query.addEventListener('input', event => { if (!event.isComposing) render(); });
query.addEventListener('compositionend', () => render());
query.addEventListener('focus', () => showSuggestions(true));
query.addEventListener('click', () => { if (suggestions.hidden) showSuggestions(true); });
query.addEventListener('blur', () => showSuggestions(false));
// 点联想或切换配色时保留输入焦点；键盘 Tab 仍可正常离开搜索框。
for (const control of [suggestions, $('.appearance')]) {
  control.addEventListener('mousedown', event => {
    if (document.activeElement === query) event.preventDefault();
  });
}
matches.addEventListener('click', () => showSuggestions(false));
showResults.addEventListener('click', () => {
  showSuggestions(false);
  $('#heading').focus({preventScroll: true});
});
$('.search').addEventListener('submit', event => {
  event.preventDefault();
  const term = query.value.trim();
  if (!term) return;
  showSuggestions(false);
  const url = new URL('https://www.bing.com/search');
  url.searchParams.set('q', term);
  window.open(url.href, '_blank', 'noopener,noreferrer');
});
$('#clear').addEventListener('click', clearSearch);

document.addEventListener('keydown', event => {
  if (drawer.open || event.isComposing || event.keyCode === 229 || event.altKey || event.metaKey || event.ctrlKey) return;
  if (event.key === '/' && event.target !== query) {
    event.preventDefault();
    window.scrollTo(0, 0);
    query.focus({preventScroll: true});
    query.select();
  } else if (event.key === 'Escape' && primary.escape()) {
    event.preventDefault();
  } else if (event.key === 'Escape' && query.value) {
    event.preventDefault();
    if (suggestions.hidden) clearSearch();
    else showSuggestions(false);
  } else if (event.key === 'Escape' && event.target === query) {
    query.blur();
  } else if (event.target === query && !event.shiftKey) {
    if (event.key === 'Enter' && activeMatch) {
      event.preventDefault();
      activeMatch.click();
    } else if (matches.childElementCount && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      if (suggestions.hidden) showSuggestions(true);
      if (event.key === 'ArrowDown') highlight(activeMatch?.nextElementSibling ?? matches.firstElementChild);
      else highlight(activeMatch?.previousElementSibling ?? matches.lastElementChild);
    }
  }
});

back.addEventListener('click', () => {
  window.scrollTo(0, 0);
  $('#top').focus({preventScroll: true});
});
window.addEventListener('scroll', () => { back.hidden = window.scrollY < 360; }, {passive: true});

const themeButton = $('#theme');
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const root = document.documentElement;
function remember(key, value) {
  try {
    localStorage.setItem(`goxny-nav-${key}`, value);
  } catch { /* 本地存储不可用时，仅本次生效。 */ }
}

function syncPalette() {
  const jade = root.dataset.palette === 'jade';
  for (const button of document.querySelectorAll('[data-color]')) {
    button.setAttribute('aria-pressed', String(button.dataset.color === (jade ? 'jade' : 'lake')));
  }
  $('#swap').setAttribute('aria-label', jade ? '切换到湖蓝' : '切换到青绿');
  const butterfly = jade ? './assets/butterfly.svg' : './assets/butterfly-blue.svg';
  $('.brand img').src = butterfly;
  $('link[rel="icon"]').href = butterfly;
}
$('.appearance').addEventListener('click', event => {
  const button = event.target.closest('[data-color], #swap');
  if (!button) return;
  root.dataset.palette = button.dataset.color ?? (root.dataset.palette === 'jade' ? 'lake' : 'jade');
  syncPalette();
  remember('palette', root.dataset.palette);
});

function syncView() {
  for (const button of document.querySelectorAll('[data-layout]')) {
    button.setAttribute('aria-pressed', String(button.dataset.layout === (root.dataset.view ?? 'grid')));
  }
}
$('.views').addEventListener('click', event => {
  const button = event.target.closest('[data-layout]');
  if (!button) return;
  root.dataset.view = button.dataset.layout;
  syncView();
  remember('view', root.dataset.view);
});

function syncThemeButton() {
  const dark = root.dataset.theme === 'dark';
  const label = dark ? '切换到浅色模式' : '切换到深色模式';
  themeButton.title = label;
  themeButton.setAttribute('aria-label', label);
  themeButton.querySelector('use').setAttribute('href', `./assets/ui.svg#${dark ? 'sun' : 'moon'}`);
}
themeButton.addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  root.dataset.manual = '';
  syncThemeButton();
  remember('theme', root.dataset.theme);
});
systemDark.addEventListener('change', () => {
  if (root.hasAttribute('data-manual')) return;
  root.dataset.theme = systemDark.matches ? 'dark' : 'light';
  syncThemeButton();
});
syncThemeButton();
syncPalette();
syncView();
load();
