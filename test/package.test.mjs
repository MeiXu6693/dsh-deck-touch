// 包清单测试：确保发布出去的入口、bundle patch 与测试脚本都在。
//   node test/package.test.mjs
import assert from 'node:assert/strict'
import { readFile, access } from 'node:fs/promises'

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const exists = async (relative) => access(new URL('../' + relative, import.meta.url))

assert.equal(manifest.name, 'dsh-deck-touch')
assert.match(manifest.version, /^\d+\.\d+\.\d+$/)
assert.equal(manifest.dsh.client.platform, 'web')
assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
assert.equal(manifest.exports['./client'].default, './lib/client.js')

for (const file of [
  'lib/index.js',
  'lib/client.js',
  'cordis.patch.yml',
  'README.md',
  'README.en.md',
  'CHANGELOG.md',
  'LICENSE',
  'NOTICE',
]) {
  await exists(file)
}

for (const file of ['lib/index.js', 'lib/client.js', 'cordis.patch.yml', 'README.md', 'locale']) {
  assert.ok(manifest.files.includes(file), 'files 缺少 ' + file)
}

assert.match(manifest.scripts.test, /nav\.test\.mjs/)
assert.match(manifest.scripts.test, /package\.test\.mjs/)
assert.match(manifest.scripts.test, /adapters\.test\.mjs/)

console.log(JSON.stringify({ ok: true, name: manifest.name, version: manifest.version }))