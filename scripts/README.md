# Rebuild the pedestrian kit

Use Blender 4.5.7, the [MPFB 2.0.18 extension](https://github.com/makehumancommunity/mpfb2/tree/v2.0.18), and gltfpack 0.17 with Basis Universal 1.16.4 (`basisu` on PATH). Install MPFB in Blender's user extension repository, then extract the [CC0 MakeHuman System Assets](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) archive to a directory; it must contain `clothes/`, `hair/`, `skins/` and `eyes/`.

```sh
blender -b --addons bl_ext.user_default.mpfb --python-exit-code 1 \
  --python scripts/generate-crowd.py -- \
  --assets /path/to/extracted-assets --work /path/to/intermediates \
  --output public/crowd/pedestrians.glb
```

The 12 body profiles each export four fitted combinations. Edit the outfit, hair, shoe or accessory selection in `generate-crowd.py` to regenerate combinations; the near model uses the assigned combination, while mid/far reuse the body's first combination so enough walkers can share draw calls. All parts share one cutout color atlas. LOD0 is skinned and procedurally posed; LOD1 and LOD2 use instanced geometry with progressively fewer triangles and simple root motion.
