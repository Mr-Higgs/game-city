# Design decisions

- TypeScript, Vite, Three.js (WebGL2) and Rapier. Production assets use relative paths for subpath hosting.
- An original kilometer-scale grid contains four distinct district types. A streamed 128-meter chunk window, distance-based details and per-chunk instancing keep the visible scene bounded.
- The player starts on the Glassreef promenade. The first milestone's flyover remains available as a separate view without moving the player. The simulation day lasts about 8.4 minutes; the local clock can also be advanced manually.
- The third-person view uses a collision-aware orbit and pointer dragging, with keyboard equivalents, instead of requiring pointer lock. The foot controller runs at a fixed 60 Hz and streams the same obstacle hulls that the city generates.
- Three fictional car models share a fixed-step Rapier raycast-wheel controller with distinct grip and power. Chassis roll and pitch are constrained for stable arcade handling; braking automatically switches to reverse at low speed. A production-target static preview serves the Vite build at https://dade-city.vercel.app/.
- AI cars follow directed lanes, yielding one at a time at all-way stops. Cars and sidewalk pedestrians are simulated in a bounded radius rather than everywhere in the city; pedestrians flee fast-moving cars along their walkway.
- Heat comes from hard vehicle impacts and reckless driving. Pursuit scales from one to five patrols, uses city geometry for line of sight, and resets the player and their available vehicles after an arrest.
- All three jobs launch from the same Glassreef dispatch so players can try them without first crossing the city. Gold local markers and a north-up minimap show the next objective.
- Graphics quality sets render resolution without changing simulation. Rebinding swaps conflicts, and the engine and mission cues are synthesized in the browser.
