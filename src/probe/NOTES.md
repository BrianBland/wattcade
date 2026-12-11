# BLE capability check
- `/shift-probe.html`: isolated CORE native ratio / FTMS hill experiment; instructions in `docs/NATIVE_SHIFTING_TEST.md`. Logs requested commands and raw responses; hardware validation pending.
- `/probe.html` logs secure context, origin, and requestDevice/getDevices method availability at startup.
- Check saved devices lists authorized IDs without a picker, scan, or GATT connection.
- Repeat on the same origin after reload/relaunch to measure permission persistence.
- Tests: `pnpm vitest run src/probe`; typecheck and build.
- Saved-device diagnostics report gatt.connect/addEventListener types to verify returned objects support reconnect on Bluefy.
- Check saved devices fills a selector; Connect selected saved device tests GATT directly with an 8 s timeout and reports bare native rejections. Compare with Pick HR on the same origin.
- Pick HR matches the app: full HR UUID with no optional services, then short UUID on request failure; logs picker failures separately from GATT.
- Discover then connect saved device waits up to 10 s for device.watchAdvertisements plus advertisementreceived, aborts the scan, then tests GATT without a chooser. After reload, test this before Pick HR to isolate discovery from picker initialization.

- Both probes share Copy/Share/Download/Show log with selectable text fallback for Bluefy. Downloads attach anchors and retain blob URLs for 60 seconds.
