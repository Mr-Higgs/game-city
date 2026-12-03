# Design decisions

- TypeScript, Vite, Three.js (WebGL2) and Rapier. Production assets use relative paths for subpath hosting.
- An original kilometer-scale grid contains four distinct district types. A streamed 128-meter chunk window, distance-based details and per-chunk instancing keep the visible scene bounded.
- A flyover survey lets the first world milestone be explored before the on-foot controller lands. The simulation day lasts about 8.4 minutes; the local clock can also be advanced manually.
