import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { cinema } from './server.js'

test('Malenia streams from the catalog', async t=>{
  const root = await mkdtemp(tmpdir()+'/ygg-')
  t.after(()=>rm(root,{recursive:true}))
  await writeFile(root+'/malenia.commit.mp4','0123456789')
  await symlink(root+'/malenia.commit.mp4',root+'/margit.pr.mp4')
  const server = await cinema(root)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port
  const {scenes}=await (await fetch(url+'/v1/catalog')).json()
  assert.deepEqual(scenes.map(s=>s.id),['malenia.commit'])
  const clip=url+scenes[0].path
  const head=await fetch(clip,{method:'HEAD'})
  assert.equal(head.headers.get('content-length'),'10')
  assert.equal((await fetch(clip,{headers:{'If-None-Match':head.headers.get('etag')}})).status,304)
  for (const [range,status,body] of [['2-4',206,'234'],['8-',206,'89'],['-3',206,'789'],['10-',416,''],['3-2',416,''],['-0',416,'']]) {
    await t.test(range,async()=>{
      const res=await fetch(clip,{headers:{range:'bytes='+range}})
      assert.equal(res.status,status)
      assert.equal(await res.text(),body)
    })
  }
  assert.equal((await fetch(clip,{method:'POST'})).status,405)
  assert.equal((await fetch(url+'/v1/scenes/margit.pr.mp4')).status,404)
})
