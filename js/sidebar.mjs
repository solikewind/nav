import { directory, setBranch } from './view.mjs';

// 只读取当前分组位置，不改变筛选、页面焦点或正文滚动位置。
function visibleGroup(output, header) {
  const blocks = output.children;
  if (blocks.length < 2 || window.scrollY <= 0) return;
  const maxScroll = document.documentElement.scrollHeight - innerHeight;
  const remaining = maxScroll - window.scrollY;
  const last = blocks[blocks.length - 1];
  if (remaining <= 2) return last.dataset.group;
  // 尾部的短分组无法滚到顶栏下方。最后一屏逐渐降低定位线，让末尾几组也能依次高亮。
  const start = header.offsetHeight + Math.min(110, innerHeight * .18);
  const progress = Math.max(0, 1 - remaining / Math.min(maxScroll, innerHeight));
  const end = last.getBoundingClientRect().top - remaining + 80;
  const line = start + Math.max(0, end - start) * progress;
  let lo = 0, hi = blocks.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (blocks[mid].getBoundingClientRect().top <= line) lo = mid + 1;
    else hi = mid;
  }
  return blocks[lo - 1]?.dataset.group;
}

export function setupSidebar(chooseTopic) {
  const $ = selector => document.querySelector(selector);
  const rail = $('#rail');
  const sidebar = $('#sidebar');
  const drawer = $('#drawer');
  const menu = $('#menu');
  const home = $('#category-home');
  const list = $('#branches');
  const output = $('#results');
  const header = $('.masthead');
  const expand = $('#expand-rail');
  const collapse = $('#collapse-rail');
  let state;
  let selected;
  let frame;

  function toggleBranch(toggle, open) {
    state.expanded.set(toggle.previousElementSibling.dataset.target, open);
    setBranch(toggle, open);
  }

  // 尊重手动收起的目录：滚动时标记可见的父项；显式快选或返回上级时才重新展开。
  function revealPath(button, explicit) {
    for (let branch = button.closest('.branch'); branch; branch = branch.parentElement.closest('.branch')) {
      if (!branch.inert) continue;
      const toggle = branch.previousElementSibling.querySelector('.toggle');
      const parent = toggle.previousElementSibling;
      if (explicit) toggleBranch(toggle, true);
      else if (state.expanded.get(parent.dataset.target) === false) button = parent;
      else setBranch(toggle, true);
    }
    return button;
  }

  function keepVisible(active) {
    if (active === home) {
      list.scrollTop = 0;
      return;
    }
    if (list.scrollHeight <= list.clientHeight) return;
    const box = list.getBoundingClientRect();
    const row = active.getBoundingClientRect();
    if (row.top < box.top) list.scrollTop += row.top - box.top - 8;
    else if (row.bottom > box.bottom) list.scrollTop += row.bottom - box.bottom + 8;
  }

  function track(force = false) {
    if (!state || (!drawer.open && (state.collapsed || !rail.clientWidth))) return;
    const overlap = Math.max(0, rail.getBoundingClientRect().top - header.offsetHeight);
    if (rail.style.getPropertyValue('--hero-overlap') !== `${overlap}px`) {
      rail.style.setProperty('--hero-overlap', `${overlap}px`);
    }
    const location = visibleGroup(output, header);
    const id = location ?? selected;
    const active = revealPath(sidebar.querySelector(`[data-target="${id}"]`) ?? home, false);
    const previous = sidebar.querySelector('[aria-current]');
    if (previous !== active) previous?.removeAttribute('aria-current');
    const type = location ? 'location' : 'page';
    if (active.getAttribute('aria-current') !== type) active.setAttribute('aria-current', type);
    if (force || previous !== active) keepVisible(active);
  }

  function schedule() {
    if (!state || frame) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      track();
    });
  }
  window.addEventListener('scroll', schedule, {passive:true});
  new ResizeObserver(schedule).observe(output);
  list.addEventListener('transitionend', event => {
    if (event.propertyName !== 'grid-template-rows') return;
    // 仅当高亮行在刚展开的分支里时补一次定位，不能打断用户手动浏览别的分支。
    const active = event.target.querySelector('[aria-current]');
    if (active) keepVisible(active);
  });

  function update(root, visit, explicit) {
    const next = root?.children.length ? visit : null;
    rail.hidden = menu.hidden = !next;
    if (!next) {
      state = null;
      return;
    }
    if (state !== next) {
      state = next;
      $('#category-name').textContent = root.id === 'all' ? '全部分类' : root.name;
      home.dataset.target = root.id;
      home.setAttribute('aria-label', root.id === 'all' ? '显示全部网址' : `显示全部${root.name}`);
      home.querySelector('.amount').textContent = root.count;
      list.replaceChildren(directory(root.children, state.expanded));
      rail.classList.toggle('collapsed', !!state.collapsed);
      list.scrollTop = state.sideY;
    }
    selected = state.topic?.id ?? root.id;
    if (explicit && state.topic) {
      const jump = list.querySelector(`[data-target="${selected}"]`);
      revealPath(jump, true);
      if (jump.nextElementSibling) toggleBranch(jump.nextElementSibling, true);
    }
    schedule();
  }

  list.addEventListener('scroll', () => {
    if (state && list.clientHeight) state.sideY = list.scrollTop;
  }, {passive:true});
  sidebar.addEventListener('click', event => {
    const toggle = event.target.closest('.toggle');
    if (toggle) {
      toggleBranch(toggle, toggle.getAttribute('aria-expanded') !== 'true');
      schedule();
      return;
    }
    const jump = event.target.closest('.jump');
    if (!jump) return;
    if (drawer.open) drawer.close();
    chooseTopic(jump.dataset.target);
  });
  // 收起侧栏会改变每行卡片数，用正在看的卡片做锚点，避免内容突然换组。
  function resizeRail(collapsed) {
    const y = window.scrollY;
    const bottom = y > 0 && y + innerHeight >= document.documentElement.scrollHeight - 2;
    const anchor = y && !bottom && [...output.querySelectorAll('.card')].find(card => card.getBoundingClientRect().bottom > header.offsetHeight);
    const top = anchor && anchor.getBoundingClientRect().top;
    state.collapsed = collapsed;
    rail.classList.toggle('collapsed', collapsed);
    if (bottom) window.scrollTo(0, document.documentElement.scrollHeight);
    else if (anchor) window.scrollBy(0, anchor.getBoundingClientRect().top - top);
    (collapsed ? expand : collapse).focus({preventScroll:true});
    track(true);
  }
  collapse.addEventListener('click', () => resizeRail(true));
  expand.addEventListener('click', () => resizeRail(false));

  // 桌面与手机复用同一个目录，手机不继承桌面的整栏折叠。
  menu.addEventListener('click', () => {
    drawer.append(sidebar);
    drawer.showModal();
    list.scrollTop = state.sideY;
    track(true);
  });
  $('#dismiss').addEventListener('click', () => drawer.close());
  drawer.addEventListener('click', event => {
    if (event.target === drawer) drawer.close();
  });
  drawer.addEventListener('close', () => {
    if (!drawer.open) rail.append(sidebar);
  });
  matchMedia('(max-width: 700px)').addEventListener('change', () => drawer.close());
  return {update};
}
