# Dade City

An original browser-based 3D sandbox set in a fictional South Florida coastal city.

```sh
npm install
npm run dev
npm run build
```

The production build lives in `dist/` and can be served by a static host. Open the game in a WebGL 2 browser on desktop.

Play the current build at [dade-city.vercel.app](https://dade-city.vercel.app/).

| Control | Action |
| --- | --- |
| **WASD** | Walk; in a car, accelerate, brake/reverse and steer; move through the aerial survey |
| **Shift** | Run |
| **Space** | Jump on foot, handbrake in a car |
| **F** | Enter a nearby car, or exit after slowing down |
| **M** | Open the jobs board |
| **J** | Accept the selected job at its world marker |
| **Mouse drag** or **Q / E** | Orbit the camera |
| **V** | Switch between on-foot play and the aerial city survey |
| **T** | Advance the local clock by four hours |

## City generation

`districts.ts` assigns districts and street names to grid coordinates. Adjust a district palette there; add or change architectural archetypes and block props in `city.ts`. Buildings and props use deterministic per-block seeds. The city streams 128-meter chunks around the active player or aerial survey camera, batches shared meshes per chunk, and hides close-up detail at a distance. `lighting.ts` maps the simulation clock to the sky, fog and sunlight. `physics.ts` manages streamed Rapier obstacle colliders and a fixed-step capsule controller. `player.ts` builds the avatar and animates it based on motion, translates camera-relative input, and positions the third-person camera. No external assets or backend are required.

Run the deterministic map and movement checks with `npm test` (Node 22+).

## Vehicles

`vehicle.ts` defines the Quay Flash coupe, Saltline Wagon, and Kite Compact. Add a model spec to `carTypes` for its shape, mass, power, speed and grip; then spawn it alongside the other playable cars in `main.ts`. The chassis and tire forces are simulated by Rapier. The handbrake locks the rear wheels and reduces rear grip so the car can slide through a turn.

## Street life

`lanes.ts` connects the city's road grid into directed lanes. Cars brake at every junction, give the intersection to one car at a time, then follow a curve into the next lane. `street-life.ts` keeps a bounded population around the player and sends walkers down sidewalks; walkers run away from nearby fast-moving traffic.

## Jobs and pursuit

Select Sunwake Special (delivery), Night Signal (getaway), or Reef Run (checkpoint race) from the jobs board. Accept at the gold marker on the Tidewalk. The objective panel shows time remaining and whether the job passed or failed; the minimap points to the next destination. `missions.ts` holds each job's start, route and time limit. The wanted rating rises from crashes and reckless driving, and falls after you stay out of patrols' sight.
