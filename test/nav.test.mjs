// dsh-deck-touch 的导航路由单测：vm + 假 DOM，验证 DSH 原生服务、模态层与返回提示。
//   npm test
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')

const MODAL_SELECTOR = '[role="dialog"][aria-modal="true"], [data-menu-popup], [role="menu"]'
const FRAME_SEATS = '[data-shell-bottom], [data-shell-leading], [data-shell-overlay]'
const BACK_TOAST_ZH = '再次点击返回上一页'

function button(options = {}) {
  const el = {
    offsetParent: options.visible === false ? null : {},
    parentElement: options.parent ?? null,
    tagName: 'BUTTON',
    clicks: 0,
    label: options.label ?? '',
    text: options.text ?? '',
    back: options.back === true,
    dismiss: options.dismiss === true,
    expanded: options.expanded === undefined ? null : options.expanded,
    entry: options.entry === true,
    role: options.role ?? null,
    selected: options.selected === true,
    current: options.current === true,
    pressed: options.pressed === true,
    active: options.active === true,
    className: options.className ?? '',
    top: options.top ?? 0,
    nodeType: 1,
    scrolls: [],
    rect: options.rect ?? null,
    scrollThrows: options.scrollThrows === true,
    overflowX: options.overflowX ?? 'visible',
    overflowY: options.overflowY ?? 'visible',
    getAttribute(name) {
      if (name === 'aria-label') return this.label
      if (name === 'aria-expanded') return this.expanded === null ? null : (this.expanded ? 'true' : 'false')
      if (name === 'role') return this.role
      if (name === 'aria-selected') return this.selected ? 'true' : null
      if (name === 'aria-current') return this.current ? 'true' : null
      if (name === 'aria-pressed') return this.pressed ? 'true' : null
      if (name === 'data-active') return this.active ? 'true' : null
      return null
    },
    hasAttribute(name) {
      if (name === 'data-page-back') return this.back
      if (name === 'data-dismiss') return this.dismiss
      if (name === 'aria-expanded') return this.expanded !== null
      if (name === 'data-plugin-entry') return this.entry
      return false
    },
    getBoundingClientRect() {
      return this.rect ?? { top: this.top, left: 0, right: 10, bottom: this.top + 10, width: 10, height: 10 }
    },
    click() { this.clicks += 1 },
    scrollIntoView(options) {
      this.scrolls.push(options)
      if (this.scrollThrows) throw new Error('scrollIntoView is not supported')
    },
  }
  return el
}

function tablist(tabs, parent = null, options = {}) {
  return {
    offsetParent: {},
    conversation: options.conversation === true,
    parentElement: parent,
    tagName: 'DIV',
    tabs,
    getAttribute() { return null },
    hasAttribute(name) { return name === 'data-conversation-tabs' ? this.conversation : false },
    closest(selector) { return selector === '[data-conversation-tabs]' && this.conversation ? this : null },
    getBoundingClientRect() { return { top: 0, left: 0, width: 100, height: 20 } },
    querySelectorAll(selector) { return selector === '[role="tab"]' ? this.tabs : [] },
  }
}

function surface(options = {}) {
  const attrs = options.attrs ?? {}
  const el = {
    nodeType: 1,
    tagName: options.tagName ?? 'DIV',
    offsetParent: options.visible === false ? null : {},
    parentElement: options.parent ?? null,
    hidden: options.hidden === true,
    position: options.position ?? 'relative',
    getAttribute(name) {
      if (name === 'aria-hidden' && options.ariaHidden !== undefined) return options.ariaHidden ? 'true' : null
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null
    },
    hasAttribute(name) {
      if (name === 'aria-hidden' && options.ariaHidden !== undefined) return options.ariaHidden === true
      return Object.prototype.hasOwnProperty.call(attrs, name)
    },
    getBoundingClientRect() {
      return options.rect ?? { top: 0, left: 0, right: 400, bottom: 300, width: 400, height: 300 }
    },
    contains(node) {
      let current = node
      while (current) {
        if (current === el) return true
        current = current.parentElement ?? null
      }
      return false
    },
    querySelectorAll(selector) {
      return options.query ? options.query(selector) : []
    },
    querySelector(selector) {
      const found = this.querySelectorAll(selector)
      return found.length > 0 ? found[0] : null
    },
    closest() { return null },
  }
  return el
}

function navSurface(buttons) {
  const nav = surface({
    query(selector) { return selector.includes('button') ? buttons : [] },
  })
  buttons.forEach(el => { el.parentElement = nav })
  return nav
}

function modalSurface(options = {}) {
  const tabs = options.tabs ?? null
  const tabButtons = tabs === null ? [] : tabs.map((spec, index) => button({
    label: spec.label ?? '',
    selected: index === (options.active ?? 0),
    top: index,
  }))
  const lists = tabs === null ? [] : [tablist(tabButtons, null, {})]
  const navButtons = options.nav === undefined ? [] : options.nav.map(spec => button({
    label: spec.label ?? '',
    current: spec.current === true,
    selected: spec.selected === true,
  }))
  const nav = options.nav === undefined ? null : navSurface(navButtons)
  const el = surface({
    attrs: options.attrs,
    position: options.position,
    visible: options.visible,
    query(selector) {
      if (selector === 'nav') return nav === null ? [] : [nav]
      if (selector === '[role="tablist"]' || selector.includes('tablist')) return lists
      if (selector.includes('data-page-back')) return options.backs ?? []
      return []
    },
  })
  return { element: el, tabs: tabButtons, navButtons }
}

function setup(options = {}) {
  const state = {
    tablists: [],
    backs: [],
    modalElements: [],
    rightPanels: [],
    calls: { closeTop: 0, layoutToggle: 0, rightToggle: 0, historyBack: 0 },
    registered: [],
    winListeners: new Map(),
    docListeners: new Map(),
    leftCollapsed: options.leftCollapsed !== false,
    rightExpanded: options.rightExpanded === true,
    modal: options.modal === true,
    prompt: null,
    settings: null,
    seat: null,
    frame: null,
    tabsSelector: (options.config && options.config.selectors && options.config.selectors.tabs) || '[role="tablist"]',
  }
  const body = { tagName: 'BODY', parentElement: null, hasAttribute() { return false } }
  if (options.tabs) {
    const tabs = options.tabs.map((spec, index) => button({ label: spec.label ?? '', selected: index === (options.active ?? 0), top: index }))
    state.tablists.push(tablist(tabs, body, { conversation: options.conversationTabs === true }))
    state.tabs = tabs
  }
  if (options.backs) {
    state.backs = options.backs.map(spec => button({ label: spec.label, visible: spec.visible !== false, top: spec.top ?? 0 }))
  }
  if (options.settings) {
    const settingsButtons = options.settings
    const settingsNav = {
      offsetParent: {},
      parentElement: null,
      nodeType: 1,
      overflowX: 'auto',
      overflowY: 'hidden',
      scrollWidth: 600,
      clientWidth: 300,
      scrollHeight: 60,
      clientHeight: 60,
      getAttribute() { return null },
      hasAttribute() { return false },
      getBoundingClientRect() { return { top: 0, left: 0, right: 300, bottom: 60, width: 300, height: 60 } },
      querySelectorAll(selector) { return selector.includes('button') ? settingsButtons : [] },
    }
    state.settings = {
      offsetParent: {},
      parentElement: null,
      getAttribute() { return null },
      hasAttribute() { return false },
      getBoundingClientRect() { return { top: 0, left: 0, width: 400, height: 300 } },
      querySelector() { return null },
      querySelectorAll(selector) {
        if (selector === 'nav') return [settingsNav]
        if (selector.includes('button, [role="button"]')) return state.settingsClose ?? []
        if (selector.includes('data-page-back')) return state.settingsBacks ?? []
        return []
      },
    }
    state.settingsButtons = settingsButtons
    settingsButtons.forEach(el => { el.parentElement = settingsNav })
    state.settingsBacks = (options.settingsBacks ?? []).map(spec => button({ label: spec.label ?? '返回', top: spec.top ?? 0 }))
    state.settingsClose = (options.settingsClose ?? []).map(spec => button({ label: spec.label ?? '关闭' }))
  }
  if (options.settingsPrompt) {
    state.prompt = button({ label: '关闭' })
    state.prompt.contains = () => false
  }
  const frame = {
    hasAttribute(name) { return name === 'data-sidebar-collapsed' ? state.leftCollapsed : false },
    getAttribute() { return null },
  }
  state.frame = frame
  state.seat = { parentElement: frame }
  state.modalElements = options.modalElements ?? (options.modal ? [modalSurface().element] : [])
  state.modalElement = options.modalElement ?? (state.modalElements.length > 0 ? state.modalElements[state.modalElements.length - 1] : null)

  const services = options.services ?? {}
  const layout = services.layout === null ? null : (services.layout ?? {
    toggleSidebar() { state.calls.layoutToggle += 1 },
  })
  const sidebarRight = services.sidebarRight === null ? null : (services.sidebarRight ?? {
    isExpanded() { return state.rightExpanded },
    mounted: { getSnapshot() { return 'session-1' } },
    toggleExpanded() { state.calls.rightToggle += 1; state.rightExpanded = !state.rightExpanded },
  })
  const serviceTable = { layout, sidebarRight }

  const React = {
    createElement(type, props) { return { type, props } },
    useSyncExternalStore(subscribe, get) { return get() },
  }
  const primitives = {
    Toast: function Toast() {},
    closeTopModal() {
      state.calls.closeTop += 1
      if (options.closeTopFails === true) return false
      state.modal = false
      if (state.modalElements.length > 0) state.modalElements.pop()
      return true
    },
    modalSelector: MODAL_SELECTOR,
  }

  const document = {
    body,
    documentElement: { dataset: {}, clientWidth: 800 },
    hidden: false,
    addEventListener(type, fn) { state.docListeners.set(type, fn) },
    removeEventListener(type, fn) { if (state.docListeners.get(type) === fn) state.docListeners.delete(type) },
    dispatchEvent() {},
    querySelectorAll(selector) {
      if (selector === MODAL_SELECTOR) return state.modalElements
      if (selector === FRAME_SEATS) return [state.seat]
      if (selector === '[data-sidebar-right-open]') {
        return state.rightPanels.filter(el => el.hasAttribute('data-sidebar-right-open'))
      }
      if (selector === '[data-sidebar-right-panel]') {
        return state.rightPanels.filter(el => el.hasAttribute('data-sidebar-right-panel'))
      }
      if (selector === state.tabsSelector || selector.includes('tablist')) return state.tablists
      if (selector.includes('data-page-back')) return state.backs
      if (selector.includes('alertdialog')) return state.prompt ? [state.prompt] : []
      if (selector.includes('data-shortcut-modal') || selector === '[role="dialog"]') {
        return state.settings ? [state.settings] : []
      }
      return []
    },
  }
  const window = {
    __ModuleLoader__: { load(module) { state.factory = module.factory } },
    console: { error() {} },
    innerWidth: 800,
    matchMedia() { return { matches: false } },
    getComputedStyle(node) {
      return {
        display: 'block',
        visibility: 'visible',
        position: (node && node.position) || 'relative',
        overflowX: (node && node.overflowX) || 'visible',
        overflowY: (node && node.overflowY) || 'visible',
      }
    },
    getSelection() { return { toString() { return '' } } },
    history: { state: null, pushed: [], pushState(value) { this.state = value; this.pushed.push(value) }, back() { state.calls.historyBack += 1 } },
    addEventListener(type, fn) { state.winListeners.set(type, fn) },
    removeEventListener(type, fn) { if (state.winListeners.get(type) === fn) state.winListeners.delete(type) },
  }
  if (options.hostBack) window.__dshNavigationBack = options.hostBack
  if (options.config) window.__deckTouchConfig = options.config
  const navigator = { language: options.language ?? 'zh-CN', userAgent: 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36' }
  const fakeRequire = spec => {
    if (options.requireThrows === true) throw new Error('module ' + spec + ' is not available')
    if (spec === 'react') return React
    if (spec === '@deepseek-ai/dsh-client-ui-primitives') return primitives
    throw new Error('unexpected require ' + spec)
  }
  const sandbox = { window, document, navigator, require: fakeRequire, Object, Array, JSON, console }
  vm.runInNewContext(source, sandbox, { filename: 'dsh-deck-touch/lib/client.js' })
  const ctx = {
    get(name) { return services[name] },
    inject(deps, callback) {
      for (const name of deps) {
        const value = serviceTable[name]
        if (value) callback({ [name]: value })
      }
    },
    slots: {
      inject(name, fn) {
        const disposer = fn()
        return typeof disposer === 'function' ? disposer : () => {}
      },
      register(spec, component) {
        state.registered.push({ spec, component })
        return () => {}
      },
    },
    effect(fn) {
      const disposer = fn()
      return typeof disposer === 'function' ? disposer : () => {}
    },
  }
  const module = state.factory(fakeRequire)
  module.apply(ctx)
  return {
    nav: window.DeckShellNav,
    window,
    document,
    state,
    module,
    toast() {
      const registered = state.registered.find(row => row.spec && row.spec.name === 'shell.overlay')
      return registered ? registered.component() : null
    },
    firePopState() {
      // 浏览器回到上一条历史：我们的哨兵条目的 state 已被弹出。
      window.history.state = null
      const fn = state.winListeners.get('popstate')
      if (fn) fn({})
    },
    firePointerDown() {
      const fn = state.docListeners.get('pointerdown')
      if (fn) fn({})
    },
  }
}

test('右滑：左栏折叠时用原生 layout 展开', () => {
  const { nav, state } = setup({ leftCollapsed: true })
  assert.equal(nav.swipe('right'), 'handled')
  assert.equal(state.calls.layoutToggle, 1)
})

test('右滑：显式起手位置在右半区时不打开左栏，在左半区才打开', () => {
  const right = setup({ leftCollapsed: true })
  assert.equal(right.nav.swipe('right', { startX: 600 }), 'none')
  assert.equal(right.state.calls.layoutToggle, 0)
  const left = setup({ leftCollapsed: true })
  assert.equal(left.nav.swipe('right', { startX: 100 }), 'handled')
  assert.equal(left.state.calls.layoutToggle, 1)
})

test('左滑：显式起手位置在左半区时不打开右侧面板，在右半区才打开', () => {
  const left = setup({ rightExpanded: false })
  assert.equal(left.nav.swipe('left', { startX: 100 }), 'none')
  assert.equal(left.state.calls.rightToggle, 0)
  const right = setup({ rightExpanded: false })
  assert.equal(right.nav.swipe('left', { startX: 600 }), 'handled')
  assert.equal(right.state.calls.rightToggle, 1)
})

test('右滑：左栏已展开时先收起左栏', () => {
  const { nav, state } = setup({ leftCollapsed: false })
  assert.equal(nav.swipe('right'), 'handled')
  assert.equal(state.calls.layoutToggle, 1)
})

test('左滑：左栏已展开时先收起左栏，不打开右侧面板', () => {
  const { nav, state } = setup({ leftCollapsed: false, rightExpanded: false })
  assert.equal(nav.swipe('left'), 'handled')
  assert.equal(state.calls.layoutToggle, 1)
  assert.equal(state.calls.rightToggle, 0)
})

test('左滑：右面板关闭时用原生 sidebarRight 打开', () => {
  const { nav, state } = setup({ rightExpanded: false })
  assert.equal(nav.swipe('left'), 'handled')
  assert.equal(state.calls.rightToggle, 1)
})

test('左滑：右面板已打开时先收起右侧面板', () => {
  const { nav, state } = setup({ rightExpanded: true })
  assert.equal(nav.swipe('left'), 'handled')
  assert.equal(state.calls.rightToggle, 1)
})

test('右滑：右侧面板已打开时先收起右侧面板，不打开左栏', () => {
  const { nav, state } = setup({ rightExpanded: true, leftCollapsed: true })
  assert.equal(nav.swipe('right'), 'handled')
  assert.equal(state.calls.rightToggle, 1)
  assert.equal(state.calls.layoutToggle, 0)
})

test('两侧都打开时，滑动先收起右侧面板', () => {
  const { nav, state } = setup({ rightExpanded: true, leftCollapsed: false })
  assert.equal(nav.swipe('right'), 'handled')
  assert.equal(state.calls.rightToggle, 1)
  assert.equal(state.calls.layoutToggle, 0)
})

test('没有右面板插件时左滑返回 none，不算错误', () => {
  const { nav } = setup({ services: { sidebarRight: null } })
  assert.equal(nav.swipe('left'), 'none')
})

test('layout 服务缺失时右滑返回 error 并记录', () => {
  const { nav, window } = setup({ services: { layout: null } })
  assert.equal(nav.swipe('right'), 'error')
  assert.equal(window.__deckTouch.capabilities.layout, false)
  assert.ok(window.__deckTouch.errors.some(row => /toggleSidebar/.test(row.where)))
})

test('右滑切到左边的 tab（设置分区）', () => {
  const buttons = [
    button({ label: '账号与余额' }),
    button({ label: '通用设置' }),
    button({ label: '模型', current: true }),
  ]
  const { nav } = setup({ settings: buttons })
  assert.equal(nav.swipe('right'), 'handled')
  assert.equal(buttons[1].clicks, 1)
  assert.equal(buttons[2].clicks, 0)
})

test('设置页第一个分区右滑不碰侧栏', () => {
  const buttons = [button({ label: '账号与余额', current: true }), button({ label: '通用设置' })]
  const { nav, state } = setup({ settings: buttons })
  assert.equal(nav.swipe('right'), 'none')
  assert.equal(state.calls.layoutToggle, 0)
})

test('设置页最后一个分区左滑不碰右面板', () => {
  const buttons = [button({ label: '账号与余额' }), button({ label: '通用设置', current: true })]
  const { nav, state } = setup({ settings: buttons })
  assert.equal(nav.swipe('left'), 'none')
  assert.equal(state.calls.rightToggle, 0)
})

test('设置页打开时后台 tablist 不参与切换', () => {
  const settings = [button({ label: '设置A', current: true }), button({ label: '设置B' })]
  const { nav, state } = setup({ tabs: [{ label: '插件A' }, { label: '插件B' }], settings })
  assert.equal(nav.swipe('right'), 'none')
  assert.equal(state.tabs[0].clicks, 0)
  assert.equal(state.tabs[1].clicks, 0)
})

test('设置页滑动把选中的 tab 滚进可视区', () => {
  const buttons = [
    button({ label: '账号与余额', rect: { top: 10, left: 0, right: 108, bottom: 50, width: 108, height: 40 } }),
    button({ label: '通用设置', current: true, rect: { top: 10, left: 112, right: 220, bottom: 50, width: 108, height: 40 } }),
    button({ label: '模型', rect: { top: 10, left: 360, right: 468, bottom: 50, width: 108, height: 40 } }),
  ]
  const { nav } = setup({ settings: buttons })
  assert.equal(nav.swipe('left'), 'handled')
  assert.equal(buttons[2].clicks, 1)
  assert.equal(buttons[2].scrolls.length, 1)
  assert.equal(buttons[2].scrolls[0].inline, 'center')
})

test('设置页目标 tab 已完整可见时不滚动', () => {
  const buttons = [
    button({ label: '账号与余额', current: true, rect: { top: 10, left: 0, right: 108, bottom: 50, width: 108, height: 40 } }),
    button({ label: '通用设置', rect: { top: 10, left: 112, right: 220, bottom: 50, width: 108, height: 40 } }),
  ]
  const { nav } = setup({ settings: buttons })
  assert.equal(nav.swipe('left'), 'handled')
  assert.equal(buttons[1].clicks, 1)
  assert.equal(buttons[1].scrolls.length, 0)
})

test('scrollIntoView 抛错时滑动仍返回 handled', () => {
  const buttons = [
    button({ label: '账号与余额', current: true, rect: { top: 10, left: 0, right: 108, bottom: 50, width: 108, height: 40 } }),
    button({ label: '模型', scrollThrows: true, rect: { top: 10, left: 360, right: 468, bottom: 50, width: 108, height: 40 } }),
  ]
  const { nav } = setup({ settings: buttons })
  assert.equal(nav.swipe('left'), 'handled')
  assert.equal(buttons[1].clicks, 1)
})

test('设置确认弹窗打开时拦住分区滑动', () => {
  const buttons = [button({ label: 'Deck 设置', current: true }), button({ label: '通用设置' })]
  const { nav } = setup({ settings: buttons, settingsPrompt: true })
  assert.equal(nav.swipe('left'), 'none')
  assert.equal(buttons[1].clicks, 0)
})

test('侧栏主面板顶层返回使用 DSH 的默认工作区，聊天页和详情页不跳转', async () => {
  const starts = []
  let activePanelId = 'some-third-party-panel'
  const services = {
    layout: {
      panelInfo: { getSnapshot: () => ({ activePanelId }) },
      beginNavigation: () => new AbortController().signal,
      toggleSidebar() {},
    },
    workspaces: { async initializeDefault() { return { workspaceId: 'renamed-default' } } },
    uiWorkspace: { startSession(id) { starts.push(id) } },
  }
  const { nav } = setup({ services })
  assert.equal(nav.back(), 'handled')
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(starts, ['renamed-default'])
  const detail = setup({ services, backs: [{ label: '返回插件列表' }] })
  assert.equal(detail.nav.back(), 'handled')
  assert.equal(detail.state.backs[0].clicks, 1)
  assert.equal(nav.back(), 'handled')
  activePanelId = null
  assert.equal(nav.back(), 'none')
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(starts, ['renamed-default'])
})

test('返回：有模态层时用原生 closeTopModal 关闭', () => {
  const { nav, state } = setup({ modal: true })
  assert.equal(nav.back(), 'handled')
  assert.equal(state.calls.closeTop, 1)
})

test('返回：模态层优先于右侧面板与左栏', () => {
  const { nav, state } = setup({ modal: true, rightExpanded: true, leftCollapsed: false })
  assert.equal(nav.back(), 'handled')
  assert.equal(state.calls.closeTop, 1)
  assert.equal(state.calls.rightToggle, 0)
  assert.equal(state.calls.layoutToggle, 0)
})

test('返回：右侧面板展开时先收起', () => {
  const { nav, state } = setup({ rightExpanded: true })
  assert.equal(nav.back(), 'handled')
  assert.equal(state.calls.rightToggle, 1)
})

test('返回：左栏展开时只收起左栏，不操作被盖住的主页面返回控件', () => {
  const { nav, state } = setup({ leftCollapsed: false, backs: [{ label: '返回插件列表' }] })
  assert.equal(nav.back(), 'handled')
  assert.equal(state.backs[0].clicks, 0)
  assert.equal(state.calls.layoutToggle, 1)
})

test('返回：桌面左栏展开时用原生 layout 收起', () => {
  const { nav, state } = setup({ leftCollapsed: false })
  assert.equal(nav.back(), 'handled')
  assert.equal(state.calls.layoutToggle, 1)
})

test('返回：没有可关的层时返回 none', () => {
  const { nav, state } = setup({ leftCollapsed: true })
  assert.equal(nav.back(), 'none')
  assert.equal(state.calls.layoutToggle, 0)
})

test('返回：主页面无遮挡时点击页面自己的返回控件', () => {
  const { nav, state } = setup({ leftCollapsed: true, backs: [{ label: '返回插件列表' }] })
  assert.equal(nav.back(), 'handled')
  assert.equal(state.backs[0].clicks, 1)
})

test('返回：紧凑插件详情使用无标签的原生返回按钮，列表复原后不重复点击', () => {
  const { nav, state } = setup({ leftCollapsed: true, backs: [{}, {}] })
  const [ordinary, listBack] = state.backs
  let hiddenList = true
  listBack.matches = selector => hiddenList && selector.includes('[data-mobile][hidden]')
  assert.equal(nav.back(), 'handled')
  hiddenList = false
  assert.equal(nav.back(), 'none')
  assert.equal(listBack.clicks, 1)
  assert.equal(ordinary.clicks, 0)
})

test('滑动：模态打开时只操作模态，不切下层 tab、不收放下层侧栏', () => {
  const modal = modalSurface()
  const { nav, state } = setup({
    modalElements: [modal.element],
    tabs: [{ label: 'A' }, { label: 'B' }],
    leftCollapsed: false,
    rightExpanded: true,
  })
  assert.equal(nav.swipe('right'), 'none')
  assert.equal(nav.swipe('left'), 'none')
  assert.equal(state.tabs[0].clicks, 0)
  assert.equal(state.tabs[1].clicks, 0)
  assert.equal(state.calls.layoutToggle, 0)
  assert.equal(state.calls.rightToggle, 0)
})

test('滑动：模态自己的 tab 可切，后台 tab 不动', () => {
  const modal = modalSurface({ tabs: [{ label: '模态A' }, { label: '模态B' }] })
  const { nav, state } = setup({
    modalElements: [modal.element],
    tabs: [{ label: '后台A' }, { label: '后台B' }],
  })
  assert.equal(nav.swipe('left'), 'handled')
  assert.equal(modal.tabs[1].clicks, 1)
  assert.equal(state.tabs[0].clicks, 0)
  assert.equal(state.tabs[1].clicks, 0)
  modal.tabs[1].selected = true
  modal.tabs[0].selected = false
  assert.equal(nav.swipe('left'), 'none')
})

test('滑动：模态里的设置导航优先，后台设置分区不动', () => {
  const modal = modalSurface({ nav: [{ label: '模态分区A' }, { label: '模态分区B' }] })
  const settingsButtons = [button({ label: '账号与余额', current: true }), button({ label: '通用设置' })]
  const { nav } = setup({ settings: settingsButtons, modalElements: [modal.element] })
  assert.equal(nav.swipe('left'), 'handled')
  assert.equal(modal.navButtons[1].clicks, 1)
  assert.equal(settingsButtons[0].clicks, 0)
  assert.equal(settingsButtons[1].clicks, 0)
  modal.navButtons[1].current = true
  modal.navButtons[0].current = false
  assert.equal(nav.swipe('right'), 'handled')
  assert.equal(modal.navButtons[0].clicks, 1)
})

test('滑动：菜单弹层盖住设置时不切后台设置导航', () => {
  const menu = modalSurface({ attrs: { role: 'menu' }, position: 'fixed', visible: false })
  const settingsButtons = [button({ label: '账号与余额', current: true }), button({ label: '通用设置' })]
  const { nav } = setup({ settings: settingsButtons, modalElements: [menu.element] })
  // 固定定位的 portal 菜单没有 offsetParent，但仍属于可见顶层。
  assert.equal(nav.swipe('left'), 'none')
  assert.equal(settingsButtons[0].clicks, 0)
  assert.equal(settingsButtons[1].clicks, 0)
})

test('滑动：右面板展开时只收起右面板，不切主页面 tab', () => {
  const { nav, state } = setup({
    tabs: [{ label: 'A' }, { label: 'B' }],
    rightExpanded: true,
  })
  assert.equal(nav.swipe('left'), 'handled')
  assert.equal(state.calls.rightToggle, 1)
  assert.equal(state.tabs[0].clicks, 0)
  assert.equal(state.tabs[1].clicks, 0)
})

test('滑动：左栏展开时只收起左栏，不切主页面 tab', () => {
  const { nav, state } = setup({
    tabs: [{ label: 'A' }, { label: 'B' }],
    leftCollapsed: false,
  })
  assert.equal(nav.swipe('right'), 'handled')
  assert.equal(state.calls.layoutToggle, 1)
  assert.equal(state.tabs[0].clicks, 0)
  assert.equal(state.tabs[1].clicks, 0)
})

test('滑动：右侧面板里的 tab 不参与主页面切换', () => {
  const { nav, state } = setup({
    tabs: [{ label: '主A' }, { label: '主B' }],
    rightExpanded: false,
  })
  const rightRoot = surface({ attrs: { 'data-rightbar-col': '' } })
  const rightTabs = [button({ label: '面板A' }), button({ label: '面板B', selected: true })]
  const rightList = tablist(rightTabs, rightRoot, {})
  rightList.getBoundingClientRect = () => ({ top: -10, left: 0, width: 100, height: 20 })
  state.tablists.push(rightList)
  assert.equal(nav.swipe('left'), 'handled')
  assert.equal(state.tabs[1].clicks, 1)
  assert.equal(rightTabs[0].clicks, 0)
})

test('滑动：折叠右侧面板里的 tab 不可见', () => {
  const { nav, state } = setup({
    tabs: [{ label: '主A' }, { label: '主B' }],
    rightExpanded: false,
  })
  const rightRoot = surface({ attrs: { 'data-sidebar-right-panel': '' }, ariaHidden: true })
  const rightTabs = [button({ label: '面板A' }), button({ label: '面板B', selected: true })]
  const rightList = tablist(rightTabs, rightRoot, {})
  rightList.getBoundingClientRect = () => ({ top: -10, left: 0, width: 100, height: 20 })
  state.tablists.push(rightList)
  assert.equal(nav.swipe('left'), 'handled')
  assert.equal(state.tabs[1].clicks, 1)
  assert.equal(rightTabs[0].clicks, 0)
})

test('返回：右面板展开时只收右面板，不点主页面返回控件', () => {
  const { nav, state } = setup({ rightExpanded: true, leftCollapsed: true, backs: [{ label: '返回' }] })
  assert.equal(nav.back(), 'handled')
  assert.equal(state.calls.rightToggle, 1)
  assert.equal(state.backs[0].clicks, 0)
})

test('左栏抽屉是模态：滑动收起侧栏，返回走原生模态关闭，不碰下层', () => {
  const drawer = modalSurface({ attrs: { 'data-shortcut-modal': 'sidebar' } }).element
  const { nav, state } = setup({
    modalElements: [drawer],
    leftCollapsed: false,
    tabs: [{ label: 'A' }, { label: 'B' }],
    backs: [{ label: '返回' }],
  })
  assert.equal(nav.swipe('right'), 'handled')
  assert.equal(state.calls.layoutToggle, 1)
  assert.equal(state.tabs[0].clicks, 0)
  assert.equal(state.backs[0].clicks, 0)
  assert.equal(nav.back(), 'handled')
  assert.equal(state.calls.closeTop, 1)
  assert.equal(state.calls.layoutToggle, 1)
  assert.equal(state.backs[0].clicks, 0)
})

test('返回：模态关不掉时返回 error 且不穿透到下层', () => {
  const modal = modalSurface()
  const { nav, state, window } = setup({
    modalElements: [modal.element],
    closeTopFails: true,
    rightExpanded: true,
    leftCollapsed: false,
    backs: [{ label: '返回' }],
  })
  assert.equal(nav.back(), 'error')
  assert.equal(state.calls.closeTop, 1)
  assert.equal(state.calls.rightToggle, 0)
  assert.equal(state.calls.layoutToggle, 0)
  assert.equal(state.backs[0].clicks, 0)
  assert.ok(window.__deckTouch.errors.some(row => /topmost modal/.test(row.where)))
})

test('滑动：不可见模态不阻塞主页面', () => {
  const hidden = modalSurface({ visible: false })
  const { nav, state } = setup({
    modalElements: [hidden.element],
    tabs: [{ label: 'A' }, { label: 'B' }],
  })
  assert.equal(nav.swipe('left'), 'handled')
  assert.equal(state.tabs[1].clicks, 1)
})

test('根页面 popstate：弹原生 Toast 提示，第二次返回不再拦截', () => {
  const env = setup({ leftCollapsed: true })
  assert.equal(env.window.history.pushed.length, 1)
  env.firePopState()
  const toast = env.toast()
  assert.ok(toast, 'toast host should be registered')
  assert.equal(toast.props.text, BACK_TOAST_ZH)
  assert.equal(env.window.history.pushed.length, 1)
  env.firePopState()
  assert.equal(env.window.history.pushed.length, 1)
})

test('popstate 处理了模态层后重新补历史条目', () => {
  const env = setup({ modal: true })
  assert.equal(env.window.history.pushed.length, 1)
  env.firePopState()
  assert.equal(env.state.calls.closeTop, 1)
  assert.equal(env.window.history.pushed.length, 2)
})

test('无宿主返回契约时默认接管浏览器返回', () => {
  const env = setup({})
  assert.equal(env.window.__deckTouch.capabilities.browserBack, true)
  assert.ok(env.window.history.pushed.length === 1)
})

test('宿主返回契约存在时默认不接管浏览器返回', () => {
  const env = setup({ hostBack: () => 'root' })
  assert.equal(env.window.__deckTouch.capabilities.browserBack, false)
  assert.equal(env.window.history.pushed.length, 0)
})

test('显式 browserBack:off 不接管，trap 强制接管', () => {
  const off = setup({ config: { browserBack: 'off' } })
  assert.equal(off.window.history.pushed.length, 0)
  const trap = setup({ config: { browserBack: 'trap' }, hostBack: () => 'root' })
  assert.equal(trap.window.history.pushed.length, 1)
})

test('交互后重新武装历史条目', () => {
  const env = setup({ leftCollapsed: true })
  env.firePopState()
  assert.equal(env.window.history.pushed.length, 1)
  env.firePointerDown()
  assert.equal(env.window.history.pushed.length, 2)
})

test('对话页的对话/轨迹 tablist 不参与切换，右滑开左栏', () => {
  const { nav, state } = setup({
    tabs: [{ label: '对话' }, { label: '轨迹' }],
    conversationTabs: true,
    leftCollapsed: true,
  })
  assert.equal(nav.swipe('right'), 'handled')
  assert.equal(state.tabs[0].clicks, 0)
  assert.equal(state.calls.layoutToggle, 1)
})

test('APP 设置 section 不在这里注册（交给 deck-bridge）', () => {
  const { state } = setup()
  assert.equal(state.registered.length, 1) // 只有 shell.overlay 的 Toast host
  assert.equal(state.registered[0].spec.name, 'shell.overlay')
})

test('DeckShellNav version/ready/capabilities', () => {
  const { nav, window } = setup({})
  assert.equal(nav.version, '1')
  assert.equal(nav.ready, true)
  assert.equal(nav.capabilities.gestures, 'auto')
  assert.equal(nav.capabilities.swipe, true)
  assert.equal(nav.capabilities.layout, true)
  assert.equal(window.__deckTouch.contract, nav.version)
  assert.ok(Array.isArray(window.__deckTouch.errors))
})

test('不依赖 React：require 抛错也能安装导航', () => {
  const { nav } = setup({ requireThrows: true })
  assert.equal(typeof nav.swipe, 'function')
  assert.equal(typeof nav.back, 'function')
})

test('重复求值不覆盖已有 DeckShellNav', () => {
  const env = setup({})
  const navBefore = env.nav
  const module = env.module
  module.apply({ inject() {}, slots: { inject() {}, register() {} }, effect() {} })
  assert.equal(env.window.DeckShellNav, navBefore)
})

test('DeckShellNav 冻结且不可枚举', () => {
  const { nav, window } = setup({})
  assert.equal(Object.isFrozen(nav), true)
  assert.equal(Object.prototype.propertyIsEnumerable.call(window, 'DeckShellNav'), false)
  const descriptor = Object.getOwnPropertyDescriptor(window, 'DeckShellNav')
  assert.equal(descriptor.writable, false)
  assert.equal(descriptor.configurable, true)
})

test('自定义 tab 选择器生效', () => {
  const { nav, state } = setup({
    config: { selectors: { tabs: '[data-tabs]' } },
    tablists: [],
  })
  assert.equal(typeof nav.swipe, 'function')
  assert.ok(state.tabsSelector === '[data-tabs]')
})
