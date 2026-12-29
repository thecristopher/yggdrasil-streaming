# Yggdrasil Stream

A private shelf for short cinematic clips. Node 24, no dependencies.

Run `npm start` in this directory and open http://127.0.0.1:7481/.
The page lists playable clips, downloads and the JSON catalog. The service listens on
IPv4 loopback. Other local processes can read the clips. Keep it off public networks.

## Add a scene

Place a browser compatible MP4 in media/ or set MEDIA_DIR to a trusted folder.
Use lowercase names such as malenia.commit.mp4, margit.pr.mp4 or godfrey.encounter.mp4.
The shelf accepts other two part names such as aelith.turned.mp4.
Restart after changes. Keep the files unchanged while the server runs.
To move the MP4 index to the front without recompression, use
`ffmpeg -i input.mp4 -c copy -movflags +faststart media/malenia.commit.mp4`.

## Playback

- GET /v1/catalog lists each stable scene path, byte length and SHA-256.
- GET or HEAD /v1/scenes/malenia.commit.mp4 supports a single byte range, ETag,
  If-Range and If-None-Match. Unknown scenes return 404.
- Run `npm test` for the HTTP contract.
- In the Yggdrasil POC branch, install mpv 0.40 or newer, open Ghostty and run
  `:let g:yggdrasil_stream = v:true` then `:Cutscene commit Malenia`.
  Esc skips the clip. This explicit preview never submits a commit.

## Rollout

Keep masters in private object storage. Publish immutable MP4s by digest, verify
size and checksum before updating the catalog and retain the previous version for rollback.
A future local cache can resolve the same paths from a signed origin, prefetch only
the next scene, and evict old files by byte budget. The current server reads local media.
No cloud credentials, remote downloads or uploads are required.
