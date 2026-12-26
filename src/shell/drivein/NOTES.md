# Drive-In channel update

- Lineup: Live, Comedy, Animals, Surreal, Commercial, Goth, Meme, Lofi Girl, Kittens, Puppies.
- Infinite Slop names come from the Channels menu supplied by the user, not the homepage's category buttons.
- User confirmed Goth's page URL is `https://infiniteslop.ai/?ch=goth`.
- Ads migrates to Commercial; Top/Newest and other retired selections fall back to Live.
- YouTube uses the official IFrame API with native controls, origin and referrer, inline muted autoplay and tap-to-unmute.
- The user-supplied `h-Z0wCdD3dI` is included unchanged and labeled Puppies as requested by the user.
- Kittens uses user-verified `-m_nQT62B4Y`; Lofi Girl uses user-verified Halloween stream `1-LpQekNa9g`. Puppies remains `h-Z0wCdD3dI`.
- Player destruction cancels timers and pending API setup to prevent background audio after switching/leaving.
- Autoplay blocking stays interactive; transient errors retry, unavailable embeds skip once.
- A channel that has played is retried 20 times (just under two minutes, or five and a half when nothing answers at all) before it is skipped: it is likely the connection. One that never played is skipped after 3. A picture that stands still for 8 s counts as a failure; the `stalled` event is not used (too early, once, or never).
- When every channel has failed it is the connection: one channel at a time is tried (after 5, 10, then every 15 s; the name on the dial follows, without the flip effects) until one plays, then it goes back to the rider's channel. Channels that had failed while others played stay skipped.
- YouTube height is at least 200px on supported iPad layouts; HLS retains the existing Safari/iPad limitation.
- Automated checks: Drive-In tests (including mocked YouTube lifecycle), typecheck and build.
- External playlist contents, distinct feeds and current YouTube embed availability could not be checked: network policy blocks direct access. Validate on iPad/Bluefy before merging.
- User testing: Live and Puppies work; all six Slop reruns are identical; Lofi Girl and Kittens are skipped. User subsequently supplied the actual Goth request: `/api/channel?ch=tag&q=goth&r=e6243w`. Fix every tag to use `ch=tag&q=<tag>`, replacing the generic-feed URLs.
- Follow-up: YouTube readiness gets its full timeout after the API download; skipped streams report a readable reason and log the original error code/video ID.

- Source URLs are corrected from user-observed requests and working YouTube links; embedded playback of the replacements and distinct tag contents still need device confirmation.
