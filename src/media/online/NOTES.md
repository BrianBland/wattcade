# Media server settings

- URL, enabled state, buffer and access token persist together in browser local storage.
- Legacy session-only tokens migrate on configuration read; persisted empty tokens win.
- Session storage failures cannot reset saved server settings.
- Connection UI reports persistent storage write failures and explains local token storage.
- Regression coverage: browser session end, legacy migration, token clearing, unavailable
  session storage, write failure, and connection form edits followed by remount.

## Streaming startup
- Picker prepares the opening buffer on enqueue; retains up to 128 MiB decoded audio and transfers it with analysis at Start.
- With the first 120s ready, Start lets go of a window in flight for a song beyond the buffer (`canSpare()`): a slow or silent server must not hold it up.
- Two fetch-ahead slots plus the window being analyzed; ordered analysis/commits so tempo hints and contiguous coverage stay stable.
- Start/preload request 120s (or queue end); playback fills the configured 120–240s horizon. Pause/resume remain 90/120s.
- `MixOpening` (`opening.ts`) keeps what the server sent for the first buffer's worth of the last mix, as Blobs (outside the page's memory: 6 MB a WAV piece). Restart and the same mix again decode from it; only full pieces that decoded are kept.
- Failures preserve committed windows; cancellation discards late results and aborts both outstanding requests.
- Search retries transient 429s while cancelled extraction slots release.
- Picker: a server that does not answer (`fetch` fails, or a proxy's 5xx) is asked again quietly after 4, 8, 16, then every 30 s, one request for
  the whole queue; its error stays on screen. Its first answer, good or bad, gives every waiting song its turn. What the server itself
  refuses (400, 401, 404) is final. Start never waits for such a try.
- Tests cover zero duplicate loads, bounds, order, cancellation, retry, simulated latency and engine startup/recovery.
- Timing collector is opt-in per player, fixed-size/run-local; fetch/decode/downmix/analysis/commit durations, counts, failures and peak activity.
- A piece the line has lost is given up: no answer after 95 s (the server gives up on it after 90 s), or 30 s without a byte while it arrives. A slow line is never cut off. After a failure the engine asks again after 1, 2 and then every 4 s.
