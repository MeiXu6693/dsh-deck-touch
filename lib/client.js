/**
 * dsh-deck-touch — Deck WebShell 的前端导航路由。
 *
 * 原生 EdgeGestureHost 只识别"横向滑动"，具体做什么全部由这里决定：
 *   swipe(any)     = 已打开的侧栏优先收起；都关着时只在对应半区打开侧栏：
 *                    左半区右滑开左栏、右半区左滑开右侧面板，不在对应半区起手则不打开
 *   back()         = 模态层 → 侧栏 → 页面返回 → 主面板回默认工作区 → none
 *
 * 浏览器里全部走 DSH 原生机制，不做 DOM 点击兜底：
 *   左栏        ctx.layout.toggleSidebar()（状态读 AppFrame 的 data-sidebar-collapsed）
 *   右侧面板    ctx.sidebarRight.toggleExpanded() / isExpanded()
 *   设置/弹窗   primitives closeTopModal()（useModalLayer 的模态层栈）
 *   返回提示    primitives <Toast>，注册到 shell.overlay 插槽
 *   浏览器返回  History API 哨兵 + 二次确认
 *
 * 契约 window.DeckShellNav v1（原生只读 version/ready/swipe/back）：
 *   swipe(direction, detail?) 起手位置优先取 detail.startX，缺省用本次触摸 pointerdown 的 clientX。
 *   handled = 做了动作；none = 没有可做的；error = 服务/依赖不可用（已记录到 __deckTouch.errors）。
 * 任何原生能力缺失都会 console.error 并记入 errors，不静默改成别的做法。
 */
window.__ModuleLoader__.load({id:`dsh-deck-touch`,factory:require=>{
  const inject = ['slots'];

  const CONTRACT_VERSION = '1';

  // ---- 诊断：不静默。所有异常都进 console.error 与 __deckTouch.errors ----
  const MAX_ERRORS = 10;
  const errors = [];
  function report(where, error) {
    const message = error && error.message ? error.message : String(error === undefined ? '' : error);
    errors.push({ at: Date.now(), where, message });
    if (errors.length > MAX_ERRORS) errors.shift();
    try {
      if (window.console && typeof window.console.error === 'function') {
        window.console.error('[dsh-deck-touch] ' + where + (message ? ': ' + message : ''));
      }
    } catch (ignored) {
      // console 都不可用时无处上报；errors 已经记录。
    }
  }

  // ---- DSH 原生依赖：React 与 UI primitives（Toast / 模态层） ----
  let React = null;
  let primitives = null;
  try {
    React = require('react');
  } catch (error) {
    report('require react', error);
  }
  try {
    primitives = require('@deepseek-ai/dsh-client-ui-primitives');
  } catch (error) {
    report('require @deepseek-ai/dsh-client-ui-primitives', error);
  }

  // ---- config：宿主可在加载前用 window.__deckTouchConfig 覆盖，读一次后冻结 ----

  const DEFAULT_SELECTORS = Object.freeze({
    tabs: '[role="tablist"]',
    settings: '[data-shortcut-modal="settings"]',
  });

  const BACK_TOAST_TEXT = Object.freeze({
    zh: '再次点击返回上一页',
    en: 'Press back again to leave',
  });

  function defaultBackToast() {
    let language = '';
    try {
      language = typeof navigator !== 'undefined' && navigator ? String(navigator.language || '') : '';
    } catch (error) {
      language = '';
    }
    return /^zh/i.test(language) || language === '' ? BACK_TOAST_TEXT.zh : BACK_TOAST_TEXT.en;
  }

  function readConfig() {
    const config = {
      gestures: 'auto',
      tabs: true,
      back: true,
      browserBack: 'auto',
      backToast: '',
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
      if (raw.browserBack === 'trap' || raw.browserBack === 'off' || raw.browserBack === 'auto') config.browserBack = raw.browserBack;
      if (typeof raw.backToast === 'string' && raw.backToast.length > 0) config.backToast = raw.backToast;
      if (raw.selectors && typeof raw.selectors === 'object') {
        if (typeof raw.selectors.tabs === 'string' && raw.selectors.tabs.length > 0) config.selectors.tabs = raw.selectors.tabs;
        if (typeof raw.selectors.settings === 'string' && raw.selectors.settings.length > 0) config.selectors.settings = raw.selectors.settings;
      }
    }
    return Object.freeze({ ...config, selectors: Object.freeze(config.selectors) });
  }

  const CONFIG = readConfig();

  // ---- 能力清单：__deckTouch.capabilities，启动后一眼能看到缺什么 ----
  const capabilities = {
    swipe: true,
    back: true,
    gestures: CONFIG.gestures,
    layout: false,
    sidebarRight: false,
    toast: false,
    browserBack: false,
  };

  function queryAll(selector) {
    try {
      return document.querySelectorAll(selector);
    } catch (error) {
      report('querySelectorAll ' + selector, error);
      return [];
    }
  }

  function queryWithin(root, selector) {
    if (!root || root === document) return queryAll(selector);
    if (typeof root.querySelectorAll !== 'function') return [];
    try {
      return root.querySelectorAll(selector);
    } catch (error) {
      report('querySelectorAll ' + selector, error);
      return [];
    }
  }

  /** DSH 的模态栈判断：候选是否位于当前栈顶模态之后。旧版 primitives 没有该导出时返回 false。 */
  function isBehindModalNode(node) {
    try {
      return !!(primitives && typeof primitives.isBehindModal === 'function' &&
        primitives.isBehindModal(node) === true);
    } catch (error) {
      return false;
    }
  }

  function hasAttributeSafe(el, name) {
    try {
      return !!(el && typeof el.hasAttribute === 'function' && el.hasAttribute(name));
    } catch (error) {
      return false;
    }
  }

  function getAttributeSafe(el, name) {
    try {
      return el && typeof el.getAttribute === 'function' ? el.getAttribute(name) : null;
    } catch (error) {
      return null;
    }
  }

  // ---- probe：只读 DOM ----

  /**
   * 祖先/自身被 aria-hidden、inert 或折叠右侧面板隐藏的子树不算可见。
   * 弹窗内容常在 portal 里（无 offsetParent），不能用 offsetParent 判断它。
   */
  function isHiddenLayer(node) {
    let current = node;
    while (current && current.nodeType === 1 && current !== document.body) {
      try {
        if (current.hidden === true) return true;
        if (hasAttributeSafe(current, 'inert')) return true;
        if (getAttributeSafe(current, 'aria-hidden') === 'true') return true;
        if (hasAttributeSafe(current, 'data-sidebar-right-panel') &&
          !hasAttributeSafe(current, 'data-sidebar-right-open')) return true;
      } catch (error) {
        // 读不到属性时继续向上找。
      }
      current = current.parentElement;
    }
    return false;
  }

  function isVisible(el) {
    if (!el) return false;
    try {
      if (el.hidden === true) return false;
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (!style || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
      if (style.opacity !== undefined && style.opacity !== '' && Number(style.opacity) === 0) return false;
      if (!rect || !(rect.width > 0) || !(rect.height > 0)) return false;
      const position = String(style.position || '').trim();
      // 固定定位的 portal 菜单/弹层没有 offsetParent，不能据此判成隐藏。
      if (el.offsetParent === null && position !== 'fixed' && position !== 'sticky') return false;
      return !isHiddenLayer(el);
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
          current.hasAttribute('data-sidebar-scrollport') ||
          current.tagName === 'ASIDE')) return true;
      current = current.parentElement;
    }
    return false;
  }

  function insideRightPanel(node) {
    let current = node;
    while (current && current !== document.body) {
      try {
        if (current.hasAttribute &&
          (current.hasAttribute('data-sidebar-right-panel') ||
            current.hasAttribute('data-sidebar-right-session') ||
            current.hasAttribute('data-sidebar-right-open') ||
            current.hasAttribute('data-rightbar-col'))) return true;
      } catch (error) {
        // 读不到属性时继续向上找。
      }
      current = current.parentElement;
    }
    return false;
  }

  /** 指定层根内最靠上的可见 tab 组；主页面层要排除侧栏/右侧面板里的 tab。 */
  function visibleTabs(root, mainScope) {
    if (!CONFIG.tabs) return null;
    const lists = queryWithin(root, CONFIG.selectors.tabs);
    let best = null;
    for (let i = 0; i < lists.length; i += 1) {
      const list = lists[i];
      if (!isVisible(list)) continue;
      if (mainScope && (insideSidebar(list) || insideRightPanel(list) || isBehindModalNode(list))) continue;
      // 对话页的 对话/轨迹 是页面切换，不参与左右滑切 tab。
      if (list.hasAttribute('data-conversation-tabs') ||
        (typeof list.closest === 'function' && list.closest('[data-conversation-tabs]') !== null)) continue;
      const tabs = Array.prototype.filter.call(list.querySelectorAll('[role="tab"]'), isVisible);
      if (tabs.length < 2) continue;
      const top = list.getBoundingClientRect().top;
      if (best === null || top < best.top) best = { tabs, top };
    }
    return best;
  }

  /** 容器内最靠上的设置导航（至少 2 个可见按钮）。 */
  function settingsNavGroup(node) {
    if (!node) return null;
    const navs = queryWithin(node, 'nav');
    let best = null;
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

  /** 这个容器里有没有一组可切的设置分区（至少 2 个可见按钮）。 */
  function hasSettingsNav(node) {
    return settingsNavGroup(node) !== null;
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
    const nodes = queryAll('[role="dialog"]');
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
    const dialogs = queryAll('[role="dialog"][aria-modal="true"], [role="alertdialog"]');
    for (let i = dialogs.length - 1; i >= 0; i -= 1) {
      const dialog = dialogs[i];
      if (dialog !== settings && !dialog.contains(settings) && !insideSidebar(dialog) && isVisible(dialog)) {
        return dialog;
      }
    }
    return null;
  }

  /** 设置页把分区渲染成 nav 按钮，不是 role=tab。 */
  function visibleSettingsTabs(container) {
    if (!container) container = settingsRoot();
    if (container === null) return null;
    return settingsNavGroup(container);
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

  // DSH 0.4 紧凑布局的返回按钮没有 aria-label。仅识别隐藏列表旁详情栏的唯一按钮。
  const pluginListBack = '[data-compact] > [data-mobile][hidden] + div:not([hidden]) > div:first-child > button[type="button"]:only-child';

  /**
   * 可见的页面级返回入口（插件详情返回、设置子页返回、弹窗返回）。
   * [root] 用来限制搜索范围：设置页打开时只找设置面板里的返回，避免点到背后会话的按钮。
   */
  function pageBackButton(root) {
    const scope = root && typeof root.querySelectorAll === 'function' ? root : document;
    const mainScope = !root || root === document;
    const nodes = scope.querySelectorAll('[data-page-back], button[aria-label], [role="button"][aria-label], a[aria-label], ' + pluginListBack);
    let best = null;
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      const label = (node.getAttribute('aria-label') || '').trim();
      const isBack = node.hasAttribute('data-page-back') || /^(返回|Back)/i.test(label)
        || node.matches?.(pluginListBack);
      if (!isBack || !isVisible(node)) continue;
      if (mainScope && (insideSidebar(node) || insideRightPanel(node) || isBehindModalNode(node))) continue;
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

  // ---- 原生服务：ctx.layout / ctx.sidebarRight ----

  const services = { layout: null, sidebarRight: null, ctx: null };

  function bindServices(ctx) {
    services.ctx = ctx;
    if (!ctx || typeof ctx.inject !== 'function') {
      report('ctx.inject unavailable: DSH native services cannot be bound');
      return;
    }
    try {
      ctx.inject(['layout'], inner => {
        services.layout = inner && inner.layout ? inner.layout : null;
        capabilities.layout = !!(services.layout && typeof services.layout.toggleSidebar === 'function');
        if (!capabilities.layout) report('layout service is missing toggleSidebar()');
      });
    } catch (error) {
      report('ctx.inject(layout)', error);
    }
    try {
      ctx.inject(['sidebarRight'], inner => {
        services.sidebarRight = inner && inner.sidebarRight ? inner.sidebarRight : null;
        capabilities.sidebarRight = !!(services.sidebarRight && typeof services.sidebarRight.toggleExpanded === 'function');
        if (!capabilities.sidebarRight) report('sidebarRight service is missing toggleExpanded()');
      });
    } catch (error) {
      report('ctx.inject(sidebarRight)', error);
    }
  }

  /** 框架根节点：AppFrame 把 data-sidebar-collapsed 发布在它身上，供 CSS 与状态读取用。 */
  const FRAME_SEAT_SELECTOR = '[data-shell-bottom], [data-shell-leading], [data-shell-overlay]';

  function frameRoot() {
    const seats = queryAll(FRAME_SEAT_SELECTOR);
    for (let i = 0; i < seats.length; i += 1) {
      if (seats[i] && seats[i].parentElement) return seats[i].parentElement;
    }
    return null;
  }

  /** 'collapsed' | 'open' | 'unknown'（unknown = 状态不可读，按错误处理，不猜）。 */
  function leftSidebarState() {
    const root = frameRoot();
    if (root === null || typeof root.hasAttribute !== 'function') {
      report('left sidebar state unavailable: AppFrame root not found');
      return 'unknown';
    }
    return root.hasAttribute('data-sidebar-collapsed') ? 'collapsed' : 'open';
  }

  function toggleLeftSidebar() {
    const service = services.layout;
    if (!service || typeof service.toggleSidebar !== 'function') {
      report('layout.toggleSidebar() unavailable');
      return false;
    }
    try {
      service.toggleSidebar();
      return true;
    } catch (error) {
      report('layout.toggleSidebar()', error);
      return false;
    }
  }

  /** true / false / null（服务缺失或状态不可读）。 */
  function rightPanelState() {
    const service = services.sidebarRight;
    if (!service || typeof service.isExpanded !== 'function') return null;
    try {
      return service.isExpanded() === true;
    } catch (error) {
      report('sidebarRight.isExpanded()', error);
      return null;
    }
  }

  function toggleRightPanel() {
    const service = services.sidebarRight;
    if (!service || typeof service.toggleExpanded !== 'function') {
      report('sidebarRight.toggleExpanded() unavailable');
      return false;
    }
    try {
      const mounted = service.mounted && typeof service.mounted.getSnapshot === 'function'
        ? service.mounted.getSnapshot()
        : undefined;
      if (mounted === undefined) return false; // 没有在屏会话：能力不存在，不动作也不报错。
      service.toggleExpanded();
      return true;
    } catch (error) {
      report('sidebarRight.toggleExpanded()', error);
      return false;
    }
  }

  // ---- 顶层解析：一次导航只作用于当前最上层，不穿透到被覆盖的下层 ----

  function modalSelectorAvailable() {
    return !!(primitives && typeof primitives.modalSelector === 'string');
  }

  /**
   * 最上层可见模态。DSH 的 useModalLayer/closeTopModal 以最后一个
   * modalSelector 匹配元素为栈顶，所以这里也从后往前找。
   * 返回值：undefined = 无法判断（缺少 primitives.modalSelector），null = 没有模态。
   */
  function topModalElement() {
    if (!modalSelectorAvailable()) return undefined;
    const nodes = queryAll(primitives.modalSelector);
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      if (isVisible(nodes[i])) return nodes[i];
    }
    return null;
  }

  /** 模态根自身就是左侧栏（手机抽屉），不是仅包含在侧栏里的菜单。 */
  function isLeftSidebarSurface(node) {
    if (!node || node.nodeType !== 1) return false;
    try {
      if (getAttributeSafe(node, 'data-shortcut-modal') === 'sidebar') return true;
      if (hasAttributeSafe(node, 'data-sidebar') || hasAttributeSafe(node, 'data-sidebar-panel')) return true;
      if (node.tagName === 'ASIDE' &&
        (getAttributeSafe(node, 'role') === 'dialog' || getAttributeSafe(node, 'aria-modal') === 'true')) return true;
    } catch (error) {
      // 节点属性读不到时按普通模态处理。
    }
    return false;
  }

  function rightPanelRoot() {
    const open = queryAll('[data-sidebar-right-open]');
    for (let i = open.length - 1; i >= 0; i -= 1) {
      if (isVisible(open[i])) return open[i];
    }
    const panels = queryAll('[data-sidebar-right-panel]');
    for (let i = panels.length - 1; i >= 0; i -= 1) {
      if (isVisible(panels[i])) return panels[i];
    }
    return null;
  }

  /**
   * 当前最上层：顶部模态（设置/确认框/菜单/抽屉） > 设置根 > 右侧面板 > 左侧栏 > 主页面。
   * 状态不可读时返回 unknown，让调用方报错而不是穿透去操作下层。
   */
  function resolveLayer() {
    const modal = topModalElement();
    if (modal === undefined) {
      return { kind: 'unknown', modal: true, root: null, reason: 'modal selector unavailable' };
    }
    if (modal !== null) {
      if (isLeftSidebarSurface(modal)) return { kind: 'left', modal: true, root: modal };
      return { kind: 'modal', modal: true, root: modal };
    }

    const settings = settingsRoot();
    if (settings !== null) return { kind: 'settings', modal: false, root: settings };

    const right = rightPanelState();
    if (right === null && capabilities.sidebarRight) {
      return { kind: 'unknown', modal: false, root: null, reason: 'right panel state unavailable' };
    }
    if (right === true) return { kind: 'right', modal: false, root: rightPanelRoot() };

    const left = leftSidebarState();
    if (left === 'unknown') {
      return { kind: 'unknown', modal: false, root: null, reason: 'left sidebar state unavailable' };
    }
    if (left === 'open') return { kind: 'left', modal: false, root: null };
    return { kind: 'main', modal: false, root: document };
  }

  function modalTabGroup(root) {
    const settings = settingsNavGroup(root);
    if (settings !== null) return settings;
    return visibleTabs(root, false);
  }

  function switchTabGroup(group, direction) {
    if (group === null) return 'none';
    const index = activeTabIndex(group.tabs);
    // 右滑去左边的 tab，左滑去右边的 tab。
    const next = direction === 'right' ? index - 1 : index + 1;
    if (next < 0 || next >= group.tabs.length) return 'edge';
    const target = group.tabs[next];
    target.click();
    try {
      revealTab(target);
    } catch (error) {
      // 分区已经切过去了；露出来只是锦上添花。
    }
    return 'handled';
  }

  // ---- 模态层：primitives 的 useModalLayer 栈（设置、确认框、抽屉、菜单） ----

  function modalLayerCount() {
    if (!primitives || typeof primitives.modalSelector !== 'string') return -1;
    return queryAll(primitives.modalSelector).length;
  }

  function closeTopModal() {
    const count = modalLayerCount();
    if (count < 0) {
      report('primitives.modalSelector unavailable');
      return false;
    }
    if (count === 0) return false;
    if (typeof primitives.closeTopModal !== 'function') {
      report('primitives.closeTopModal unavailable');
      return false;
    }
    try {
      // DSH 当前返回 void；显式返回 false 的宿主表示没有关掉栈顶，不能当作成功。
      return primitives.closeTopModal(document) !== false;
    } catch (error) {
      report('primitives.closeTopModal()', error);
      return false;
    }
  }

  // ---- 返回提示：原生 <Toast> 挂在 shell.overlay 插槽 ----

  const toastState = { version: 0, text: '', listeners: new Set() };

  function toastSubscribe(listener) {
    toastState.listeners.add(listener);
    return () => {
      toastState.listeners.delete(listener);
    };
  }

  function toastNotify() {
    toastState.listeners.forEach(listener => {
      try {
        listener();
      } catch (error) {
        report('toast listener', error);
      }
    });
  }

  function dismissToast() {
    toastState.text = '';
    toastState.version += 1;
    toastNotify();
  }

  function showBackToast() {
    if (!React || !primitives || typeof primitives.Toast !== 'function') {
      report('toast unavailable: react/primitives missing, back confirmation not shown');
      return false;
    }
    if (!capabilities.toast) {
      report('toast unavailable: shell.overlay registration missing, back confirmation not shown');
      return false;
    }
    toastState.text = CONFIG.backToast || defaultBackToast();
    toastState.version += 1;
    toastNotify();
    return true;
  }

  function DeckTouchToastHost() {
    React.useSyncExternalStore(toastSubscribe, () => toastState.version);
    if (!toastState.text) return null;
    return React.createElement(primitives.Toast, {
      key: toastState.version,
      text: toastState.text,
      onDone: dismissToast,
    });
  }

  function installToast(ctx) {
    if (!React || !primitives || typeof primitives.Toast !== 'function') {
      report('toast registration skipped: react/primitives unavailable');
      return;
    }
    if (!ctx || !ctx.slots || typeof ctx.slots.inject !== 'function' || typeof ctx.slots.register !== 'function') {
      report('toast registration skipped: ctx.slots unavailable');
      return;
    }
    if (typeof ctx.effect !== 'function') {
      report('toast registration skipped: ctx.effect unavailable');
      return;
    }
    try {
      ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'dsh-deck-touch.back-toast',
      }, DeckTouchToastHost)), 'dsh-deck-touch: back toast');
      capabilities.toast = true;
    } catch (error) {
      report('register shell.overlay toast', error);
      capabilities.toast = false;
    }
  }

  // ---- act：唯一的副作用段 ----

  /**
   * 这次滑动是否从指定半区起手（左半区 x < 视口中线，右半区 x >= 视口中线）。
   * 拿不到起手坐标（旧宿主直接调用契约、没有 pointerdown）或量不到视口宽度时，
   * 保持旧行为允许打开，避免原生手势因缺坐标整体失效。
   */
  function startedFromHalf(detail, half) {
    let x = null;
    if (detail && typeof detail === 'object' &&
      typeof detail.startX === 'number' && Number.isFinite(detail.startX)) {
      x = detail.startX;
    } else if (typeof pointerOrigin.x === 'number' && Number.isFinite(pointerOrigin.x)) {
      x = pointerOrigin.x;
    }
    if (x === null) return true;
    const width = Number(window.innerWidth) ||
      Number(document.documentElement && document.documentElement.clientWidth) || 0;
    if (!(width > 0)) return true;
    return half === 'left' ? x < width / 2 : x >= width / 2;
  }

  function swipe(direction, detail) {
    if (state.disposed || (direction !== 'left' && direction !== 'right')) return 'none';
    try {
      const layer = resolveLayer();
      if (layer.kind === 'unknown') {
        report('swipe: ' + (layer.reason || 'top layer unavailable'));
        return 'error';
      }

      if (layer.kind === 'modal') {
        // 只操作最上层模态内部；没有可切 tab 就停住，绝不碰被它盖住的页面或侧栏。
        return switchTabGroup(modalTabGroup(layer.root), direction) === 'handled' ? 'handled' : 'none';
      }

      if (layer.kind === 'settings') {
        if (settingsPrompt(layer.root) !== null) return 'none';
        return switchTabGroup(visibleSettingsTabs(layer.root), direction) === 'handled' ? 'handled' : 'none';
      }

      if (layer.kind === 'right') return toggleRightPanel() ? 'handled' : 'error';
      if (layer.kind === 'left') return toggleLeftSidebar() ? 'handled' : 'error';

      // 主页面：先切本页面自己的 tab；到两端后再按方向开侧栏。
      const group = visibleTabs(null, true);
      if (group !== null && switchTabGroup(group, direction) === 'handled') return 'handled';

      // 两侧都关着：只在对应半区起手才打开——左半区右滑开左栏，右半区左滑开右侧面板。
      if (direction === 'right') {
        if (!startedFromHalf(detail, 'left')) return 'none';
        return toggleLeftSidebar() ? 'handled' : 'error';
      }
      if (!capabilities.sidebarRight) {
        // 该 DSH 没装右面板：能力不存在，不算错误。
        return 'none';
      }
      if (!startedFromHalf(detail, 'right')) return 'none';
      return toggleRightPanel() ? 'handled' : 'error';
    } catch (error) {
      report('swipe', error);
      return 'error';
    }
  }

  // DSH panels share one slot, including panels contributed by third-party plugins.
  // Its New Session button prefers the current project, so pass the registry's default explicitly.
  function leaveMainPanel() {
    const { layout, ctx } = services;
    const panel = layout?.panelInfo?.getSnapshot()?.activePanelId;
    if (panel == null) return 'none';
    const workspaces = ctx.get('workspaces');
    const ui = ctx.get('uiWorkspace');
    if (!workspaces?.initializeDefault || !ui?.startSession) {
      layout.selectPanel(null);
      return 'handled';
    }
    const signal = layout.beginNavigation();
    const current = () => !state.disposed && services.ctx === ctx && !signal.aborted &&
      layout.panelInfo.getSnapshot().activePanelId === panel;
    workspaces.initializeDefault(signal).then(workspace => {
      // A deleted default stays deleted. Let DSH choose the current/recent project in that case.
      if (current()) ui.startSession(workspace?.workspaceId);
    }).catch(error => {
      if (!current()) return;
      report('default workspace', error);
      layout.selectPanel(null);
    });
    return 'handled';
  }

  function back() {
    if (state.disposed) return 'none';
    try {
      const layer = resolveLayer();
      if (layer.kind === 'unknown') {
        report('back: ' + (layer.reason || 'top layer unavailable'));
        return 'error';
      }

      // 1. 顶部模态（设置、确认框、菜单、抽屉）：只关最上层，关不掉也不能穿透到下层。
      if (layer.modal) {
        if (closeTopModal()) return 'handled';
        report('back: topmost modal could not be closed');
        return 'error';
      }

      // 2. 非模态设置根（旧宿主兼容）：只找本层返回控件。
      if (layer.kind === 'settings') {
        return clickPageBack(layer.root) ? 'handled' : 'none';
      }

      // 3. 展开的侧栏：只收当前这一层，不操作侧栏覆盖的主页面。
      if (layer.kind === 'right') return toggleRightPanel() ? 'handled' : 'error';
      if (layer.kind === 'left') return toggleLeftSidebar() ? 'handled' : 'error';

      // 4. 主页面自己的返回控件（插件详情、设置子页）。
      return clickPageBack(null) ? 'handled' : leaveMainPanel();
    } catch (error) {
      report('back', error);
      return 'error';
    }
  }

  // ---- adapters：输入层。每个适配器独立、可开关、可还原，互不依赖。 ----

  const state = {
    hostBack: null,
    history: null,
    gestures: null,
    pointerTracker: null,
    disposed: true,
  };

  function hostBackPresent() {
    try {
      return typeof window.__dshNavigationBack === 'function';
    } catch (error) {
      return false;
    }
  }

  /** 宿主壳自己管手势/返回（Deck、dsh-mobile-apk、Android WebView）：浏览器返回适配器不接管。 */
  function hostOwnsBack() {
    try {
      return typeof window.DeckShellBridge?.captureHorizontal === 'function' ||
        typeof window.__dshNavigationBack === 'function' ||
        typeof window.__dshBack === 'function' ||
        typeof window.__dshBackDepth === 'number' ||
        (typeof navigator !== 'undefined' && /;\s*wv[);]/.test(navigator.userAgent));
    } catch (error) {
      report('host back probe', error);
      return true;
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
        report('host back', error);
        result = 'error';
      }
      if (result === 'handled') return 'handled';
      return previous.apply(this, arguments);
    };
    try {
      window.__dshNavigationBack = wrapped;
      state.hostBack = { previous, wrapped };
    } catch (error) {
      report('install host back', error);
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

  // ---- 浏览器返回：History API 哨兵 + 原生 Toast 二次确认 ----

  const HISTORY_MARK = '__dshDeckTouch';
  let armed = false;

  function browserBackWanted() {
    if (CONFIG.browserBack === 'off') return false;
    if (CONFIG.browserBack === 'trap') return true;
    return !hostOwnsBack();
  }

  function historyState() {
    try {
      return window.history && typeof window.history === 'object' ? window.history.state : null;
    } catch (error) {
      return null;
    }
  }

  function markedHistory(stateValue) {
    return !!(stateValue && typeof stateValue === 'object' && stateValue[HISTORY_MARK] === true);
  }

  /** 补一条带标记的历史条目；已经有标记就不重复补。失败返回 false 并记录错误。 */
  function armHistory() {
    if (markedHistory(historyState())) return true;
    try {
      if (!window.history || typeof window.history.pushState !== 'function') {
        report('history.pushState unavailable: browser back is not taken over');
        return false;
      }
      const base = historyState();
      const next = Object.assign({}, base && typeof base === 'object' ? base : {});
      next[HISTORY_MARK] = true;
      window.history.pushState(next, '');
      return true;
    } catch (error) {
      report('history.pushState', error);
      return false;
    }
  }

  function onPopState() {
    if (state.disposed) return;
    const wasArmed = armed;
    armed = false;
    let result = 'error';
    try {
      result = back();
    } catch (error) {
      report('back', error);
      result = 'error';
    }
    if (result === 'handled') {
      armed = armHistory();
      return;
    }
    if (!wasArmed) return;
    // 根页面：弹原生 Toast 让用户确认；下一次返回交给浏览器原生（离开/关标签页）。
    showBackToast();
  }

  function rearmOnInteraction() {
    if (state.disposed || armed) return;
    armed = armHistory();
  }

  function installHistoryBack() {
    if (state.history || state.disposed) return;
    if (!browserBackWanted()) return;
    if (!armHistory()) return;
    armed = true;
    try {
      window.addEventListener('popstate', onPopState);
      document.addEventListener('pointerdown', rearmOnInteraction, true);
      document.addEventListener('keydown', rearmOnInteraction, true);
      state.history = { onPopState, rearmOnInteraction };
      capabilities.browserBack = true;
    } catch (error) {
      report('install browser back', error);
      try {
        window.removeEventListener('popstate', onPopState);
      } catch (cleanupError) {
        // 卸载失败无需二次处理。
      }
      state.history = null;
      capabilities.browserBack = false;
    }
  }

  // ---- gestures：只有确认没有别的宿主手势时才自持 ----

  const GESTURE_EDGE = 24;
  const GESTURE_MIN = 48;
  const GESTURE_RATIO = 1.5;
  const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'tel', 'url', 'password', 'number']);
  const GESTURE_BLOCKED = 'input[type="range"], [role="slider"], .xterm, ' +
    '[contenteditable=""], [contenteditable="true" i], [contenteditable="plaintext-only" i]';

  function gesturesDisabled() {
    if (CONFIG.gestures === false) return true;
    if (CONFIG.gestures === true) return false;
    if (hostOwnsBack()) return true;
    const root = document.documentElement;
    return !!(root && root.dataset && root.dataset.deckTouchGestures === 'off');
  }

  /**
   * 这次横向拖动是否归页面（滑杆、时间轴 scrubber、横向滚动容器、xterm…）。
   * 插件自己的手势和宿主的原生手势共用这一份判断：原生 EdgeGestureHost 通过
   * DeckShellBridge.captureHorizontal 在 pointerdown 时读取，插件手势在 touchstart 时直接丢弃。
   */
  const HORIZONTAL_TARGETS = 'input[type="range"], [role="slider"], [data-horizontal-drag]';

  function pageOwnsHorizontal(node) {
    if (!node || node.nodeType !== 1) return false;
    try {
      // input.type 已把缺省或未知类型规范成 text；按钮、复选框等仍可起手导航。
      if (node.tagName === 'TEXTAREA' ||
          (node.tagName === 'INPUT' && TEXT_INPUT_TYPES.has(node.type))) return true;
      const control = node.closest?.(GESTURE_BLOCKED);
      if (control) {
        // DSH's empty composer can span most of a short viewport. A blank,
        // unfocused editor has no caret or text to drag. Keep actual editing,
        // inline attachments, selections and other draggable controls local.
        if (!hasAttributeSafe(control, 'data-composer-input') ||
            control.contains(document.activeElement) || control.textContent ||
            control.querySelector('img, video, [contenteditable="false"]') ||
            window.getSelection?.()?.isCollapsed === false) return true;
      }
    } catch (error) {
      // Unexpected editor state must never steal a text-selection gesture.
      return true;
    }
    let current = node;
    while (current && current.nodeType === 1 && current !== document.body) {
      try {
        if (typeof current.matches === 'function' && current.matches(HORIZONTAL_TARGETS)) return true;
        const style = window.getComputedStyle(current);
        const action = String(style.touchAction || 'auto').trim();
        if (action === 'none' || action === 'pan-x' || action === 'pan-x pan-y') return true;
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

  /**
   * 记录每次触摸的起手位置：原生宿主调用 swipe(direction) 不带坐标，
   * 靠这里记下的 clientX 判断起手半区。存在 DeckShellBridge 时同时上报横向归属。
   */
  const pointerOrigin = { x: null };

  function installPointerTracking() {
    if (state.pointerTracker || state.disposed) return;
    const onPointerDown = function (event) {
      if (state.disposed) return;
      if (event && event.isPrimary === false) return;
      if (event && event.pointerType !== 'mouse' &&
        typeof event.clientX === 'number' && Number.isFinite(event.clientX)) {
        pointerOrigin.x = event.clientX;
      }
      let bridge = null;
      try {
        bridge = window.DeckShellBridge;
      } catch (error) {
        bridge = null;
      }
      if (!bridge || typeof bridge.captureHorizontal !== 'function') return;
      const target = event && event.target ? event.target : document.body;
      try {
        window.DeckShellBridge.captureHorizontal(pageOwnsHorizontal(target));
      } catch (error) {
        report('DeckShellBridge.captureHorizontal', error);
      }
    };
    try {
      document.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
      state.pointerTracker = onPointerDown;
    } catch (error) {
      report('install pointer tracking', error);
      state.pointerTracker = null;
    }
  }

  function gestureSurface(node) {
    if (!node || node.nodeType !== 1) return false;
    if (pageOwnsHorizontal(node)) return false;
    try {
      const selection = window.getSelection && window.getSelection();
      if (selection && String(selection.toString()).length > 0) return false;
    } catch (error) {
      // 选区 API 不可用时按"没有选中"处理。
    }
    return true;
  }

  function installGestures() {
    if (state.gestures || state.disposed) return;
    if (gesturesDisabled()) return;
    let touch = false;
    try {
      touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    } catch (error) {
      touch = false;
    }
    if (!touch && CONFIG.gestures !== true) return;
    let drag = null;
    function reset() { drag = null; }
    function start(point, target, id) {
      reset();
      if (state.disposed || gesturesDisabled() || !point || !gestureSurface(target)) return;
      const width = window.innerWidth || document.documentElement?.clientWidth || 0;
      if (point.clientX < GESTURE_EDGE || (width > 0 && point.clientX > width - GESTURE_EDGE)) return;
      drag = { id, x: point.clientX, y: point.clientY, claimed: false };
    }
    function move(point, id, event) {
      if (!drag || drag.id !== id || !point || event.defaultPrevented) return reset();
      const dx = Math.abs(point.clientX - drag.x);
      const dy = Math.abs(point.clientY - drag.y);
      if (Math.max(dx, dy) < 10) return;
      if (dx < dy * GESTURE_RATIO || (id !== 'mouse' && !event.cancelable)) return reset();
      drag.claimed = true;
      if (id !== 'mouse') event.preventDefault();
    }
    function finish(point, id) {
      const start = drag;
      reset();
      if (!start?.claimed || start.id !== id || !point || gesturesDisabled() || document.hidden) return;
      const dx = point.clientX - start.x;
      if (Math.abs(dx) < GESTURE_MIN || Math.abs(dx) < Math.abs(point.clientY - start.y) * GESTURE_RATIO) return;
      swipe(dx > 0 ? 'right' : 'left', { startX: start.x });
    }
    const single = list => list?.length === 1 ? list[0] : null;
    const listeners = [
      [document, 'touchstart', event => {
        const point = single(event.touches);
        start(point, event.target, point?.identifier);
      }, { passive: true }],
      [document, 'touchmove', event => {
        const point = single(event.touches);
        move(point, point?.identifier, event);
      }, { passive: false }],
      [document, 'touchend', event => {
        const point = event.touches?.length === 0 ? single(event.changedTouches) : null;
        finish(point, point?.identifier);
      }, { passive: true }],
      [document, 'touchcancel', reset, { passive: true }],
      [document, 'visibilitychange', reset],
      [window, 'blur', reset],
      [window, 'pagehide', reset],
    ];
    if (CONFIG.gestures === true) {
      listeners.push(
        [document, 'mousedown', event => {
          if (!drag && event.button === 0) start(event, event.target, 'mouse');
        }],
        [document, 'mousemove', event => {
          if (drag?.id === 'mouse') move(event, 'mouse', event);
        }],
        [document, 'mouseup', event => {
          if (drag?.id === 'mouse') finish(event, 'mouse');
        }],
      );
    }
    state.gestures = listeners;
    try {
      for (const [target, name, handler, options] of listeners) target.addEventListener(name, handler, options);
    } catch (error) {
      teardownGestures();
      report('install gestures', error);
    }
  }

  function teardownGestures() {
    for (const [target, name, handler, options] of state.gestures || []) {
      target.removeEventListener(name, handler, options);
    }
    state.gestures = null;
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
          capabilities
        }),
        configurable: true,
        writable: false,
        enumerable: false
      });
      const info = Object.freeze({
        plugin: 'dsh-deck-touch',
        contract: CONTRACT_VERSION,
        config: CONFIG,
        capabilities,
        errors,
        dispose,
      });
      Object.defineProperty(window, '__deckTouch', {
        value: info,
        configurable: true,
        writable: false,
        enumerable: false
      });
    } catch (error) {
      report('install navigation', error);
    }
  }

  function dispose() {
    if (state.disposed) return;
    state.disposed = true;
    teardownGestures();
    if (state.pointerTracker) {
      try {
        document.removeEventListener('pointerdown', state.pointerTracker, true);
      } catch (error) {
        // 卸载期失败不阻塞其它适配器还原。
      }
      state.pointerTracker = null;
    }
    pointerOrigin.x = null;
    if (state.history) {
      try {
        window.removeEventListener('popstate', state.history.onPopState);
        document.removeEventListener('pointerdown', state.history.rearmOnInteraction, true);
        document.removeEventListener('keydown', state.history.rearmOnInteraction, true);
      } catch (error) {
        // 宿主已卸载 window：无需处理。
      }
      state.history = null;
    }
    restoreHostBack();
    if (window.DeckShellNav?.swipe === swipe) delete window.DeckShellNav;
    if (window.__deckTouch?.dispose === dispose) delete window.__deckTouch;
    services.ctx = services.layout = services.sidebarRight = null;
    capabilities.layout = capabilities.sidebarRight = capabilities.toast = capabilities.browserBack = false;
    armed = false;
    dismissToast();
  }

  function apply(ctx) {
    if (!state.disposed) return dispose;
    state.disposed = false;
    installNavigation();
    installHostBack();
    installPointerTracking();
    installHistoryBack();
    installGestures();
    bindServices(ctx);
    installToast(ctx);
    return dispose;
  }

  return { apply, inject };
}});
