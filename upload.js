import { railway } from './bucket.js'

try {
  const [, , id, file] = process.argv
  console.log(await railway(process.env, true).publish(id, file))
} catch (error) {
  console.error(
    'Upload or range check failed:',
    error.name,
    error.$metadata?.httpStatusCode || '',
  )
  process.exitCode = 1
}
