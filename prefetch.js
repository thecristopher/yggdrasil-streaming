import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { createWriteStream, createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { digest, railway } from './bucket.js'

const limit = 500_000_000

async function makeRoom(root, size, target) {
  const files = []
  for (const name of await readdir(root)) {
    if (!/^[a-z0-9-]+\.[a-z0-9-]+\.mp4$/.test(name)) continue
    const path = join(root, name)
    if (path === target) continue
    const info = await stat(path)
    files.push({ path, ...info })
    size += info.size
  }
  for (const file of files.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
    if (size <= limit) break
    await rm(file.path)
    size -= file.size
  }
}

/** Only cache verified files in the dedicated disposable cache directory. */
export async function prefetch(store, id, root) {
  const clip = (await store.list()).get('/v1/scenes/' + id + '.mp4')
  if (!clip || clip.scene.size > limit)
    throw new Error('Missing or oversized clip')
  await mkdir(root, { recursive: true, mode: 0o700 })
  const target = join(root, clip.scene.id + '.mp4')
  const exists = await stat(target).catch(() => null)
  if (
    exists?.isFile() &&
    exists.size === clip.scene.size &&
    (await digest(createReadStream(target))) === clip.scene.sha256
  )
    return target
  const temp = join(root, randomUUID() + '.part')
  try {
    await pipeline(
      await store.read(clip.key),
      createWriteStream(temp, { flags: 'wx', mode: 0o600 }),
    )
    if (
      (await stat(temp)).size !== clip.scene.size ||
      (await digest(createReadStream(temp))) !== clip.scene.sha256
    )
      throw new Error('Invalid clip')
    await makeRoom(root, clip.scene.size, target)
    await rename(temp, target)
    return target
  } finally {
    await rm(temp, { force: true })
  }
}

if (import.meta.main) {
  try {
    console.log(await prefetch(railway(process.env), process.argv[2], '.cache'))
  } catch (error) {
    console.error('Cache update failed:', error.name)
    process.exitCode = 1
  }
}
