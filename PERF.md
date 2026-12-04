# Dade City performance report

## Reproduce the 30-second people-pass drive

Build and serve the production bundle with `npm run build && npm run preview`. With the NVIDIA driver active, launch an isolated Chrome instance:

```sh
google-chrome --headless=new --remote-debugging-port=9222 \
  --user-data-dir="$(mktemp -d)" --use-angle=vulkan \
  --enable-features=Vulkan --ignore-gpu-blocklist about:blank
```

Run `node drive-benchmark.mjs http://127.0.0.1:4173/ http://127.0.0.1:9222` from a Node 22+ shell. The script uses the starting Quay Flash, Balanced graphics, and a 1920×1080 drawing buffer. It fails if WebGL does not report a Tesla T4 or if the run lacks driving coverage. Check Chrome's GPU-process memory with `nvidia-smi` during the run. The output includes raw frame intervals, average FPS, and 1% low FPS (the reciprocal of the mean of the slowest 1% of frame intervals). Timings include traffic, turns and recovery from stops, not just periods at speed.

## Two-minute driving benchmark

- **Build:** `857c25c` production Vite output, served locally as static files.
- **Hardware:** NVIDIA Tesla T4, driver 580.196.07. Chrome 156 on Linux reported `ANGLE (NVIDIA, Vulkan 1.4.312 (NVIDIA Tesla T4 (0x00001EB8)), NVIDIA)` through WebGL 2.
- **Settings:** Balanced graphics; 1920×1080 drawing buffer; 60 Hz full-screen display. The 1280×720 run below also used Balanced graphics.
- **Method:** A desktop input script entered the Quay Flash, accelerated through Glassreef, steered at intervals, and tried to reverse out when blocked. It reentered the car after busts. At 1080p, 54 of 60 two-second state samples were in Driving mode. The route sampled Saltlight Dr, Coral Bell Ave, Dune Fern St, Tidewalk, Daybreak Blvd and Glassreef Promenade. Measurements include stops, traffic, pursuit and respawns; this was not an uninterrupted high-speed run or an all-district stress test.
- **Metric:** Browser `requestAnimationFrame` intervals over 120 seconds, including missed refreshes. Average FPS is samples divided by elapsed sample time; the lowest 10-second FPS is the minimum count per fixed ten-second bin divided by ten.

| Drawing buffer | Frame intervals | Average FPS | Lowest 10-second FPS | 95th percentile frame time | Frames slower than 55 FPS |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1920×1080 | 7,180 | **59.84** | **59.1** | 16.8 ms | 20 |
| 1280×720 | 7,198 | 59.98 | 59.9 | 16.7 ms | 3 |

The 1080p run cleared the **≥55 FPS** target in every ten-second window. The longest individual frame interval was 33.4 ms. These are display-paced timings, not a measurement of peak uncapped throughput.

## Five-minute scripted playtest

The same build ran for 300 seconds at 1280×720. The script accepted and passed the delivery on foot, paused and rebound a vehicle key, toggled the survey and time of day, and drove the getaway until detention and respawn. Chrome DevTools Protocol captured **zero console errors, uncaught exceptions, or error-level browser log entries**. It captured one distinct warning: `using deprecated parameters for the initialization function; pass a single object instead` (Rapier).

Raw timings, sampled game state, browser logs and the automation are in the session artifacts as `perf-1080p-results.json`, `perf-results.json`, `playtest-results.json` and `acceptance.mjs`. Apple Silicon Chrome and Safari were not benchmarked.
