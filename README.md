# Dade City

An original browser-based 3D sandbox set in a fictional South Florida coastal city.

```sh
npm install
npm run dev
npm run build
```

The production build lives in `dist/` and can be served by a static host. Open the game in a WebGL 2 browser on desktop.

Play the current build at [dade-city.vercel.app](https://dade-city.vercel.app/).

Choose **Play** to start. Settings are available from the title screen or pause menu. Graphics quality changes render resolution; Performance uses the lowest resolution. To rebind a control, select its key and press the new one. Conflicting bindings swap and settings persist in the browser.

| Control | Action |
| --- | --- |
| **WASD** | Walk; in a car or boat, accelerate, brake/reverse and steer; move through the aerial survey |
| **Shift** | Run |
| **Space** | Jump on foot, handbrake in a car, brake in a boat |
| **F** | Enter a nearby vehicle; slow the car, return the boat to the pier, or land the helicopter to exit |
| **W / S** | In a helicopter, pitch forward / back |
| **A / D** | In a helicopter, bank to turn left / right; pivot when hovering |
| **Space / Shift** | In a helicopter, climb / descend; release to hover |
| **M** | Open the jobs board |
| **J** | Accept the selected job at its world marker |
| **Mouse drag** or **Q / E** | Orbit the camera |
| **C** | Hold to look behind while driving |
| **V** | Toggle the aerial city survey |
| **T** | Advance the local clock by four hours |
| **Esc** | Pause, resume, or go back from a menu |

To take out the Sunwake Skiff, follow the pier east from the Tidewalk at the starting area. Walk to the end and press **F** at the boarding prompt. To get back on foot, steer alongside Sunwake Pier, slow down, and press **F** again.

## Architecture

`main.ts` wires input, the frame loop and HUD together. The simulation advances Rapier at a fixed 60 Hz; Three.js renders each display frame. `settings.ts` stores key bindings, graphics quality and audio preference. `audio.ts` generates the engine tone and mission cues using Web Audio, unlocked when you press Play. `wayfinding.ts` draws the local map, mission markers and objective panel independently of mission rules.

## City generation

`districts.ts` assigns districts and street names to grid coordinates. Adjust a district palette there; add or change architectural archetypes and block props in `city.ts`. Buildings and props use deterministic per-block seeds. The city streams 128-meter chunks around the active player or aerial survey camera, batches shared meshes per chunk, and hides close-up detail at a distance. `lighting.ts` maps the simulation clock to the sky, fog and sunlight. `physics.ts` manages streamed Rapier obstacle colliders and a fixed-step capsule controller. `player.ts` builds the avatar and animates it based on motion, translates camera-relative input, and positions the third-person camera. No external assets or backend are required.

To add a district, define its name, type and palette in `districts`, assign it a region in `districtAt`, add its building/prop rules in `city.ts` and give it a map color in `wayfinding.ts`. Update the coordinate expectations in `districts.test.mjs`.

Run the deterministic map and movement checks with `npm test` (Node 22+).

## Vehicles

`vehicle.ts` defines the Quay Flash coupe, Saltline Wagon, and Kite Compact. Add a model spec to `carTypes` for its shape, mass, power, speed and grip; then spawn it alongside the other playable cars in `main.ts`. The chassis and tire forces are simulated by Rapier. The handbrake locks the rear wheels and reduces rear grip so the car can slide through a turn.

`boat.ts` defines the Sunwake Pier and the Sunwake Skiff. The skiff floats at the ocean surface, drifts as it turns, and stays clear of both the beach and pier.

Look for the **H** on the minimap to find a Sunwake Scout helicopter. The closest pad to the starting point is at Glassreef Landing, just inland from the Tidewalk. Sunwake Airfield is on the north edge of the city. `aviation-sites.ts` defines the pad locations and airfield footprint; `helicopter.ts` handles flight and landing.

## Street life

`lanes.ts` connects the city's road grid into directed lanes. Cars brake at every junction, give the intersection to one car at a time, then follow a curve into the next lane. `street-life.ts` keeps a bounded population around the player and sends walkers down sidewalks; walkers run away from nearby fast-moving traffic.

## Jobs and pursuit

Select Sunwake Special (delivery), Night Signal (getaway), or Reef Run (checkpoint race) from the jobs board. Accept at the gold marker on the Tidewalk. The objective panel shows time remaining and whether the job passed or failed; the minimap points to the next destination and marks nearby patrols in red. `missions.ts` holds each job's start, route and time limit. The wanted rating rises from crashes and reckless driving, and falls after you stay out of patrols' sight. The wanted display tells you when a patrol has spotted you, when you've broken sight, and how close you are to being busted during detention.

To add a job, append a unique ID, display name, summary, mission type, time limit, starting position and route to `missions`. Coordinates are world meters on the X/Z plane. A delivery uses a destination, a race uses ordered gates, and a getaway uses heat instead of waypoints. The jobs board is generated from those entries. For a new mission type, add its objective and completion rules in `MissionBook` and cover them in `missions.test.mjs`. `heat.ts` owns the wanted and arrest rules; `police.ts` handles patrols and line of sight.
