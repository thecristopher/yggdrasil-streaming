import { mkdir } from 'node:fs/promises'
import { cinema } from './server.js'
const root = process.env.MEDIA_DIR || './media'
await mkdir(root,{recursive:true})
const server = await cinema(root)
server.listen(7481,'127.0.0.1',()=>console.log('Yggdrasil · http://127.0.0.1:7481/'))
