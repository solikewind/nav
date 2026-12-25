import { buildCatalog, searchGroups, suggestSites } from './catalog.mjs';
import { directory, makeTree, results, suggestion } from './view.mjs';

const $ = selector => document.querySelector(selector);
const query = $('#query');
const suggestions = $('#suggestions');
const matches = $('#matches');
const drawer = $('#drawer');
const sidebar = $('#sidebar');
const output = $('#results');
const back = $('#back');
let activeMatch = null;
let catalog;
let tree;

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

function select(target) {
  sidebar.querySelector('[aria-current]')?.removeAttribute('aria-current');
  sidebar.querySelector(`[data-target="${target}"]`)?.setAttribute('aria-current', 'location');
}

function render() {
  const term = query.value.trim();
  $('#clear').hidden = !query.value;
  $('.search-field kbd').hidden = !!query.value;
  $('#bing-submit').disabled = !term;
  // 清单尚未就绪时仍可搜索网页，不覆盖加载或重试提示。
  if (!catalog) return;
  const groups = searchGroups(catalog.groups, term);
  matches.replaceChildren(...suggestSites(groups, term).map(suggestion));
  showSuggestions(document.activeElement === query);
  const nodes = term ? makeTree(groups) : tree;
  const pins = term ? [] : catalog.pins;
  output.replaceChildren(results(nodes, pins));
  select(term ? '' : 'top');
  const count = groups.reduce((n, group) => n + group.sites.length, 0);
  $('#count').textContent = term && count ? `找到 ${count} 个网址` : '';
  if (groups.length) message();
  else if (term && tree.length) message('没有找到匹配的网站', '清空搜索', clearSearch);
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
  $('#directory').replaceChildren(directory(tree));
  $('.directory-label').hidden = !tree.length;
  $('[data-target="favorites"]').hidden = !catalog.pins.length;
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
  suggestions.hidden = !open || !matches.childElementCount;
  query.setAttribute('aria-expanded', String(!suggestions.hidden));
  matches.scrollTop = 0;
}

function clearSearch() {
  query.value = '';
  render();
  query.focus();
}

function jumpTo(target) {
  if (drawer.open) drawer.close();
  // 目录始终表示完整清单；从搜索结果跳转前先恢复原分组及其锚点。
  if (query.value) {
    query.value = '';
    render();
  }
  select(target);
  const destination = document.getElementById(target);
  destination.focus({preventScroll: true});
  destination.scrollIntoView({block: 'start'});
}

query.addEventListener('input', render);
query.addEventListener('focus', () => showSuggestions(true));
query.addEventListener('click', () => showSuggestions(true));
query.addEventListener('blur', () => showSuggestions(false));
// 点击图标时保留输入焦点，避免 blur 在链接收到 click 前关闭下拉。
matches.addEventListener('mousedown', event => event.preventDefault());
matches.addEventListener('click', () => showSuggestions(false));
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
sidebar.addEventListener('click', event => {
  const jump = event.target.closest('[data-target]');
  if (jump) jumpTo(jump.dataset.target);
});

document.addEventListener('keydown', event => {
  if (drawer.open || event.isComposing || event.keyCode === 229 || event.altKey || event.metaKey || event.ctrlKey) return;
  if (event.key === '/' && event.target !== query) {
    event.preventDefault();
    query.focus();
    query.select();
  } else if (event.key === 'Escape' && query.value) {
    event.preventDefault();
    if (suggestions.hidden) clearSearch();
    else showSuggestions(false);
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

// 桌面和手机复用同一份目录，保留每级的展开状态。原生对话框负责焦点约束及 Esc。
$('#menu').addEventListener('click', () => {
  drawer.append(sidebar);
  drawer.showModal();
});
$('#dismiss').addEventListener('click', () => drawer.close());
drawer.addEventListener('click', event => {
  if (event.target === drawer) drawer.close();
});
drawer.addEventListener('close', () => $('#rail').append(sidebar));
matchMedia('(max-width: 900px)').addEventListener('change', () => drawer.close());

back.addEventListener('click', () => jumpTo('top'));
window.addEventListener('scroll', () => { back.hidden = window.scrollY < 360; }, {passive: true});

const themeButton = $('#theme');
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const root = document.documentElement;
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
  try {
    localStorage.setItem('goxny-nav-theme', root.dataset.theme);
  } catch { /* 本地存储不可用时，仅本次生效。 */ }
});
systemDark.addEventListener('change', () => {
  if (root.hasAttribute('data-manual')) return;
  root.dataset.theme = systemDark.matches ? 'dark' : 'light';
  syncThemeButton();
});
syncThemeButton();
load();
