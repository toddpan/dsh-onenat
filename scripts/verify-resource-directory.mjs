import assert from 'node:assert/strict'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

// Run against the installed version to reproduce, or this package after building.
const root = process.env.ONENAT_TEST_PACKAGE
  ? pathToFileURL(`${process.env.ONENAT_TEST_PACKAGE.replace(/\/$/, '')}/`)
  : new URL('../', import.meta.url)
const { OnenatDirectory } = await import(new URL('lib/onenat.js', root))

async function fixture(t, mapping, options = {}) {
  const originalFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = originalFetch })
  globalThis.fetch = async () => Response.json({ tunnels: [{
    id: 'node', name: 'fixture node', online: options.online ?? true,
    mappings: [{ id: 'map', proto: 'https', local: '127.0.0.1:31789',
      app: { id: 'app', name: 'service', type: 'http-api', skills: [] }, ...mapping }],
  }] })
  const directory = new OnenatDirectory('https://directory.example.test', 'fixture-only')
  await directory.refresh(true)
  return { directory, endpoint: directory.resolveMapping('map') }
}

for (const [name, mapping, expected] of [
  ['HTTPS custom domain is online (screenshot regression)',
    { public_url: 'https://dsh.example.test' },
    { proto: 'https', host: 'dsh.example.test', baseUrl: 'https://dsh.example.test', kind: 'http' }],
  ['HTTPS explicit port stays public, not the local service port',
    { public_url: 'https://dsh.example.test:8443' },
    { proto: 'https', host: 'dsh.example.test', port: 8443, baseUrl: 'https://dsh.example.test:8443', kind: 'http' }],
  ['HTTP domain remains supported',
    { proto: 'http', public_url: 'http://web.example.test' },
    { proto: 'http', baseUrl: 'http://web.example.test', kind: 'http' }],
  ['TCP mapping carrying HTTP remains supported',
    { proto: 'tcp', public_url: 'tcp://relay.example.test:34194' },
    { proto: 'tcp', host: 'relay.example.test', port: 34194, baseUrl: 'http://relay.example.test:34194', kind: 'http' }],
  ['TCP DSH mapping keeps API prefix',
    { proto: 'tcp', public_url: 'tcp://relay.example.test:34194', app: { id: 'dsh', name: 'DSH', type: 'http-api', skills: [{ name: 'dsh-web-service', url: '' }] } },
    { baseUrl: 'http://relay.example.test:34194/api/v1', kind: 'dsh' }],
  ['HTTPS DSH mapping keeps API prefix',
    { public_url: 'https://dsh.example.test', app: { id: 'dsh', name: 'DSH', type: 'http-api', skills: [{ name: 'dsh-web-service', url: '' }] } },
    { baseUrl: 'https://dsh.example.test/api/v1', kind: 'dsh' }],
  ['SSH mapping is not coerced to HTTP',
    { proto: 'tcp', public_url: 'tcp://relay.example.test:36335', local: '127.0.0.1:22', app: { id: 'ssh', name: 'SSH', type: 'ssh' } },
    { kind: 'ssh', host: 'relay.example.test', port: 36335, baseUrl: undefined }],
  ['HTTPS web app outside the old web port heuristic',
    { public_url: 'https://web.example.test', local: '127.0.0.1:19388', app: { id: 'web', name: 'web', type: 'web' } },
    { kind: 'http', baseUrl: 'https://web.example.test' }],
  ['HTTPS IPv6 entry preserves brackets and port',
    { public_url: 'https://[2001:db8::1]:8443' },
    { host: '[2001:db8::1]', port: 8443, baseUrl: 'https://[2001:db8::1]:8443' }],
]) {
  test(name, async (t) => {
    const { directory, endpoint } = await fixture(t, mapping)
    assert.equal(endpoint.online, true)
    for (const [key, value] of Object.entries(expected)) assert.equal(endpoint[key], value, key)
    assert.equal(directory.listEndpoints()[0].online, true)
    assert.equal(directory.resolveApp(mapping.app?.id ?? 'app').online, true)
  })
}

for (const public_url of ['', 'tcp://:?', 'tcp://relay.example.test', 'tcp://relay.example.test:65536', 'https://user:password@web.example.test', 'javascript:alert(1)', 'not a URL']) {
  test(`unusable public entry is never online: ${public_url || '(missing)'}`, async (t) => {
    const { endpoint } = await fixture(t, { public_url })
    assert.equal(endpoint.online, false)
    assert.equal(endpoint.baseUrl, undefined)
  })
}

test('an offline tunnel never exposes a cached/old executable entry', async (t) => {
  const { directory, endpoint } = await fixture(t, { public_url: 'https://old.example.test' }, { online: false })
  assert.equal(endpoint.online, false)
  assert.equal(endpoint.baseUrl, undefined)
  globalThis.fetch = async () => Response.json({ tunnels: [{ id: 'node', name: 'node', online: true, mappings: [{ id: 'map', proto: 'https', local: '127.0.0.1:31789', public_url: 'https://new.example.test', app: { id: 'app', type: 'http-api' } }] }] })
  await directory.refresh(true)
  assert.equal(directory.resolveMapping('map').baseUrl, 'https://new.example.test')
})
