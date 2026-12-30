import { categoryTab, quickLinks } from './view.mjs';

// 快选浮层只负责预览二级分类；和普通点击共用同一个导航入口。
export function setupTabs(choose) {
  const nav = document.querySelector('#primary');
  const tabs = nav.querySelector('#tabs');
  const more = nav.querySelector('#more');
  const panel = nav.querySelector('#more-panel');
  const extra = nav.querySelector('#extra');
  const quick = nav.querySelector('#quick-panel');
  const line = nav.querySelector('#tab-indicator');
  const hover = matchMedia('(min-width: 701px) and (hover: hover) and (pointer: fine)');
  let trigger;
  let timer;

  function setMore(open) {
    panel.hidden = !open;
    more.setAttribute('aria-expanded', String(open));
  }

  function closeQuick() {
    clearTimeout(timer);
    trigger?.setAttribute('aria-expanded', 'false');
    trigger = null;
    quick.hidden = true;
  }

  function openQuick(tab, node) {
    closeQuick();
    setMore(false);
    trigger = tab;
    tab.setAttribute('aria-expanded', 'true');
    quick.setAttribute('aria-label', `${node.name}子分类`);
    quick.replaceChildren(...quickLinks(node));
    quick.hidden = false;
    const rect = tab.getBoundingClientRect();
    const center = rect.left + (rect.width - quick.offsetWidth) / 2;
    const x = Math.max(12, Math.min(center, document.documentElement.clientWidth - quick.offsetWidth - 12));
    quick.style.left = `${x - nav.getBoundingClientRect().left}px`;
    quick.scrollTop = 0;
  }

  function leave() {
    clearTimeout(timer);
    // 预留从窄标签斜向移入面板的时间。
    if (trigger) timer = setTimeout(closeQuick, 160);
  }

  function enableQuick(tab, node) {
    tab.setAttribute('aria-controls', quick.id);
    tab.setAttribute('aria-expanded', 'false');
    tab.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'mouse' || !hover.matches || tab.parentElement !== tabs || !panel.hidden) return;
      // 斜向滑入浮层可能短暂经过相邻标签。新标签停留够久才替换原面板。
      clearTimeout(timer);
      if (trigger !== tab) timer = setTimeout(() => openQuick(tab, node), 350);
    });
    tab.addEventListener('pointerleave', leave);
    tab.addEventListener('keydown', event => {
      if (event.key !== 'ArrowDown' || tab.parentElement !== tabs) return;
      event.preventDefault();
      openQuick(tab, node);
      quick.firstElementChild.focus();
    });
  }

  quick.addEventListener('pointerenter', () => clearTimeout(timer));
  quick.addEventListener('pointerleave', leave);
  quick.addEventListener('keydown', event => {
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'ArrowDown' ? event.target.nextElementSibling ?? quick.firstElementChild
      : event.target.previousElementSibling ?? quick.lastElementChild;
    next.focus();
  });
  more.addEventListener('click', () => setMore(panel.hidden));
  nav.addEventListener('click', event => {
    const tab = event.target.closest('[data-category]');
    const jump = event.target.closest('#quick-panel [data-target]');
    if (!tab && !jump) return;
    const id = (tab ?? trigger).dataset.category;
    if (jump) trigger.focus({preventScroll:true});
    if (panel.contains(tab)) more.focus({preventScroll:true});
    closeQuick();
    setMore(false);
    choose(id, jump?.dataset.target);
  });
  function dismiss(event) {
    if (!event.target.closest('.overflow')) setMore(false);
    if (!quick.contains(event.target)) closeQuick();
  }
  document.addEventListener('pointerdown', dismiss);
  document.addEventListener('focusin', dismiss);
  window.addEventListener('blur', closeQuick);
  function escape() {
    const button = trigger ?? (!panel.hidden ? more : null);
    closeQuick();
    setMore(false);
    button?.focus({preventScroll:true});
    return !!button;
  }

  function positionLine() {
    const overflow = !!panel.querySelector('[aria-current]');
    more.classList.toggle('current', overflow);
    const active = overflow ? more : tabs.querySelector('[aria-current]');
    line.hidden = !active;
    if (!active) return;
    const rect = active.getBoundingClientRect();
    line.style.width = `${rect.width}px`;
    line.style.transform = `translateX(${rect.left - nav.getBoundingClientRect().left}px)`;
  }

  function select(id) {
    nav.querySelector('[aria-current]')?.removeAttribute('aria-current');
    if (id) nav.querySelector(`[data-category="${id}"]`)?.setAttribute('aria-current', 'page');
    positionLine();
  }

  // 按真实标签宽度折叠，新增分类、改名或浏览器缩放都无需另配断点。
  function fitTabs() {
    closeQuick();
    tabs.append(...extra.children);
    const available = nav.getBoundingClientRect().width - more.getBoundingClientRect().width - parseFloat(getComputedStyle(nav).columnGap);
    const gap = parseFloat(getComputedStyle(tabs).columnGap);
    let used = 0;
    const hidden = [];
    for (const tab of tabs.children) {
      used += tab.getBoundingClientRect().width;
      if (used > available) hidden.push(tab);
      used += gap;
    }
    extra.append(...hidden);
    positionLine();
  }

  function populate(roots, pinned) {
    if (pinned) tabs.append(categoryTab('favorites', '常用', 'star'));
    for (const node of roots) {
      const tab = categoryTab(node.id, node.name);
      if (node.children.length) enableQuick(tab, node);
      tabs.append(tab);
    }
    tabs.append(categoryTab('private', '私人', 'lock'));
    nav.querySelector('[data-category="all"]').hidden = !roots.length;
    fitTabs();
    new ResizeObserver(fitTabs).observe(nav);
    document.fonts.ready.then(fitTabs);
  }
  return {populate, select, escape};
}
