# Cadenza audio resolver

- Separate Node/tsx HTTP service; no new npm runtime dependency. yt-dlp and ffmpeg are
  external executables because extraction/transcoding cannot run in the static site.
- Only individual HTTPS YouTube/SoundCloud track pages; no arbitrary URL proxy, cookies,
  credentials or DRM support. No playlists. Public search uses ytsearch/scsearch.
- SoundCloud text searches load our own yt-dlp plugin (`yt-dlp/`, no other plugin folder is read): it skips the cover lookups, 10 of a search's 11 requests.
  Song lookups and pieces run without it. A missing folder or a plugin that fails only makes the search slow again.
- API v2 health/search/chunk; WAV windows ≤40 s (90 s timeout).
- Temporary-file cleanup, 64 MB output limit, 12-hour streamed tracks; exact section cuts via ffmpeg.
- Node JS runtime enabled for yt-dlp-ejs; install yt-dlp[default].
- Localhost bind by default; non-loopback requires a token; exact-origin CORS; two pieces and two searches at once at most. A search whose browser hangs up is stopped, like a piece.
- Tests: service.test.ts (mapping, URLs, safe argument passing, cleanup), server.test.ts
  (real localhost HTTP, origin/token controls, health/search/chunk/errors).
- Live YouTube probe blocked by environment outbound proxy. Fixture Chromium smoke passed
  through the real service, analysis worker, mix planning and playback.
- API v2 browser checks: both providers, WAV/worker playback, chunk boundaries, crossfade, pause, starvation/recovery, eviction; Cadenza road updates.
- Cloudflare Tunnel setup and systemd template: docs/CADENZA_STREAMING.md.
- Search reports rejection reasons for direct links/all-filtered results rather than returning an unexplained empty list.
Streams up to 12 h, ≤40 s windows; range requests do not apply full-source filesize caps.

- Range requests pass browser-disconnect cancellation through to yt-dlp and ffmpeg; HTTP tests cover two concurrent jobs, 429 at capacity, and slot release.
- One lookup per song (`savedLookups.ts`): yt-dlp says once where a song's audio is, all pieces (also two at once) share that answer, and
  ffmpeg cuts them with yt-dlp's own two steps, so the files are the same byte for byte. Memory only, 200 songs, 3/4 of the address's own
  expiry and at most 5 h (30 min if it names none). A piece that can't be cut this way goes yt-dlp's way once; a song that never
  could stays there for 10 min. Lookups that fail are reported as before, not tried twice. All within the request's 90 s.
- ffmpeg exits 0 with a short file when the connection drops halfway: `cut` checks the length. It also prints the signed addresses it opens,
  even at `-loglevel error`: its output is thrown away. `--dump-single-json` ignores `--match-filters`: `readLookup` checks live/length itself.
- YouTube sends requests for more than about 10 MB at 32 kB/s, and ffmpeg asks for everything up to the file's end. So a piece of a mix longer than
  about 10 min took yt-dlp's way 22-28 s; `cut` bounds the request (`-end_offset`, estimated from size and length; off by 2 MB at most in three
  mixes of 1.5 to 3.5 h, there is room for 5; the length check catches a miss). yt-dlp names the limit (`http_chunk_size`).
- One step instead of two (address straight to WAV) would take half the time and skip a lossy re-encode, but it changes the sound.
