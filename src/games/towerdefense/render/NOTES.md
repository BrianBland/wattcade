# Dynamo Defense renderer

- The ride, workshop and garage battlefield use `render3d/world.ts`. The canvas overlay projects touch targets, weapon indicators and pad markers through the same camera. DOM menus, the radar and the shell HUD carry ride information.
- Campaign tiles, mode cards and the loading view share one image per map. Vite generates stills with the game’s preview worker, serves them on demand in dev, and emits them into `dist/td/previews/` on every production or live build. The input-keyed cache lives in `.cache/td-previews/`. Quick Ride and Endless rerolls render their own stills in a worker.
- The garage starts preparing the playable selection while the rider browses. Ground painting runs in a worker alongside alien pool preparation. A change of selection cancels obsolete terrain work. Starting or retrying the same map reuses its prepared world.
- A ride that still needs preparation holds the simulation clock and trainer until the world has drawn its first frame. The loading view shows progress and offers Back. A failed build also offers Retry. Headless simulations run independently.
- For visual checks, open `/dev/towerdefense.html?manual=1&select=3`. Compare the mode cards, level grid and selected battlefield in landscape and portrait. Use `window.__td.advance(seconds)` to drive the ride.
