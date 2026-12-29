import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { catalog, digest, railway } from './bucket.js'
import { prefetch } from './prefetch.js'
import { cinema } from './server.js'

const bytes = Buffer.from('Malenia')
const sha = await digest(Readable.from(bytes))
const path = '/v1/scenes/malenia.commit.mp4'
const Key = 'v1/scenes/malenia.commit/' + sha + '.mp4'
const item = { Key, Size: bytes.length, LastModified: new Date(1000) }
const list = async () => catalog([item])

async function fixture(t, store, cache) {
  const root = await mkdtemp(tmpdir() + '/cinema-')
  t.after(() => rm(root, { recursive: true, force: true }))
  const server = await cinema(root, store, cache)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  return 'http://127.0.0.1:' + server.address().port
}

test('selects the latest revision and ignores unrelated objects', () => {
  const old = {
    ...item,
    Key: Key.replace(sha, 'a'.repeat(64)),
    LastModified: new Date(1),
  }
  const clips = catalog([item, old, { ...item, Key: 'private.mp4' }])
  assert.equal(clips.size, 1)
  assert.equal(clips.get(path).key, Key)
})

test('signs short lived URLs for Railway without exposing credentials in the catalog', async (t) => {
  const store = railway({
    BUCKET: 'malenia',
    ENDPOINT: 'https://t3.storageapi.dev',
    READ_ONLY_ACCESS_KEY_ID: 'test',
    READ_ONLY_SECRET_ACCESS_KEY: 'test-only',
  })
  const url = await fixture(t, { list, sign: store.sign })
  const manifest = await (await fetch(url + '/v1/catalog')).text()
  assert.ok(!manifest.includes('X-Amz'))
  for (const method of ['GET', 'HEAD']) {
    const response = await fetch(url + path, { redirect: 'manual', method })
    assert.equal(response.status, 307)
    const link = new URL(response.headers.get('Location'))
    assert.equal(link.host, 'malenia.t3.storageapi.dev')
    assert.equal(link.searchParams.get('X-Amz-Expires'), '300')
    assert.equal(link.pathname, '/' + Key)
  }
  assert.equal((await fetch(url + '/v1/scenes/malenia.pr.mp4')).status, 404)
})

test('an interrupted update preserves the last verified copy offline', async (t) => {
  const cache = await mkdtemp(tmpdir() + '/malenia-')
  t.after(() => rm(cache, { recursive: true, force: true }))
  const store = { list, read: () => Readable.from(bytes) }
  const file = await prefetch(store, 'malenia.commit', cache)
  await assert.rejects(
    prefetch(
      {
        list: async () =>
          catalog([{ ...item, Key: Key.replace(sha, 'f'.repeat(64)) }]),
        read: () => Readable.from('corrupt'),
      },
      'malenia.commit',
      cache,
    ),
  )
  assert.deepEqual(await readFile(file), bytes)
  const url = await fixture(
    t,
    {
      list: async () => {
        throw Error('offline')
      },
    },
    cache,
  )
  assert.equal(await (await fetch(url + path)).text(), 'Malenia')
})

test('a verified cache hit avoids another bucket request', async (t) => {
  const cache = await mkdtemp(tmpdir() + '/malenia-')
  t.after(() => rm(cache, { recursive: true, force: true }))
  await prefetch(
    { list, read: () => Readable.from(bytes) },
    'malenia.commit',
    cache,
  )
  const url = await fixture(t, { list }, cache)
  assert.equal((await fetch(url + path)).status, 200)
})

test('a failed signer never returns an unsigned fallback URL', async (t) => {
  const base = await fixture(t, {
    list,
    sign: async () => {
      throw Error('expired')
    },
  })
  const response = await fetch(base + path)
  assert.equal(response.status, 503)
  assert.equal(response.headers.get('location'), null)
})

test('refuses insecure credential endpoints', () => {
  assert.throws(
    () =>
      railway({
        ENDPOINT: 'http://t3.storageapi.dev',
        ACCESS_KEY_ID: 'test',
        SECRET_ACCESS_KEY: 'test',
        BUCKET: 'test',
      }),
    /HTTPS/,
  )
})

test('reusing a verified clip does not transfer the MP4 twice', async (t) => {
  const cache = await mkdtemp(tmpdir() + '/malenia-')
  t.after(() => rm(cache, { recursive: true, force: true }))
  let transfers = 0
  const store = {
    list,
    read: () => {
      transfers++
      return Readable.from(bytes)
    },
  }
  await prefetch(store, 'malenia.commit', cache)
  await prefetch(store, 'malenia.commit', cache)
  assert.equal(transfers, 1)
})
