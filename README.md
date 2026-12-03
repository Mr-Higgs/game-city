# Dade City

An original browser-based 3D sandbox set in a fictional South Florida coastal city.

```sh
npm install
npm run dev
npm run build
```

The production build lives in `dist/` and can be served by a static host. Open the game with a WebGL 2 browser, then use **WASD** to explore the city survey and **T** to advance the local clock by four hours.

## City generation

`districts.ts` assigns districts and street names to grid coordinates. Adjust a district palette there; add or change architectural archetypes and block props in `city.ts`. Buildings and props use deterministic per-block seeds. The city streams 128-meter chunks around the camera anchor, batches shared meshes per chunk, and hides close-up detail at a distance. `lighting.ts` maps the simulation clock to the sky, fog and sunlight. No network requests or external assets are needed after the game loads.
