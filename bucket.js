import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import {
  S3Client,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  paginateListObjectsV2,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

const prefix = 'v1/scenes/'
const keyPattern = /^v1\/scenes\/([a-z0-9-]+\.[a-z0-9-]+)\/([a-f0-9]{64})\.mp4$/

/** Select the newest immutable revision of each scene and ignore unrelated objects. */
export function catalog(objects) {
  const latest = new Map()
  for (const item of objects) {
    const match = keyPattern.exec(item.Key)
    if (!match || !Number.isSafeInteger(item.Size) || item.Size <= 0) continue
    const [, id, sha256] = match
    const date = item.LastModified?.getTime() || 0
    const path = '/' + prefix + id + '.mp4'
    if (latest.get(path)?.date >= date) continue
    latest.set(path, {
      date,
      key: item.Key,
      scene: { id, path, sha256, size: item.Size },
    })
  }
  return latest
}

/** Read the Railway Credentials tab variables, without consulting other AWS profiles. */
export function railway(env, write = false) {
  const readOnly = !write && env.READ_ONLY_ACCESS_KEY_ID
  const accessKeyId = readOnly ? env.READ_ONLY_ACCESS_KEY_ID : env.ACCESS_KEY_ID
  const secretAccessKey = readOnly
    ? env.READ_ONLY_SECRET_ACCESS_KEY
    : env.SECRET_ACCESS_KEY
  const Bucket = env.BUCKET
  if (!Bucket || !accessKeyId || !secretAccessKey || !env.ENDPOINT) {
    throw new Error('Missing Railway bucket settings')
  }
  if (!/^https:\/\/[a-z0-9-]+\.storageapi\.dev\/?$/.test(env.ENDPOINT)) {
    throw new Error('Expected a Railway HTTPS storage endpoint')
  }
  const client = new S3Client({
    endpoint: env.ENDPOINT,
    region: env.REGION || 'auto',
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: env.PATH_STYLE === 'true',
    maxAttempts: 2,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    requestHandler: { connectionTimeout: 3000, requestTimeout: 30000 },
  })
  return storage(client, Bucket)
}

/** The local player receives short lived, method specific URLs only. */
export function storage(client, Bucket) {
  return {
    async list() {
      const objects = []
      for await (const page of paginateListObjectsV2(
        { client },
        { Bucket, Prefix: prefix },
      )) {
        objects.push(...(page.Contents || []))
      }
      return catalog(objects)
    },
    sign(Key, method) {
      const Command = method === 'HEAD' ? HeadObjectCommand : GetObjectCommand
      return getSignedUrl(client, new Command({ Bucket, Key }), {
        expiresIn: 300,
      })
    },
    async read(Key) {
      return (await client.send(new GetObjectCommand({ Bucket, Key }))).Body
    },
    async publish(id, file) {
      if (!/^[a-z0-9-]+\.[a-z0-9-]+$/.test(id))
        throw new Error('Expected boss.moment')
      const { size } = await stat(file)
      if (!size) throw new Error('Empty clip')
      const sha256 = await digest(createReadStream(file))
      const Key = prefix + id + '/' + sha256 + '.mp4'
      await client.send(
        new PutObjectCommand({
          Bucket,
          Key,
          Body: createReadStream(file),
          ContentLength: size,
          ContentType: 'video/mp4',
          CacheControl: 'private, max-age=300',
        }),
      )
      const probe = await client.send(
        new GetObjectCommand({ Bucket, Key, Range: 'bytes=0-1023' }),
      )
      const bytes = await probe.Body.transformToByteArray()
      if (
        probe.$metadata.httpStatusCode !== 206 ||
        bytes.length !== Math.min(size, 1024) ||
        !probe.ContentRange?.endsWith('/' + size)
      )
        throw new Error('Range verification failed')
      return { id, size, sha256, status: 206 }
    },
  }
}

/** Hash without loading a whole movie into the editor process. */
export async function digest(stream) {
  const hash = createHash('sha256')
  for await (const chunk of stream) hash.update(chunk)
  return hash.digest('hex')
}
