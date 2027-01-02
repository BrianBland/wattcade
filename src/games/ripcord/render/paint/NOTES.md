# RIPCORD painter (render/paint)

The dying megacity behind and under the fight. Two surfaces: full-resolution paintings (the backdrop and the walls of the level), and over them a low-resolution pixel stage (alpha where they show) that holds the level's edges and props, light and weather. The fighters are drawn on a finer layer of their own (`run/sprites.ts`).

## A frame
```ts
const g = stage.begin(), v = stage.view(frame.camera);
painter.back(g, frame, state, v.toScreen);    // haze, play band, level, props, light pools
/* actors */
painter.front(g, frame, state, v.toScreen);   // ground fog, weather, grade (nothing additive)
stage.present(ctx, 0, 0, frame.camera, { under: (g) => (painter.under(g), painter.walls(g)) }); // backdrop, walls, then the stage
```
`painter.ready()` loads the first district, `prepare(snapshot)` the snapshot's, `prefetchAll()` the rest one at a time. `resize` covers the HUD inset (backgrounds are full-bleed). `render/opening.ts` paints what a ride opens on while the rider is in the lobby.

## Five layers (`hires.ts`), each faster than the one behind
1. **far**: sky and horizon.
2. **god**: the district's dead god, one painting, whole, crossing the sky once from the district's first step to its last. Never repeated, never cut off.
3. **line**: a distant skyline over his feet, made from the city's own plate, lost in the air.
4. **mid**: the city, walked back and forth between irregular turning points so landmarks don't repeat evenly, with its lower levels going down into the dark (`depthPlan`).
5. **near** (`drawNear`): dark structures (masts, tanks, chimneys) standing one at a time in front of the city, in an uneven order.

Then the level itself. Backdrop plates are sized to the screen, not to world units, and composed to the camera's `framing`, so a zoom never resizes the city. Each is pre-scaled once and copied 1:1.

## So the fighters stand out
- Plates ship a little blurred and coated in the district's air; `band.ts` darkens the city behind the platforms he is near; `run/mist.ts` puts a soft disc of air behind him and every living enemy.
- He wears a line in his blade's colour, enemies an ember one that turns yellow while they wind up.
- Depth is told by value: far brightest, near and level darkest. Nothing additive is drawn over the actors.

## Colour
- A district's suit is its lead light, not a tint over everything: stone and trim stay near neutral, `Look.signs` holds at least three hue families (`paint.test.ts`).
- Bright saturated red (hue 345–9, saturation ≥ 0.6, value ≥ 0.74) belongs to the hero, blood and danger. No look colour or plate may carry it; warmer, darker reds may. The test measures the shipped plates.

| `districtName` | player reads | key | lead light |
|---|---|---|---|
| Bell yard | Antenna Roofs | bellyard | teal rain, sodium windows |
| Kennel Line | Maglev Kennels | kennel | Volt cyan |
| Red Quarter | Night Market | market | Blood red, ember lanterns |
| Foundry | Bone Foundry | foundry | Maw amber |
| Ossuary | Scrapyard | ossuary | Siren violet |
| Clockwork cathedral | The Heart | cathedral | crimson and violet |
| Daybreak | Daybreak | daybreak | pale smog dawn |

## The level (`solids.ts`, `facade.ts`, `tower.ts`)
- The wall under every floor, roof, ledge and stair is a painting (`drawFaces`): one plate per district, seen square on, storeys sinking into the dark. Its top row sits at the floor, each building starts at its own place on the plate, and its corners take the plate's steel column. Posts and tower decks are cut from the same plate. The bake returns `faces` and leaves the stage clear there, so anything the wall should carry (lamps, signs, props) is drawn on the stage over it.
- One look per district (`districtOf`), whatever the stage theme. The look follows `districtName`.
- Feature data: window/door/banner/pipe/rail have (x, y) at the bottom left; chain and hook at the anchor, h = length; torch at the flame.
- Each room bakes once into its own canvas (at most 10 kept), ahead of time in small steps under 1.5 ms a frame. Only a seek bakes one at once. `roomId` tells a tower from the same place without one.
- Tower storeys carry lit rooms, shops, signs with small writing and dim screens, all baked: only the lights they return cost anything per frame.
- Towers are buildings cut open, or bare catwalks. Doors are baked shut; `drawDoors` paints the open ones.
- Things he can break and things he can't never look alike: static props are cables, bollards, drums, vents, junk.

## Pixel light (`light.ts`)
Lights, haze and fades in the stage are flat bands with a dithered seam, never a canvas gradient (`light.test.ts`). Over the backdrop the haze strips are smooth. The painter's clock stops only while the whole presentation holds (the Afterimage).

## Art (`tools/ripcord-art/`)
`hires.py` grades the city plates, then `lines.py` makes the skylines from them; `gods.py` cuts out the gods; `fronts.py` makes the walls and the near structures; `paint.py` makes the tile atlas. Output in `art/hi/` with sizes and measured reds in `hi.json`. After a bake look at every district in both orientations: tests catch gaps and reds, not taste.

## Cost
Software rendering on a desktop, whole renderer at 1180×820, varies 7–24 ms between districts and by as much as 5 ms between runs of the same build: compare two builds back to back. Expensive by experience: full-screen additive light, scaling plates per frame, canvas gradients, reading pixels back. The iPad has not been measured.
