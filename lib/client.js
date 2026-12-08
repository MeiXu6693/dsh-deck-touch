/**
 * dsh-deck-touch — Deck WebShell 的前端导航路由。
 *
 * 原生 EdgeGestureHost 只识别"横向滑动"，具体做什么全部由这里决定：
 *   swipe("right") = 左边的 tab → 页面返回 → 左侧栏
 *   swipe("left")  = 右边的 tab → 右侧栏
 *   back()        = 关设置 → 页面返回 → 关侧栏（DeckShell.back）
 *
 * 设置页只在分区之间滑动；有确认弹窗时优先关闭弹窗。
 *
 * 对外契约 window.DeckShellNav 保持 v1（原生只读 version/ready/swipe/back）：
 *   handled = 做了动作；none = 没有可做的（原生静默）；error = 意外异常（原生提示重载）。
 * 探测、决策、执行三段分开写，任何 DOM 查询失败都不允许冒泡成页面错误。
 *
 * 横向拖动的"领取"（scrubber / slider / 横向滚动容器）在 document-start 的
 * deck-shell.js 里完成，不在本插件；本插件只处理已经确认要导航的手势。
 */
window.__ModuleLoader__.load({id:`dsh-deck-touch`,factory:require=>{
  const inject = [];

  const CONTRACT_VERSION = '1';
  const PLUGIN_VERSION = '0.2.3';

  // ---- config：宿主可在加载前用 window.__deckTouchConfig 覆盖，读一次后冻结 ----

  const DEFAULT_SELECTORS = Object.freeze({
    tabs: '[role="tablist"]',
    settings: '[data-shortcut-modal="settings"]',
  });

  function readConfig() {
    const config = {
      gestures: 'auto',
      tabs: true,
      back: true,
      browserBack: 'off',
      selectors: { tabs: DEFAULT_SELECTORS.tabs, settings: DEFAULT_SELECTORS.settings },
    };
    let raw = null;
    try {
      raw = window.__deckTouchConfig;
    } catch (error) {
      raw = null;
    }
    if (raw && typeof raw === 'object') {
      if (raw.gestures === true || raw.gestures === false || raw.gestures === 'auto') config.gestures = raw.gestures;
      if (typeof raw.tabs === 'boolean') config.tabs = raw.tabs;
      if (typeof raw.back === 'boolean') config.back = raw.back;
      if (raw.browserBack === 'trap' || raw.browserBack === 'off') config.browserBack = raw.browserBack;
      if (raw.selectors && typeof raw.selectors === 'object') {
        if (typeof raw.selectors.tabs === 'string' && raw.selectors.tabs.length > 0) config.selectors.tabs = raw.selectors.tabs;
        if (typeof raw.selectors.settings === 'string' && raw.selectors.settings.length > 0) config.selectors.settings = raw.selectors.settings;
      }
    }
    return Object.freeze({ ...config, selectors: Object.freeze(config.selectors) });
  }

  const CONFIG = readConfig();

  function queryAll(selector) {
    try {
      return document.querySelectorAll(selector);
    } catch (error) {
      return [];
    }
  }

  // ---- probe：只读 DOM ----

  function isVisible(el) {
    if (!el) return false;
    try {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return !!el.offsetParent && style.display !== 'none' && style.visibility !== 'hidden' &&
        rect.width > 0 && rect.height > 0;
    } catch (error) {
      return false;
    }
  }

  function insideSidebar(node) {
    let current = node;
    while (current && current !== document.body) {
      if (current.hasAttribute &&
        (current.getAttribute('data-shortcut-modal') === 'sidebar' ||
          current.hasAttribute('data-sidebar') || current.hasAttribute('data-sidebar-panel') ||
          current.tagName === 'ASIDE')) return true;
      current = current.parentElement;
    }
    return false;
  }

  /** 最靠上的可见 tab 组：ARIA tabs 优先，设置弹窗的 nav 兜底。 */
  function visibleTabs() {
    if (!CONFIG.tabs) return null;
    const lists = queryAll(CONFIG.selectors.tabs);
    let best = null;
    for (let i = 0; i < lists.length; i += 1) {
      const list = lists[i];
      if (!isVisible(list) || insideSidebar(list)) continue;
      // 对话页的 对话/轨迹 是页面切换，不参与左右滑切 tab。
      if (list.hasAttribute('data-conversation-tabs') ||
        (typeof list.closest === 'function' && list.closest('[data-conversation-tabs]') !== null)) continue;
      const tabs = Array.prototype.filter.call(list.querySelectorAll('[role="tab"]'), isVisible);
      if (tabs.length < 2) continue;
      const top = list.getBoundingClientRect().top;
      if (best === null || top < best.top) best = { tabs, top };
    }
    if (best !== null) return best;
    return visibleSettingsTabs();
  }

  /** 这个容器里有没有一组可切的设置分区（至少 2 个可见按钮）。 */
  function hasSettingsNav(node) {
    const navs = node.querySelectorAll('nav');
    for (let j = 0; j < navs.length; j += 1) {
      if (!isVisible(navs[j])) continue;
      const tabs = Array.prototype.filter.call(
        navs[j].querySelectorAll('button, [role="tab"], [role="button"], a'),
        isVisible,
      );
      if (tabs.length >= 2) return true;
    }
    return false;
  }

  /**
   * 设置页的根。优先认 data-shortcut-modal="settings" 这个精确标记：
   * 设置打开时侧栏 dialog 也在 DOM 里（aria-label=导航），先扫 role=dialog 会把它误当成设置。
   */
  function settingsRoot() {
    const marked = queryAll(CONFIG.selectors.settings);
    for (let i = 0; i < marked.length; i += 1) {
      if (isVisible(marked[i])) return marked[i];
    }
    const nodes = document.querySelectorAll('[role="dialog"]');
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!isVisible(node) || insideSidebar(node)) continue;
      const label = (node.getAttribute('aria-label') || '').trim();
      if (label === '导航' || /^nav(igation)?$/i.test(label)) continue;
      if (hasSettingsNav(node)) return node;
    }
    return null;
  }

  function settingsPrompt(settings) {
    const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"], [role="alertdialog"]');
    for (let i = dialogs.length - 1; i >= 0; i -= 1) {
      const dialog = dialogs[i];
      if (dialog !== settings && !dialog.contains(settings) && !insideSidebar(dialog) && isVisible(dialog)) {
        return dialog;
      }
    }
    return null;
  }

  /** 设置页把分区渲染成 nav 按钮，不是 role=tab。 */
  function visibleSettingsTabs() {
    const container = settingsRoot();
    if (container === null) return null;
    let best = null;
    const navs = container.querySelectorAll('nav');
    for (let j = 0; j < navs.length; j += 1) {
      const nav = navs[j];
      if (!isVisible(nav)) continue;
      const tabs = Array.prototype.filter.call(
        nav.querySelectorAll('button, [role="tab"], [role="button"], a'),
        isVisible,
      );
      if (tabs.length < 2) continue;
      const top = nav.getBoundingClientRect().top;
      if (best === null || top < best.top) best = { tabs, top };
    }
    return best;
  }

  function activeTabIndex(tabs) {
    for (let i = 0; i < tabs.length; i += 1) {
      if (tabs[i].getAttribute('aria-selected') === 'true') return i;
      const current = tabs[i].getAttribute('aria-current');
      if (current !== null && current !== 'false') return i;
      if (tabs[i].getAttribute('aria-pressed') === 'true') return i;
      if (tabs[i].getAttribute('data-active') === 'true') return i;
      const classes = String(tabs[i].className || '');
      if (/(^|[ _-])(active|selected|current)([ _-]|$)/i.test(classes)) return i;
    }
    return 0;
  }

  /** tab 最近的滚动祖先：窄屏设置页是顶部横向条，宽屏是竖排 rail；没有就返回 null。 */
  function scrollContainer(node) {
    let current = node ? node.parentElement : null;
    while (current && current.nodeType === 1 && current !== document.body) {
      try {
        const style = window.getComputedStyle(current);
        const overflowX = String(style.overflowX || 'visible').trim();
        const overflowY = String(style.overflowY || 'visible').trim();
        const scrollsX = (overflowX === 'auto' || overflowX === 'scroll') &&
          current.scrollWidth > current.clientWidth + 1;
        const scrollsY = (overflowY === 'auto' || overflowY === 'scroll') &&
          current.scrollHeight > current.clientHeight + 1;
        if (scrollsX || scrollsY) return current;
      } catch (error) {
        // 样式读不到就继续往上找，不能因为一次查询失败决定滚谁。
      }
      current = current.parentElement;
    }
    return null;
  }

  function prefersReducedMotion() {
    try {
      return typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches === true;
    } catch (error) {
      return false;
    }
  }

  /**
   * 把刚选中的 tab 放进它所在 tab 条的可视区。
   * 程序化 click() 不会移动焦点，DSH 的 onFocus 滚动因此不触发，窄屏设置页
   * 就会停在旧位置、把新选中的分区标题甩到屏幕外。
   * 已经完整可见时不动（避免每切一次都居中跳动）；block 用 nearest，
   * 内容列不是 tab 的祖先，所以不会被带着滚。
   */
  function revealTab(tab) {
    const scroller = scrollContainer(tab);
    if (scroller === null) return false;
    const seen = scroller.getBoundingClientRect();
    const rect = tab.getBoundingClientRect();
    const inside = rect.left >= seen.left && rect.right <= seen.right &&
      rect.top >= seen.top && rect.bottom <= seen.bottom;
    if (inside) return false;
    // 页面不可见时浏览器不会推进平滑滚动（后台 WebView/PiP），退回瞬时滚动。
    const instant = document.hidden === true || prefersReducedMotion();
    const options = {
      block: 'nearest',
      inline: 'center',
      behavior: instant ? 'auto' : 'smooth',
    };
    try {
      tab.scrollIntoView(options);
    } catch (error) {
      // 老 WebView 不认 options 对象或没有这个方法：宁可不动，也不能抛出去。
      try {
        tab.scrollIntoView();
      } catch (fallback) {
        return false;
      }
    }
    return true;
  }

  /**
   * 可见的页面级返回入口（插件详情返回、设置子页返回、弹窗返回）。
   * [root] 用来限制搜索范围：设置页打开时只找设置面板里的返回，避免点到背后会话的按钮。
   */
  function pageBackButton(root) {
    const scope = root && typeof root.querySelectorAll === 'function' ? root : document;
    const nodes = scope.querySelectorAll('[data-page-back], button[aria-label], [role="button"][aria-label], a[aria-label]');
    let best = null;
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      const label = (node.getAttribute('aria-label') || '').trim();
      const isBack = node.hasAttribute('data-page-back') || /^(返回|Back)/i.test(label);
      if (!isBack || !isVisible(node) || insideSidebar(node)) continue;
      // 插件卡片的标题按钮也能带 aria-label，别把它当返回。
      if (node.hasAttribute('aria-expanded') || node.hasAttribute('data-plugin-entry')) continue;
      if (node.getAttribute('role') === 'tab') continue;
      const top = node.getBoundingClientRect().top;
      if (best === null || top < best.top) best = { node, top };
    }
    return best === null ? null : best.node;
  }

  function clickPageBack(root) {
    const button = pageBackButton(root);
    if (button === null) return false;
    button.click();
    return true;
  }

  /**
   * 设置页里的关闭控件。
   * 先找 data 标记和 class 含 close 的按钮；aria-label 只接受“以关闭/close 开头”，
   * 避免把 “... command-feedback ...”（feedback 里有 back）当成返回/关闭。
   */
  function closeSettings(root) {
    const direct = root.querySelector('[data-dismiss], [data-modal-close]');
    if (isVisible(direct)) {
      direct.click();
      return true;
    }
    const buttons = root.querySelectorAll('button, [role="button"]');
    let candidate = null;
    for (let i = 0; i < buttons.length; i += 1) {
      const node = buttons[i];
      if (!isVisible(node)) continue;
      // 可展开的插件卡片、标签页不是关闭按钮。
      if (node.hasAttribute('aria-expanded') || node.hasAttribute('data-plugin-entry')) continue;
      if (node.getAttribute('role') === 'tab') continue;
      const classes = String(node.className || '');
      if (candidate === null && /(^|[ _-])close([ _-]|$)/i.test(classes)) {
        candidate = node;
        continue;
      }
      const label = (node.getAttribute('aria-label') || '').trim();
      if (candidate === null && /^(关闭|close|dismiss|返回|back)(\s|$|[：:,，])/i.test(label)) {
        candidate = node;
      }
    }
    if (candidate === null) return false;
    candidate.click();
    return true;
  }

  /** 设置弹窗一般监听 Escape；找不到关闭按钮时用它兜底。 */
  function pressEscape() {
    try {
      document.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape', code: 'Escape', bubbles: true, cancelable: true,
      }));
      return true;
    } catch (error) {
      return false;
    }
  }

  // ---- bridge：只碰 window.DeckShell，返回值统一归一 ----

  /** 调用 deck-shell.js 暴露的能力；返回契约见 bridgeStatus。 */
  function callShell(name) {
    const api = window.DeckShell;
    if (!api || typeof api[name] !== 'function') return 'unavailable';
    try {
      return api[name]();
    } catch (error) {
      return 'error';
    }
  }

  function bridgeStatus(result) {
    if (result === 'ok' || result === 'handled') return 'handled';
    if (result === 'missing' || result === 'none' || result === 'unavailable') return 'none';
    return 'error';
  }

  // ---- act：唯一的副作用段 ----

  function swipe(direction) {
    try {
      const settings = settingsRoot();
      if (settings !== null && settingsPrompt(settings) !== null) return 'none';
      const group = settings !== null ? visibleSettingsTabs() : visibleTabs();
      if (group !== null) {
        const index = activeTabIndex(group.tabs);
        // 右滑去左边的 tab，左滑去右边的 tab。
        const next = direction === 'right' ? index - 1 : index + 1;
        if (next >= 0 && next < group.tabs.length) {
          const target = group.tabs[next];
          target.click();
          try {
            revealTab(target);
          } catch (error) {
            // 分区已经切过去了；露出来只是锦上添花，不能影响 handled 契约。
          }
          return 'handled';
        }
        // 设置页没有侧栏/页面返回入口，切到头就停住。
        if (settings !== null) return 'none';
      } else if (settings !== null) {
        // 设置页刚打开、nav 还没渲染出来时也不要碰后台会话的 tab 或侧栏。
        return 'none';
      }
      if (direction === 'right') {
        if (clickPageBack()) return 'handled';
        return bridgeStatus(callShell('openLeftSidebar'));
      }
      return bridgeStatus(callShell('openRightSidebar'));
    } catch (error) {
      return 'error';
    }
  }

  function back() {
    try {
      const settings = settingsRoot();
      if (settings !== null) {
        const prompt = settingsPrompt(settings);
        if (prompt !== null) {
          if (!closeSettings(prompt)) pressEscape();
          return 'handled';
        }
        if (clickPageBack(settings)) return 'handled';
        if (closeSettings(settings)) return 'handled';
        pressEscape();
        // 设置页还开着就不把 Activity 退回桌面；交给 DSH 的 Escape 处理。
        return 'handled';
      }
      if (clickPageBack()) return 'handled';
      return bridgeStatus(callShell('back'));
    } catch (error) {
      return 'error';
    }
  }

  // ---- adapters：输入层。每个适配器独立、可开关、可还原，互不依赖。 ----

  const state = {
    hostBack: null,
    history: null,
    gestures: null,
    disposed: false,
  };

  function hostBackPresent() {
    try {
      return typeof window.__dshNavigationBack === 'function';
    } catch (error) {
      return false;
    }
  }

  /**
   * 页面级返回契约（dsh-mobile-apk 等壳）：包装宿主已有的 window.__dshNavigationBack。
   * 只有我们真正处理了才返回 'handled'；其余一律透传宿主原函数的返回值。
   */
  function installHostBack() {
    if (!CONFIG.back || state.hostBack || !hostBackPresent()) return;
    const previous = window.__dshNavigationBack;
    const wrapped = function deckTouchHostBack() {
      let result = 'error';
      try {
        result = back();
      } catch (error) {
        result = 'error';
      }
      if (result === 'handled') return 'handled';
      return previous.apply(this, arguments);
    };
    try {
      window.__dshNavigationBack = wrapped;
      state.hostBack = { previous, wrapped };
    } catch (error) {
      state.hostBack = null;
    }
  }

  function restoreHostBack() {
    const installed = state.hostBack;
    if (!installed) return;
    try {
      if (window.__dshNavigationBack === installed.wrapped) window.__dshNavigationBack = installed.previous;
    } catch (error) {
      // 宿主在包装后又改写了函数：不覆盖它的选择。
    }
    state.hostBack = null;
  }

  /** 浏览器返回键（可选）：只有真正处理了才补一条历史，避免把用户带离页面。 */
  function installHistoryBack() {
    if (CONFIG.browserBack !== 'trap' || state.history) return;
    const onPopState = function deckTouchPopState() {
      if (state.disposed) return;
      let result = 'error';
      try {
        result = back();
      } catch (error) {
        result = 'error';
      }
      if (result !== 'handled') return;
      try {
        window.history.pushState(window.history.state, '');
      } catch (error) {
        // 没有 history API 的壳：什么都不做。
      }
    };
    try {
      window.addEventListener('popstate', onPopState);
      state.history = onPopState;
    } catch (error) {
      state.history = null;
    }
  }

  // ---- gestures：只有确认没有别的宿主手势时才自持 ----

  const GESTURE_EDGE = 24;
  const GESTURE_MIN = 48;
  const GESTURE_RATIO = 1.5;
  const GESTURE_BLOCKED = 'input[type="range"], [role="slider"], .xterm, ' +
    '[contenteditable=""], [contenteditable="true"]';

  function gesturesDisabled() {
    if (CONFIG.gestures === false) return true;
    if (CONFIG.gestures === true) return false;
    try {
      if (window.__DECK_SHELL_PORT__) return true;
      // Deck 的 deck-shell.js 会在页面注入 window.DeckShell；见到它就说明有原生手势。
      if (window.DeckShell && typeof window.DeckShell === 'object') return true;
      if (typeof window.__dshNavigationBack === 'function') return true;
      // dsh-mobile-apk 一类壳的页面返回栈（旧契约同样说明宿主自己管手势）。
      if (typeof window.__dshBack === 'function') return true;
      if (typeof window.__dshBackDepth === 'number') return true;
      // Android WebView：宿主壳几乎都有自己的手势/返回实现，自动让路。
      if (typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string' &&
        /;\s*wv[);]/.test(navigator.userAgent)) return true;
    } catch (error) {
      return true;
    }
    const root = document.documentElement;
    return !!(root && root.dataset && root.dataset.deckTouchGestures === 'off');
  }

  function scrollsHorizontally(node) {
    let current = node;
    while (current && current.nodeType === 1 && current !== document.body) {
      try {
        const style = window.getComputedStyle(current);
        const overflowX = String(style.overflowX || 'visible').trim();
        if ((overflowX === 'auto' || overflowX === 'scroll') &&
          current.scrollWidth > current.clientWidth + 1) return true;
      } catch (error) {
        // 读不到样式就继续往上找。
      }
      current = current.parentElement;
    }
    return false;
  }

  function gestureSurface(node) {
    if (!node || node.nodeType !== 1) return false;
    if (typeof node.closest === 'function' && node.closest(GESTURE_BLOCKED)) return false;
    if (scrollsHorizontally(node)) return false;
    try {
      const selection = window.getSelection && window.getSelection();
      if (selection && String(selection.toString()).length > 0) return false;
    } catch (error) {
      // 选区 API 不可用时按“没有选中”处理。
    }
    return true;
  }

  function installGestures() {
    if (state.gestures || state.disposed) return;
    if (gesturesDisabled()) return;
    let touch = false;
    try {
      touch = 'ontouchstart' in window;
    } catch (error) {
      touch = false;
    }
    if (!touch && CONFIG.gestures !== true) return;
    const drag = { id: null, x: 0, y: 0, claimed: false, active: false };

    function resetDrag() {
      drag.id = null;
      drag.x = 0;
      drag.y = 0;
      drag.claimed = false;
      drag.active = false;
    }

    function changedTouch(event) {
      const list = event && event.touches && event.touches.length > 0 ? event.touches : event && event.changedTouches;
      if (!list) return null;
      for (let i = 0; i < list.length; i += 1) {
        if (list[i].identifier === drag.id) return list[i];
      }
      return null;
    }

    function onTouchStart(event) {
      if (state.disposed) return;
      if (gesturesDisabled()) {
        teardownGestures();
        return;
      }
      if (!event.touches || event.touches.length !== 1) {
        resetDrag();
        return;
      }
      const point = event.touches[0];
      const width = window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 0;
      if (point.clientX < GESTURE_EDGE || (width > 0 && point.clientX > width - GESTURE_EDGE)) {
        resetDrag();
        return;
      }
      if (!gestureSurface(event.target)) {
        resetDrag();
        return;
      }
      drag.id = point.identifier;
      drag.x = point.clientX;
      drag.y = point.clientY;
      drag.claimed = false;
      drag.active = true;
    }

    function onTouchMove(event) {
      if (!drag.active || state.disposed) return;
      const point = changedTouch(event);
      if (!point) {
        resetDrag();
        return;
      }
      const dx = point.clientX - drag.x;
      const dy = point.clientY - drag.y;
      if (!drag.claimed) {
        if (Math.abs(dx) < 10) return;
        if (Math.abs(dx) < Math.abs(dy) * GESTURE_RATIO) {
          resetDrag();
          return;
        }
        drag.claimed = true;
      }
      if (event.cancelable) {
        try {
          event.preventDefault();
        } catch (error) {
          // 某些 WebView 的合成事件不可取消，忽略。
        }
      }
    }

    function onTouchEnd(event) {
      if (!drag.active) return;
      const point = changedTouch(event);
      const dx = (point ? point.clientX : drag.x) - drag.x;
      const claimed = drag.claimed;
      resetDrag();
      if (!claimed || Math.abs(dx) < GESTURE_MIN) return;
      swipe(dx > 0 ? 'right' : 'left');
    }

    function onTouchCancel() {
      resetDrag();
    }

    // 显式开启时补一个鼠标拖动（桌面浏览器调试用），不影响触摸路径。
    const mouse = { active: false, x: 0, claimed: false };
    function onMouseDown(event) {
      if (CONFIG.gestures !== true || drag.active || event.button !== 0) return;
      if (!gestureSurface(event.target)) return;
      mouse.active = true;
      mouse.x = event.clientX;
      mouse.claimed = false;
    }
    function onMouseMove(event) {
      if (!mouse.active) return;
      const dx = event.clientX - mouse.x;
      if (!mouse.claimed && Math.abs(dx) < 10) return;
      mouse.claimed = true;
    }
    function onMouseUp(event) {
      if (!mouse.active) return;
      const dx = event.clientX - mouse.x;
      const claimed = mouse.claimed;
      mouse.active = false;
      mouse.claimed = false;
      if (!claimed || Math.abs(dx) < GESTURE_MIN) return;
      swipe(dx > 0 ? 'right' : 'left');
    }

    const listeners = [
      ['touchstart', onTouchStart, { passive: true }],
      ['touchmove', onTouchMove, { passive: false }],
      ['touchend', onTouchEnd, { passive: true }],
      ['touchcancel', onTouchCancel, { passive: true }],
    ];
    if (CONFIG.gestures === true) {
      listeners.push(['mousedown', onMouseDown, undefined]);
      listeners.push(['mousemove', onMouseMove, undefined]);
      listeners.push(['mouseup', onMouseUp, undefined]);
    }
    try {
      for (let i = 0; i < listeners.length; i += 1) {
        document.addEventListener(listeners[i][0], listeners[i][1], listeners[i][2]);
      }
      state.gestures = { listeners };
    } catch (error) {
      state.gestures = null;
    }
  }

  function teardownGestures() {
    const installed = state.gestures;
    state.gestures = null;
    if (!installed) return;
    try {
      for (let i = 0; i < installed.listeners.length; i += 1) {
        document.removeEventListener(installed.listeners[i][0], installed.listeners[i][1], installed.listeners[i][2]);
      }
    } catch (error) {
      // 卸载期失败不阻塞其他适配器还原。
    }
  }

  // ---- install：幂等；已存在完整契约就保留，半安装则替换 ----

  function installNavigation() {
    const existing = window.DeckShellNav;
    if (existing && typeof existing.swipe === 'function' && typeof existing.back === 'function') {
      if (existing.version !== CONTRACT_VERSION && window.console && window.console.error) {
        window.console.error('dsh-deck-touch: DeckShellNav version ' + existing.version + ' already installed');
      }
      return;
    }
    try {
      Object.defineProperty(window, 'DeckShellNav', {
        value: Object.freeze({
          version: CONTRACT_VERSION,
          ready: true,
          swipe,
          back,
          capabilities: Object.freeze({ swipe: true, back: true, gestures: CONFIG.gestures })
        }),
        configurable: true,
        writable: false,
        enumerable: false
      });
      const info = Object.freeze({
        plugin: 'dsh-deck-touch',
        version: PLUGIN_VERSION,
        contract: CONTRACT_VERSION,
        config: CONFIG,
        dispose
      });
      Object.defineProperty(window, '__deckTouch', {
        value: info,
        configurable: true,
        writable: false,
        enumerable: false
      });
      Object.defineProperty(window, 'DeckDeckTouch', {
        value: info,
        configurable: true,
        writable: false,
        enumerable: false
      });
    } catch (error) {
      if (window.console && window.console.error) window.console.error('dsh-deck-touch navigation', error);
    }
  }

  function dispose() {
    if (state.disposed) return;
    state.disposed = true;
    teardownGestures();
    if (state.history) {
      try {
        window.removeEventListener('popstate', state.history);
      } catch (error) {
        // 宿主已卸载 window：无需处理。
      }
      state.history = null;
    }
    restoreHostBack();
  }

  function apply() {
    installNavigation();
    installHostBack();
    installHistoryBack();
    installGestures();
    return dispose;
  }

  // 模块一加载就安装，满足原生 verifyNavigationPlugin 的早期探测；
  // 适配器随加载一起生效，未调用 apply() 的宿主（浏览器）也能用。
  apply();

  return { apply, inject };
}});
