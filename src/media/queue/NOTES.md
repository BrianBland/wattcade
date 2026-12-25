# media/queue — the saved music queue

- Pure, no DOM/IDB: `QueueEntry` (song id + origin, always 'manual' today) and the persisted queue v2.
- Queue key `wattcade.media.queue.<profileId>` is `{v:2, entries, mode}`; anything else is ignored and cleared (no migration).
- Wiring: MediaPicker reads/writes v2; RollingQueue still gets ids.
- Tests: queue.test.ts.
