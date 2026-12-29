# Yggdrasil Streaming

A local cinema server for Ghostty. Keep the MP4s in a private Railway bucket.
The server listens on 127.0.0.1:7481. No separate web deployment is required.

## Play Malenia

Use Node 24, mpv 0.40 or newer and the
[Ghostty POC](https://github.com/thecristopher/yggdrasil/tree/feature/ghostty-streaming-poc).

1. Run `npm ci`.
2. For a private bucket, copy the S3 settings from Railway's Credentials tab to
   environment variables or to a local .env file with mode 0600. Use BUCKET
   (the full S3 name with its suffix), ENDPOINT, REGION, READ_ONLY_ACCESS_KEY_ID
   and READ_ONLY_SECRET_ACCESS_KEY. Use PATH_STYLE=true only for a legacy path
   endpoint. Never put keys, signed links or videos in the repository.
3. Run `npm run malenia`. Wait for the local address, then open
   http://127.0.0.1:7481/ to see the catalog or go straight to Ghostty.
4. In the POC branch of Yggdrasil run these commands in Neovim.

       :let g:yggdrasil_stream = v:true
       :Cutscene commit Malenia

Esc skips playback. The preview leaves Git and the assigned boss untouched.
The POC uses a separate, muted mpv window. A cold stream may outlast its 1.8 second
startup budget. Prefetch the clip before the event to avoid falling back.

## Choose a delivery mode

- `npm start` indexes the bucket and local media at startup. Uncached MP4s redirect
  with HTTP 307 to a five minute signed GET or HEAD. The player reads ranges from
  Railway directly. The server never embeds these links in the catalog.
- `npm run prefetch -- malenia.commit` downloads one revision and checks its
  length and SHA-256 before replacing the cached file. Unchanged clips skip the
  transfer. Run one prefetch at a time. Restart the server to refresh the index.
- `npm run malenia` prefetches that scene before starting the server.
- Without BUCKET, the process only reads media/ (or MEDIA_DIR) and .cache/.
  The dedicated .cache/ directory is disposable. Verified downloads evict the
  oldest saved clips first to keep the cache within 500 MB. Keep masters elsewhere.

The local endpoint trusts other local applications. Signed links are bearer
capabilities. Keep the service on loopback and avoid logging redirects.

## Publish a revision

Use a separate uploader environment with ACCESS_KEY_ID and SECRET_ACCESS_KEY,
plus BUCKET, ENDPOINT and REGION. Playback prefers the read only pair.
Use a trusted MP4 with H.264, AAC and the index at the front.

    ffmpeg -i input.mp4 -c copy -movflags +faststart prepared.mp4
    npm run upload -- malenia.commit prepared.mp4

Keys follow v1/scenes/character.moment/sha256.mp4. The uploader checks a range
after writing. The newest LastModified per scene wins on the next server start.
Old revisions remain in storage. To roll back, upload the previous master again.
Other names include margit.pr and aelith.turned. The Ghostty branch only calls
the boss and moment pairs that it supports.

## HTTP contract

GET /v1/catalog returns stable paths, byte lengths and SHA-256 digests.
GET and HEAD /v1/scenes/malenia.commit.mp4 support redirects or local playback.
Local responses support a single byte range, ETag, If-Range and If-None-Match.
Unknown scenes return 404. Run `npm test` for the HTTP, signing and cache tests.
