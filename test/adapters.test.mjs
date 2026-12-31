// 输入适配器单测：hostBack / 浏览器返回 / 手势 / 配置。vm + 假 DOM，无第三方依赖。
//   node test/adapters.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
const MODAL_SELECTOR = '[role="dialog"][aria-modal="true"], [data-menu-popup], [role="menu"]'
const FRAME_SEATS = '[data-shell-bottom], [data-shell-leading], [data-shell-overlay]'

function element(options = {}) {
  const el = {
    nodeType: 1,
    tagName: options.tagName ?? 'DIV',
    offsetParent: options.visible === false ? null : {},
    parentElement: options.parent ?? null,
    scrollWidth: options.scrollWidth ?? 0,
    clientWidth: options.clientWidth ?? 0,
    scrollHeight: 0,
    clientHeight: 0,
    overflowX: options.overflowX ?? 'visible',
    className: options.className ?? '',
    clicks: 0,
    selected: options.selected === true,
    blocked: options.blocked === true,
    back: options.back === true,
    closest(selector) {
      if (this.blocked && selector.indexOf('input[type="range"]') !== -1) return el
      return null
    },
    hasAttribute(name) { return name === 'data-page-back' ? this.back : false },
    getAttribute(name) {
      if (name === 'aria-label') return options.label ?? null
      if (name === 'aria-selected') return this.selected ? 'true' : null
      return null
    },
    getBoundingClientRect() { return { top: 0, left: 0, right: 10, bottom: 10, width: 10, height: 10 } },
    querySelectorAll(selector) {
      return options.children && options.children[selector] ? options.children[selector] : []
    },
    click() { this.clicks += 1 },
  }
  return el
}

function tablist(tabs) {
  return {
    nodeType: 1,
    offsetParent: {},
    parentElement: null,
    hasAttribute() { return false },
    getAttribute() { return null },
    closest() { return null },
    getBoundingClientRect() { return { top: 0, left: 0, width: 100, height: 20 } },
    querySelectorAll(selector) { return selector === '[role="tab"]' ? tabs : [] },
  }
}

function boot(options = {}) {
  const listeners = new Map()
  const calls = { layoutToggle: 0, rightToggle: 0, closeTop: 0, historyBack: 0 }
  const registered = []
  const frame = {
    hasAttribute(name) { return name === 'data-sidebar-collapsed' ? (options.leftCollapsed !== false) : false },
    getAttribute() { return null },
  }
  const seat = { parentElement: frame }
  const tabs = options.tabs ?? null
  const lists = options.tablist ? [options.tablist] : tabs ? [tablist(tabs)] : []
  const modalElement = options.modalElement ?? element()
  const layout = options.layoutService === null ? null : {
    toggleSidebar() { calls.layoutToggle += 1 },
  }
  const sidebarRight = options.rightService === null ? null : {
    isExpanded() { return options.rightExpanded === true },
    mounted: { getSnapshot() { return 'session-1' } },
    toggleExpanded() { calls.rightToggle += 1 },
  }
  const document = {
    hidden: false,
    body: { nodeType: 1, tagName: 'BODY', parentElement: null, hasAttribute() { return false } },
    documentElement: { dataset: {}, clientWidth: 400 },
    addEventListener(type, fn) { listeners.set('doc:' + type, fn) },
    removeEventListener(type, fn) { if (listeners.get('doc:' + type) === fn) listeners.delete('doc:' + type) },
    querySelectorAll(selector) {
      if (selector === MODAL_SELECTOR) return options.modal ? [modalElement] : []
      if (selector === FRAME_SEATS) return [seat]
      const tabsSelector = (options.config && options.config.selectors && options.config.selectors.tabs) || '[role="tablist"]'
      if (selector === tabsSelector) return lists
      if (selector.includes('data-page-back')) return options.backs ?? []
      if (selector.includes('alertdialog')) return []
      if (selector.includes('data-shortcut-modal') || selector === '[role="dialog"]') return []
      return []
    },
  }
  const window = {
    __ModuleLoader__: { load(module) { window.__module = module } },
    innerWidth: 400,
    console: { error() {} },
    getComputedStyle(node) {
      return {
        display: 'block',
        visibility: 'visible',
        overflowX: (node && node.overflowX) || 'visible',
        overflowY: (node && node.overflowY) || 'visible',
      }
    },
    getSelection() { return { toString() { return '' } } },
    addEventListener(type, fn) { listeners.set('win:' + type, fn) },
    removeEventListener(type, fn) { if (listeners.get('win:' + type) === fn) listeners.delete('win:' + type) },
    history: {
      state: null,
      pushed: [],
      pushState(value) { this.state = value; this.pushed.push(value) },
      back() { calls.historyBack += 1 },
    },
  }
  if (options.touch !== false) window.ontouchstart = null
  if (options.legacyBack) window.__dshBack = options.legacyBack
  if (options.hostBack) window.__dshNavigationBack = options.hostBack
  if (options.bridge) window.DeckShellBridge = options.bridge
  if (options.config) window.__deckTouchConfig = options.config
  const userAgent = options.userAgent ?? 'Mozilla/5.0 (Linux; Android 16; Pixel) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'
  const React = {
    createElement(type, props) { return { type, props } },
    useSyncExternalStore(subscribe, get) { return get() },
  }
  const primitives = {
    Toast: function Toast() {},
    closeTopModal() { calls.closeTop += 1 },
    modalSelector: MODAL_SELECTOR,
  }
  const fakeRequire = spec => {
    if (spec === 'react') return React
    if (spec === '@deepseek-ai/dsh-client-ui-primitives') return primitives
    throw new Error('unexpected require ' + spec)
  }
  const navigator = { userAgent, language: 'zh-CN', maxTouchPoints: options.maxTouchPoints ?? 0 }
  const sandbox = { window, document, navigator, require: fakeRequire, Object, Array, JSON, Math, String, console }
  vm.runInNewContext(source, sandbox, { filename: 'dsh-deck-touch/lib/client.js' })
  const serviceTable = { layout, sidebarRight }
  const ctx = {
    inject(deps, callback) {
      for (const name of deps) {
        if (serviceTable[name]) callback({ [name]: serviceTable[name] })
      }
    },
    slots: {
      inject(name, fn) { const disposer = fn(); return typeof disposer === 'function' ? disposer : () => {} },
      register(spec, component) { registered.push({ spec, component }); return () => {} },
    },
    effect(fn) { const disposer = fn(); return typeof disposer === 'function' ? disposer : () => {} },
  }
  const api = window.__module.factory(fakeRequire)
  options.beforeApply?.({ window, listeners })
  const dispose = api.apply(ctx)
  return {
    window, document, api, listeners, calls, registered, dispose, ctx,
    fire(type, event) { const fn = listeners.get('doc:' + type); if (fn) fn(event) },
    fireWin(type, event) { const fn = listeners.get('win:' + type); if (fn) fn(event) },
    firePopState() { window.history.state = null; this.fireWin('popstate', {}) },
    toast() {
      const row = registered.find(entry => entry.spec && entry.spec.name === 'shell.overlay')
      return row ? row.component() : null
    },
  }
}

function touch(x, y, identifier = 1) { return { identifier, clientX: x, clientY: y } }

function gesture(env, target, from, to, options = {}) {
  const start = touch(from, 200, 1)
  const move = touch(to, 200 + (options.dy || 0), 1)
  env.fire('touchstart', { touches: [start], changedTouches: [start], target, cancelable: true, preventDefault() { this.prevented = true } })
  env.fire('touchmove', { touches: [move], changedTouches: [move], target, cancelable: true, preventDefault() { this.prevented = true } })
  env.fire('touchend', { touches: [], changedTouches: [move], target, cancelable: true, preventDefault() {} })
}

test('没有宿主手势时自己接管滑动（右滑开左栏）', () => {
  const env = boot({ leftCollapsed: true })
  assert.equal(env.listeners.has('doc:touchstart'), true)
  gesture(env, element(), 100, 170)
  assert.equal(env.calls.layoutToggle, 1)
})

test('有触点但没有 ontouchstart 属性的浏览器只接管触摸，仍尊重宿主和用户设置', () => {
  const touch = { touch: false, maxTouchPoints: 1 }
  const browser = boot(touch)
  gesture(browser, element(), 100, 180)
  assert.equal(browser.calls.layoutToggle, 1)
  assert.equal(browser.listeners.has('doc:mousedown'), false)
  for (const options of [
    { touch: false },
    { ...touch, config: { gestures: false } },
    { ...touch, bridge: { captureHorizontal() {} } },
  ]) assert.equal(boot(options).listeners.has('doc:touchstart'), false)
})

test('Deck 宿主拥有滑动和返回，即使 WebView 改写了 UA', () => {
  const env = boot({ bridge: { captureHorizontal() {} } })
  assert.equal(env.listeners.has('doc:touchstart'), false)
  assert.equal(env.listeners.has('win:popstate'), false)
  assert.equal(env.window.history.pushed.length, 0)
})

test('只在挂载后接管导航，卸载时释放，重复挂载只响应一次', () => {
  const env = boot({ beforeApply({ window, listeners }) {
    assert.equal(window.DeckShellNav, undefined)
    assert.equal(listeners.size, 0)
  } })
  const old = env.window.DeckShellNav
  env.dispose()
  assert.equal(env.window.DeckShellNav, undefined)
  assert.equal(env.window.__deckTouch, undefined)
  assert.equal(env.listeners.size, 0)
  assert.equal(old.swipe('right'), 'none')
  assert.equal(env.calls.layoutToggle, 0)
  const close = env.api.apply(env.ctx)
  assert.equal(env.window.DeckShellNav.swipe('right'), 'handled')
  assert.equal(env.calls.layoutToggle, 1)
  close()
})

test('卸载不能覆盖新宿主安装的导航对象', () => {
  const env = boot({})
  const next = {}
  Object.defineProperty(env.window, 'DeckShellNav', { value: next })
  env.dispose()
  assert.equal(env.window.DeckShellNav, next)
})

test('丢失焦点、多指、转向纵向或已由浏览器接管的拖动都取消', () => {
  for (const mode of ['hidden', 'multi', 'vertical', 'scroll', 'foreign', 'vertical-start', 'cancel']) {
    const env = boot({})
    const target = element()
    const start = touch(100, 200)
    const move = touch(170, 200)
    env.fire('touchstart', { touches: [start], target })
    if (mode === 'vertical-start') {
      env.fire('touchmove', { touches: [touch(102, 245)], cancelable: true, preventDefault() {} })
    }
    env.fire('touchmove', { touches: [move], target, cancelable: mode !== 'scroll', preventDefault() {} })
    if (mode === 'hidden') env.fire('visibilitychange', {})
    if (mode === 'cancel') env.fire('touchcancel', {})
    if (mode === 'multi') env.fire('touchmove', { touches: [move, touch(200, 222, 2)], cancelable: true, preventDefault() {} })
    const end = mode === 'vertical' ? touch(180, 350) : move
    env.fire('touchend', mode === 'foreign'
      ? { touches: [move], changedTouches: [touch(200, 220, 2)] }
      : { touches: [], changedTouches: [end] })
    assert.equal(env.calls.layoutToggle, 0, mode)
  }
})

test('拖动时不透传未知方向', () => {
  const env = boot({})
  assert.equal(env.window.DeckShellNav.swipe('up'), 'none')
  assert.equal(env.calls.layoutToggle + env.calls.rightToggle, 0)
})

test('pointerdown 把横向归属上报给 DeckShellBridge', () => {
  const calls = []
  const env = boot({ bridge: { captureHorizontal(value) { calls.push(value) } }, config: { browserBack: 'off' } })
  env.fire('pointerdown', { isPrimary: true, target: element({ blocked: true }) })
  env.fire('pointerdown', { isPrimary: true, target: element() })
  assert.deepEqual(calls, [true, false])
})

test('没有 DeckShellBridge 时仍记录起手位置，但不要求横向归属上报', () => {
  const env = boot({ config: { browserBack: 'off' } })
  assert.equal(env.listeners.has('doc:pointerdown'), true)
  assert.equal(env.window.DeckShellBridge, undefined)
  env.fire('pointerdown', { isPrimary: true, pointerType: 'touch', clientX: 300, target: element() })
  assert.equal(env.window.__deckTouch.errors.length, 0)
})

test('dispose 移除横向归属监听', () => {
  const env = boot({ bridge: { captureHorizontal() {} }, config: { browserBack: 'off' } })
  const dispose = env.api.apply({ inject() {}, slots: { inject() {}, register() {} }, effect() {} })
  dispose()
  assert.equal(env.listeners.has('doc:pointerdown'), false)
})

test('宿主页面控制器存在时不抢手势', () => {
  const env = boot({ hostBack: () => 'root' })
  assert.equal(env.listeners.has('doc:touchstart'), false)
})

test('gestures:false 时完全不安装手势', () => {
  const env = boot({ config: { gestures: false } })
  assert.equal(env.listeners.has('doc:touchstart'), false)
})

test('边缘区起手不触发导航', () => {
  const env = boot({ leftCollapsed: true })
  gesture(env, element(), 10, 90)
  assert.equal(env.calls.layoutToggle, 0)
})

test('纵向为主的拖动被丢弃', () => {
  const env = boot({ leftCollapsed: true })
  gesture(env, element(), 100, 130, { dy: 120 })
  assert.equal(env.calls.layoutToggle, 0)
})

test('滑杆上起手不触发导航', () => {
  const env = boot({ leftCollapsed: true })
  gesture(env, element({ blocked: true }), 100, 180)
  assert.equal(env.calls.layoutToggle, 0)
})

test('文本输入和选区拖动留在页面，普通按钮仍可起手导航', () => {
  const claims = []
  const host = boot({ bridge: { captureHorizontal(value) { claims.push(value) } } })
  const browser = boot({})
  const input = type => Object.assign(element({ tagName: 'INPUT' }), { type })
  const editable = element()
  editable.closest = selector => selector.includes('[contenteditable="plaintext-only"') ? editable : null
  const fields = ['text', 'search', 'email', 'tel', 'url', 'password', 'number'].map(input)
  fields.push(element({ tagName: 'TEXTAREA' }), editable)
  for (const target of fields) {
    host.fire('pointerdown', { isPrimary: true, target })
    gesture(browser, target, 100, 180)
    gesture(browser, target, 300, 220)
  }
  assert.deepEqual(claims, fields.map(() => true))
  assert.equal(browser.calls.layoutToggle + browser.calls.rightToggle, 0)
  for (const type of ['checkbox', 'radio', 'button']) {
    const target = input(type)
    host.fire('pointerdown', { isPrimary: true, target })
    gesture(browser, target, 100, 180)
    assert.equal(claims.at(-1), false)
  }
  assert.equal(browser.calls.layoutToggle, 3)
})

test('横向滚动容器里的拖动不触发导航', () => {
  const scroller = element({ scrollWidth: 600, clientWidth: 300, overflowX: 'auto' })
  const inner = element({ parent: scroller })
  const env = boot({ leftCollapsed: true })
  gesture(env, inner, 100, 180)
  assert.equal(env.calls.layoutToggle, 0)
})

test('左滑打开右侧面板', () => {
  const env = boot({ rightExpanded: false })
  gesture(env, element(), 300, 180)
  assert.equal(env.calls.rightToggle, 1)
})

test('右半区起手右滑不打开左侧栏', () => {
  const env = boot({ leftCollapsed: true })
  gesture(env, element(), 300, 370)
  assert.equal(env.calls.layoutToggle, 0)
})

test('左半区起手左滑不打开右侧面板', () => {
  const env = boot({ rightExpanded: false })
  gesture(env, element(), 160, 80)
  assert.equal(env.calls.rightToggle, 0)
})

test('半区分界：中线及右侧算右半区，左侧算左半区', () => {
  const leftOpen = boot({ leftCollapsed: true })
  gesture(leftOpen, element(), 199, 260)
  assert.equal(leftOpen.calls.layoutToggle, 1)
  const leftBlocked = boot({ leftCollapsed: true })
  gesture(leftBlocked, element(), 200, 270)
  assert.equal(leftBlocked.calls.layoutToggle, 0)
  const rightOpen = boot({ rightExpanded: false })
  gesture(rightOpen, element(), 200, 130)
  assert.equal(rightOpen.calls.rightToggle, 1)
  const rightBlocked = boot({ rightExpanded: false })
  gesture(rightBlocked, element(), 199, 120)
  assert.equal(rightBlocked.calls.rightToggle, 0)
})

test('起手半区不影响切 tab，只在到边后决定是否开侧栏', () => {
  const left = element({ selected: true })
  const right = element()
  const env = boot({ tablist: tablist([left, right]), leftCollapsed: true })
  gesture(env, element(), 300, 370)
  assert.equal(left.clicks, 0)
  assert.equal(right.clicks, 0)
  assert.equal(env.calls.layoutToggle, 0)
  const selectedLeft = element()
  const selectedRight = element({ selected: true })
  const env2 = boot({ tablist: tablist([selectedLeft, selectedRight]), leftCollapsed: true })
  gesture(env2, element(), 300, 370)
  assert.equal(selectedLeft.clicks, 1)
  assert.equal(env2.calls.layoutToggle, 0)
})

test('侧栏已打开时任意半区起手的滑动仍可收起', () => {
  const env = boot({ leftCollapsed: false })
  gesture(env, element(), 300, 370)
  assert.equal(env.calls.layoutToggle, 1)
})

test('原生宿主 swipe 用本次触摸 pointerdown 的起手位置判断半区', () => {
  const env = boot({ bridge: { captureHorizontal() {} }, leftCollapsed: true, rightExpanded: false })
  const down = x => env.fire('pointerdown', {
    isPrimary: true, pointerType: 'touch', clientX: x, clientY: 200, target: element(),
  })
  down(300)
  assert.equal(env.window.DeckShellNav.swipe('right'), 'none')
  assert.equal(env.calls.layoutToggle, 0)
  down(100)
  assert.equal(env.window.DeckShellNav.swipe('left'), 'none')
  assert.equal(env.calls.rightToggle, 0)
  down(100)
  assert.equal(env.window.DeckShellNav.swipe('right'), 'handled')
  assert.equal(env.calls.layoutToggle, 1)
  down(300)
  assert.equal(env.window.DeckShellNav.swipe('left'), 'handled')
  assert.equal(env.calls.rightToggle, 1)
})

test('鼠标点击不覆盖原生手势的起手位置；副指按下也忽略', () => {
  const env = boot({ bridge: { captureHorizontal() {} }, leftCollapsed: true })
  const nav = env.window.DeckShellNav
  env.fire('pointerdown', { isPrimary: true, pointerType: 'touch', clientX: 300, clientY: 200, target: element() })
  env.fire('pointerdown', { isPrimary: true, pointerType: 'mouse', clientX: 50, clientY: 200, target: element() })
  env.fire('pointerdown', { isPrimary: false, pointerType: 'touch', clientX: 50, clientY: 200, target: element() })
  assert.equal(nav.swipe('right'), 'none')
  assert.equal(env.calls.layoutToggle, 0)
})

test('弹层打开时自持滑动不操作下层 tab 与侧栏', () => {
  const left = element()
  const right = element({ selected: true })
  const env = boot({
    modal: true,
    tablist: tablist([left, right]),
    leftCollapsed: false,
    rightExpanded: true,
  })
  gesture(env, element(), 100, 180)
  assert.equal(left.clicks, 0)
  assert.equal(right.clicks, 0)
  assert.equal(env.calls.layoutToggle, 0)
  assert.equal(env.calls.rightToggle, 0)
})

test('右侧面板展开时自持滑动只收起面板，不切主页面 tab', () => {
  const left = element()
  const right = element({ selected: true })
  const env = boot({
    tablist: tablist([left, right]),
    rightExpanded: true,
  })
  gesture(env, element(), 300, 180)
  assert.equal(left.clicks, 0)
  assert.equal(right.clicks, 0)
  assert.equal(env.calls.rightToggle, 1)
})

test('包装宿主返回：不处理时透传原返回值', () => {
  let calls = 0
  const env = boot({ hostBack: () => { calls += 1; return 'root' } })
  assert.equal(env.window.__dshNavigationBack(), 'root')
  assert.equal(calls, 1)
})

test('包装宿主返回：我们自己处理后不再调用宿主', () => {
  const backButton = element({ tagName: 'BUTTON', back: true, label: '返回' })
  let calls = 0
  const env = boot({ hostBack: () => { calls += 1; return 'root' }, backs: [backButton] })
  assert.equal(env.window.__dshNavigationBack(), 'handled')
  assert.equal(backButton.clicks, 1)
  assert.equal(calls, 0)
})

test('重复 apply 不重复包装，dispose 后精确还原', () => {
  const previous = () => 'root'
  const env = boot({ hostBack: previous })
  const wrapped = env.window.__dshNavigationBack
  const dispose = env.api.apply({ inject() {}, slots: { inject() {}, register() {} }, effect() {} })
  assert.equal(env.window.__dshNavigationBack, wrapped)
  dispose()
  assert.equal(env.window.__dshNavigationBack, previous)
  assert.equal(env.listeners.size, 0)
})

test('浏览器默认接管返回并补一条哨兵历史', () => {
  const env = boot({})
  assert.equal(env.listeners.has('win:popstate'), true)
  assert.equal(env.window.history.pushed.length, 1)
  assert.equal(env.window.__deckTouch.capabilities.browserBack, true)
})

test('宿主返回契约存在时默认不接管浏览器返回', () => {
  const env = boot({ hostBack: () => 'root' })
  assert.equal(env.listeners.has('win:popstate'), false)
  assert.equal(env.window.history.pushed.length, 0)
})

test('browserBack:off 不接管，trap 强制接管', () => {
  const off = boot({ config: { browserBack: 'off' } })
  assert.equal(off.listeners.has('win:popstate'), false)
  const trap = boot({ config: { browserBack: 'trap' }, hostBack: () => 'root' })
  assert.equal(trap.listeners.has('win:popstate'), true)
})

test('popstate 处理了模态层后重新补历史', () => {
  const env = boot({ modal: true })
  assert.equal(env.window.history.pushed.length, 1)
  env.firePopState()
  assert.equal(env.calls.closeTop, 1)
  assert.equal(env.window.history.pushed.length, 2)
})

test('popstate 没处理时不补历史并弹原生 Toast', () => {
  const env = boot({ leftCollapsed: true })
  env.firePopState()
  assert.equal(env.window.history.pushed.length, 1)
  const toast = env.toast()
  assert.ok(toast)
  assert.equal(toast.props.text, '再次点击返回上一页')
})

test('根页面第二次返回交给浏览器原生', () => {
  const env = boot({ leftCollapsed: true })
  env.firePopState()
  env.firePopState()
  assert.equal(env.window.history.pushed.length, 1)
})

test('任意交互后重新武装哨兵', () => {
  const env = boot({ leftCollapsed: true })
  env.firePopState()
  const pointerdown = env.listeners.get('doc:pointerdown')
  assert.equal(typeof pointerdown, 'function')
  pointerdown({})
  assert.equal(env.window.history.pushed.length, 2)
})

test('dispose 移除 popstate 与交互监听', () => {
  const env = boot({})
  const dispose = env.api.apply({ inject() {}, slots: { inject() {}, register() {} }, effect() {} })
  dispose()
  assert.equal(env.listeners.has('win:popstate'), false)
  assert.equal(env.listeners.has('doc:pointerdown'), false)
  assert.equal(env.listeners.has('doc:keydown'), false)
})

test('自定义 tab 选择器生效', () => {
  const left = element()
  const right = element({ selected: true })
  const env = boot({
    config: { selectors: { tabs: '[data-tabs]' } },
    tablist: tablist([left, right]),
  })
  gesture(env, element(), 100, 180)
  assert.equal(left.clicks, 1)
})

test('tabs:false 时滑动不切筛选 tab', () => {
  const left = element()
  const right = element({ selected: true })
  const env = boot({ tabs: [left, right], config: { tabs: false } })
  gesture(env, element(), 100, 180)
  assert.equal(left.clicks, 0)
})

test('Android WebView UA 下不抢手势', () => {
  const env = boot({
    userAgent: 'Mozilla/5.0 (Linux; Android 16; wv) Chrome/120 Mobile Safari/537.36',
  })
  assert.equal(env.listeners.has('win:popstate'), false)
  assert.equal(env.listeners.has('doc:touchstart'), false)
})

test('宿主已经提供返回契约时不抢手势', () => {
  const env = boot({ legacyBack: () => true })
  assert.equal(env.listeners.has('doc:touchstart'), false)
})

test('DeckShellNav 暴露 capabilities 与 __deckTouch', () => {
  const env = boot({})
  assert.equal(env.window.DeckShellNav.capabilities.gestures, 'auto')
  assert.equal(env.window.__deckTouch.plugin, 'dsh-deck-touch')
  assert.equal(typeof env.window.__deckTouch.dispose, 'function')
  assert.equal(env.window.__deckTouch.config.gestures, 'auto')
  assert.equal(env.window.__deckTouch.config.browserBack, 'auto')
  assert.ok(Array.isArray(env.window.__deckTouch.errors))
})

test('空白输入框让出导航，编辑内容、附件和其他可编辑区域保留拖动', () => {
  const claims = []
  const env = boot({ bridge: { captureHorizontal(v) { claims.push(v) } }, leftCollapsed: true })
  const editor = element()
  editor.hasAttribute = name => name === 'data-composer-input'
  editor.contains = () => false
  editor.querySelector = () => null
  editor.textContent = ''
  const child = element()
  child.parentElement = editor
  child.closest = () => editor
  const down = x => env.fire('pointerdown', {
    isPrimary: true, pointerType: 'touch', clientX: x, clientY: 177, target: child,
  })
  for (const width of [384, 810]) {
    env.window.innerWidth = width
    down(width / 3)
    assert.equal(claims.at(-1), false)
    assert.equal(env.window.DeckShellNav.swipe('right'), 'handled')
    down(0.7 * width)
    assert.equal(env.window.DeckShellNav.swipe('right'), 'none')
  }
  assert.equal(env.calls.layoutToggle, 2)
  editor.textContent = 'draft'
  down(100)
  editor.textContent = ''
  editor.contains = () => true
  down(100)
  editor.contains = () => false
  editor.querySelector = () => element()
  down(100)
  editor.querySelector = () => null
  editor.hasAttribute = () => false
  down(100)
  assert.deepEqual(claims.slice(-4), [true, true, true, true])
})
