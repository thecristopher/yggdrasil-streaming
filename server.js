import { createServer } from 'node:http'
import { readdir, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream'
import { createHash } from 'node:crypto'

async function index(root) {
  const clips = new Map()
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isFile() || !/^[a-z0-9-]+\.[a-z0-9-]+\.mp4$/.test(entry.name))
      continue
    const file = join(root, entry.name)
    const { size } = await stat(file)
    if (!size) continue
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(file)) hash.update(chunk)
    const id = entry.name.slice(0, -4)
    const path = '/v1/scenes/' + entry.name
    clips.set(path, {
      file,
      scene: { id, path, size, sha256: hash.digest('hex') },
    })
  }
  return clips
}

function span(header, size) {
  if (!header) return [0, size - 1]
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match || (!match[1] && !match[2])) return null
  const [, left, right] = match
  const start = left ? Number(left) : Math.max(0, size - Number(right))
  const end = left && right ? Math.min(Number(right), size - 1) : size - 1
  return start <= end ? [start, end] : null
}

function play(req, res, { file, scene }) {
  const { size, sha256 } = scene
  const tag = '"' + sha256 + '"'
  res.setHeader('ETag', tag)
  res.setHeader('Accept-Ranges', 'bytes')
  if (req.headers['if-none-match'] === tag) return res.writeHead(304).end()
  const condition = req.headers['if-range']
  const range = condition && condition !== tag ? null : req.headers.range
  const bounds = span(range, size)
  if (!bounds)
    return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
  const [start, end] = bounds
  if (range)
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  res.writeHead(range ? 206 : 200, {
    'Content-Type': 'video/mp4',
    'Content-Length': end - start + 1,
  })
  if (req.method === 'HEAD') return res.end()
  pipeline(createReadStream(file, { start, end }), res, () => {})
}

/** Index the private media folder once. Only catalogued files can be served. */
export async function cinema(root, store, cache) {
  const clips = await index(root)
  const cached = cache ? await index(cache) : new Map()
  for (const [path, clip] of cached) clips.set(path, clip)
  if (store) {
    try {
      for (const [path, clip] of await store.list()) {
        if (cached.get(path)?.scene.sha256 !== clip.scene.sha256)
          clips.set(path, clip)
      }
    } catch {
      console.warn('Bucket unavailable. Using local scenes.')
    }
  }
  const manifest = JSON.stringify({
    version: 1,
    scenes: Array.from(clips.values(), (c) => c.scene),
  })
  return createServer((req, res) => {
    const host = req.headers.host
    if (
      host !== '127.0.0.1:' + req.socket.localPort &&
      host !== 'localhost:' + req.socket.localPort
    ) {
      return res.writeHead(403).end()
    }
    if (req.headers['sec-fetch-site'] === 'cross-site')
      return res.writeHead(403).end()
    res.setHeader('Cache-Control', 'private, no-cache')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    if (!['GET', 'HEAD'].includes(req.method))
      return res.writeHead(405, { Allow: 'GET, HEAD' }).end()
    if (req.url === '/v1/catalog')
      return res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(manifest)
    if (req.url === '/')
      return res
        .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        .end(
          '<title>Yggdrasil · Cinema</title><style>body{background:#151414;color:#ead6a5;margin:6vw auto;width:min(90%,900px);font:18px Georgia} video{width:100%;background:black}article{margin:2em 0}a{color:inherit}</style><h1>Yggdrasil / Cinema</h1><a href="/v1/catalog">Catalog JSON</a>' +
            Array.from(
              clips.values(),
              ({ scene: s }) =>
                '<article><h2>' +
                s.id +
                '</h2><video controls preload="none" src="' +
                s.path +
                '"></video><a href="' +
                s.path +
                '" download>MP4 · ' +
                (s.size / 1e6).toFixed(1) +
                ' MB</a></article>',
            ).join(''),
        )
    const clip = clips.get(req.url)
    if (!clip) return res.writeHead(404).end()
    if (clip.key) {
      res.setHeader('Cache-Control', 'private, no-store')
      res.setHeader('Referrer-Policy', 'no-referrer')
      store.sign(clip.key, req.method).then(
        (url) => res.writeHead(307, { Location: url }).end(),
        () => res.writeHead(503).end(),
      )
      return
    }
    play(req, res, clip)
  })
}
