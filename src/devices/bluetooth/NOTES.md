# Shared Bluetooth lifecycle
- `lifecycle.ts` serializes discovery/setup transactions; notifications stay concurrent.
- `ConnectionLifecycle` owns initial retry, one bounded recovery sequence, the looking after it, cancellation and cleanup.
- `Attempt` checks ownership before/after every step; connect deadline 15 s in adapters, other steps 8 s.
- A drop during setup ends a wait for the device's own data (a strap's first beat) at once. Native calls are left to the browser: while
  one is open it holds the queue (`dropsAgain.test.ts`).
- Failed setup disconnects, drains native promises up to 2 s, then retains the queue for 500 ms.
- Pending native connect promises are tracked by ID; new setup waits up to 5 s and won't stack another connect.
- Native disconnect completion is not inferred from a JS timeout; late native results are logged.
- Recovery uses 2/4/8/15 s delays, then offers manual retry. Initial retry waits 2 s.
- After that `look()` makes one ordinary, silent try every 15 s (30 s after 20 tries, 60 s after 40) until the device is back or
  closed. It has the lowest priority: `goFirst()` marks everything else (setups, recoveries, `pickDevice()`), which stops a look
  under way at once and keeps new ones from starting. Lost devices take turns; none while the page is hidden; never a second
  connect() while one is still pending. A device that a look found and that drops again within a minute goes straight back to
  looking, at the same pace. In the log: only the first of equal failures, and the return.
- Ring log retains 600 timestamped lines; shell exports it locally on request.
- Tests: `npx vitest run src/devices/bluetooth`; see `docs/BLUETOOTH.md` for sources/hardware checks.
- No new dependencies or changes to shared contracts.
