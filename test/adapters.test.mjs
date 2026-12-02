// 输入适配器单测：hostBack / history / gestures / 配置。用 vm + 假 DOM，无第三方依赖。
//   node test/adapters.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')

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
  const tabs = options.tabs ?? null
  const lists = options.tablist ? [options.tablist] : tabs ? [tablist(tabs)] : []
  const document = {
    hidden: false,
    body: { nodeType: 1, tagName: 'BODY', parentElement: null, hasAttribute() { return false } },
    documentElement: { dataset: {}, clientWidth: 400 },
    addEventListener(type, fn) { listeners.set('doc:' + type, fn) },
    removeEventListener(type, fn) { if (listeners.get('doc:' + type) === fn) listeners.delete('doc:' + type) },
    querySelectorAll(selector) {
      if (options.querySelectorAll) return options.querySelectorAll(selector)
      const tabsSelector = (options.config && options.config.selectors && options.config.selectors.tabs) || '[role="tablist"]'
      if (selector === tabsSelector) return lists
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
    history: options.history ?? { state: null, pushed: [], pushState(state) { this.pushed.push(state) } },
  }
  if (options.touch !== false) window.ontouchstart = null
  if (options.legacyBack) window.__dshBack = options.legacyBack
  if (options.hostBack) window.__dshNavigationBack = options.hostBack
  if (options.deckShellPort) window.__DECK_SHELL_PORT__ = String(options.deckShellPort)
  if (options.config) window.__deckTouchConfig = options.config
  const userAgent = options.userAgent ?? 'Mozilla/5.0 (Linux; Android 16; Pixel) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'
  const sandbox = { window, document, navigator: { userAgent }, Object, Array, JSON, Math, String, console }
  vm.runInNewContext(source, sandbox, { filename: 'dsh-deck-touch/lib/client.js' })
  const api = window.__module.factory(() => ({}))
  return {
    window, document, api, listeners,
    fire(type, event) { const fn = listeners.get('doc:' + type); if (fn) fn(event) },
    fireWin(type, event) { const fn = listeners.get('win:' + type); if (fn) fn(event) },
  }
}

function touch(x, y, identifier = 1) { return { identifier, clientX: x, clientY: y } }

function gesture(env, target, from, to, options = {}) {
  const start = touch(from, 200, 1)
  const move = touch(to, 200 + (options.dy || 0), 1)
  env.fire('touchstart', { touches: [start], changedTouches: [start], target, cancelable: true, preventDefault() { this.prevented = true } })
  const moveEvent = { touches: [move], changedTouches: [move], target, cancelable: true, preventDefault() { this.prevented = true } }
  env.fire('touchmove', moveEvent)
  env.fire('touchend', { touches: [], changedTouches: [move], target, cancelable: true, preventDefault() {} })
  return moveEvent
}

const results = []
function test(name, fn) {
  try { fn(); results.push({ ok: true, name }) }
  catch (error) { results.push({ ok: false, name, reason: error instanceof Error ? error.message : String(error) }) }
}

test('没有宿主手势时自己接管滑动', () => {
  const surface = element()
  const left = element({ selected: false })
  const right = element({ selected: true })
  const env = boot({ tabs: [left, right] })
  assert.equal(env.listeners.has('doc:touchstart'), true)
  gesture(env, surface, 100, 170)
  assert.equal(left.clicks, 1)
  assert.equal(right.clicks, 0)
})

test('Deck 原生壳存在时不抢手势', () => {
  const env = boot({ deckShellPort: 3000, tabs: [element(), element()] })
  assert.equal(env.listeners.has('doc:touchstart'), false)
  assert.equal(typeof env.window.DeckShellNav.swipe, 'function')
})

test('宿主页面控制器存在时不抢手势', () => {
  const env = boot({ hostBack: () => 'root', tabs: [element(), element()] })
  assert.equal(env.listeners.has('doc:touchstart'), false)
})

test('gestures:false 时完全不安装手势', () => {
  const env = boot({ config: { gestures: false }, tabs: [element(), element()] })
  assert.equal(env.listeners.has('doc:touchstart'), false)
})

test('边缘区起手不触发导航', () => {
  const surface = element()
  const left = element()
  const right = element({ selected: true })
  const env = boot({ tabs: [left, right] })
  gesture(env, surface, 10, 90)
  assert.equal(left.clicks, 0)
})

test('纵向为主的拖动被丢弃', () => {
  const surface = element()
  const left = element()
  const right = element({ selected: true })
  const env = boot({ tabs: [left, right] })
  gesture(env, surface, 100, 130, { dy: 120 })
  assert.equal(left.clicks, 0)
})

test('滑杆上起手不触发导航', () => {
  const slider = element({ blocked: true })
  const left = element()
  const right = element({ selected: true })
  const env = boot({ tabs: [left, right] })
  gesture(env, slider, 100, 180)
  assert.equal(left.clicks, 0)
})

test('横向滚动容器里的拖动不触发导航', () => {
  const scroller = element({ scrollWidth: 600, clientWidth: 300, overflowX: 'auto' })
  const inner = element({ parent: scroller })
  const left = element()
  const right = element({ selected: true })
  const env = boot({ tabs: [left, right] })
  gesture(env, inner, 100, 180)
  assert.equal(left.clicks, 0)
})

test('包装宿主返回：不处理时透传原返回值', () => {
  let calls = 0
  const env = boot({ hostBack: () => { calls += 1; return 'root' } })
  assert.equal(env.window.__dshNavigationBack(), 'root')
  assert.equal(calls, 1)
})

test('包装宿主返回：我们自己处理后不再调用宿主', () => {
  const backButton = element({ tagName: 'BUTTON', back: true })
  let calls = 0
  const env = boot({
    hostBack: () => { calls += 1; return 'root' },
    querySelectorAll(selector) { return selector.indexOf('data-page-back') !== -1 ? [backButton] : [] },
  })
  assert.equal(env.window.__dshNavigationBack(), 'handled')
  assert.equal(backButton.clicks, 1)
  assert.equal(calls, 0)
})

test('重复 apply 不重复包装，dispose 后精确还原', () => {
  const previous = () => 'root'
  const env = boot({ hostBack: previous })
  const wrapped = env.window.__dshNavigationBack
  const dispose = env.api.apply()
  assert.equal(env.window.__dshNavigationBack, wrapped)
  dispose()
  assert.equal(env.window.__dshNavigationBack, previous)
  assert.equal(env.listeners.size, 0)
})

test('浏览器返回拦截默认关闭', () => {
  const env = boot({ tabs: [element(), element()] })
  assert.equal(env.listeners.has('win:popstate'), false)
})

test('browserBack:trap 时处理了才补历史', () => {
  const backButton = element({ back: true })
  const env = boot({
    config: { browserBack: 'trap' },
    querySelectorAll(selector) { return selector.indexOf('data-page-back') !== -1 ? [backButton] : [] },
  })
  assert.equal(env.listeners.has('win:popstate'), true)
  env.fireWin('popstate', {})
  assert.equal(env.window.history.pushed.length, 1)
})

test('browserBack:trap 没处理时不改写历史', () => {
  const env = boot({ config: { browserBack: 'trap' } })
  env.fireWin('popstate', {})
  assert.equal(env.window.history.pushed.length, 0)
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

test('DeckShellNav 暴露 capabilities 与 __deckTouch', () => {
  const env = boot({})
  assert.equal(env.window.DeckShellNav.capabilities.gestures, 'auto')
  assert.equal(env.window.__deckTouch.plugin, 'dsh-deck-touch')
  assert.equal(typeof env.window.__deckTouch.dispose, 'function')
  assert.equal(env.window.__deckTouch.config.gestures, 'auto')
})

test('Android WebView UA 下不抢手势', () => {
  const env = boot({
    tabs: [element(), element({ selected: true })],
    userAgent: 'Mozilla/5.0 (Linux; Android 16; 2312DRA50C Build/BP2A) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36; wv)',
  })
  assert.equal(env.listeners.has('doc:touchstart'), false)
})

test('旧版 __dshBack 契约存在时不抢手势', () => {
  const env = boot({ tabs: [element(), element({ selected: true })], legacyBack: () => true })
  assert.equal(env.listeners.has('doc:touchstart'), false)
})

test('tabs:false 时滑动不切筛选 tab', () => {
  const left = element()
  const right = element({ selected: true })
  const env = boot({ tabs: [left, right], config: { tabs: false } })
  gesture(env, element(), 100, 180)
  assert.equal(left.clicks, 0)
})

const failed = results.filter(row => !row.ok)
console.log(JSON.stringify({ total: results.length, failed: failed.length, results }, null, 2))
if (failed.length > 0) process.exitCode = 1