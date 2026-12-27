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
- Localhost bind by default; non-loopback requires a token; exact-origin CORS; two jobs max.
- Tests: service.test.ts (mapping, URLs, safe argument passing, cleanup), server.test.ts
  (real localhost HTTP, origin/token controls, health/search/chunk/errors).
- Live YouTube probe blocked by environment outbound proxy. Fixture Chromium smoke passed
  through the real service, analysis worker, mix planning and playback.
- API v2 browser checks: both providers, WAV/worker playback, chunk boundaries, crossfade, pause, starvation/recovery, eviction; Cadenza road updates.
- Cloudflare Tunnel setup and systemd template: docs/CADENZA_STREAMING.md.
- Search reports rejection reasons for direct links/all-filtered results rather than returning an unexplained empty list.
Streams up to 12 h, ≤40 s windows; range requests do not apply full-source filesize caps.

- Range requests pass browser-disconnect cancellation through to yt-dlp; HTTP tests cover two concurrent jobs, 429 at capacity, and slot release.
