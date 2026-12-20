import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('发布包包含声明的客户端、组合配置和本地化资源', async () => {
  const root = new URL('../', import.meta.url)
  const manifest = JSON.parse(await readFile(new URL('package.json', root), 'utf8'))
  assert.equal(manifest.name, 'dsh-deck-touch')
  assert.equal(manifest.dsh.client.platform, 'web')
  for (const name of ['@deepseek-ai/dsh-client-ui-primitives', '@deepseek-ai/dsh-client-ui-renderer']) {
    assert.ok(manifest.dsh.client.inject.includes(name))
  }
  const [pack] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--ignore-scripts', '--json'], { cwd: root }))
  assert.equal(pack.version, manifest.version)
  const paths = new Set(pack.files.map(({ path }) => path))
  const entries = [manifest.exports['.'].default, manifest.exports['./client'].default, manifest.dsh.bundle.patch]
  for (const file of [...entries, 'LICENSE', 'NOTICE', 'README.md', 'README.en.md', 'CHANGELOG.md', 'locale/en.json', 'locale/zh.json']) {
    assert.ok(paths.has(file.replace(/^\.\//, '')), file)
  }
})
