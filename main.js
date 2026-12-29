import { prefetch } from './prefetch.js'
import { mkdir } from 'node:fs/promises'
import { cinema } from './server.js'
import { railway } from './bucket.js'

const root = process.env.MEDIA_DIR || './media'
await mkdir(root, { recursive: true })
await mkdir('.cache', { recursive: true, mode: 0o700 })
const store = process.env.BUCKET ? railway(process.env) : null
const id = process.argv[2]
if (store && id) {
  try {
    await prefetch(store, id, '.cache')
    console.log('Ready:', id)
  } catch {
    console.warn('Could not prefetch. Trying cached media or direct playback.')
  }
}
const server = await cinema(root, store, '.cache')
server.listen(7481, '127.0.0.1', () =>
  console.log('Yggdrasil · http://127.0.0.1:7481/'),
)
