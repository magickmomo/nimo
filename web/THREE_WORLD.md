# Three.js world prototype

Open `/world?renderer=three` to opt in. **Use original map** lets you compare
with the SVG in the same session. Without WebGL 2 or if rendering fails, the
original map remains interactive and visible.

The prototype keeps the same movement timeline, visibility, world API and
actions. Three.js owns the visual frame: a textured terrain backdrop and
separate existing sprites at real (tile X, height, tile Z) positions, viewed
through an orthographic camera calibrated to the SVG. The SVG still provides
the artwork, accessible hit targets and popup anchoring. Some decorative CSS
pulses use a still frame in Three.js; walking, sleeping poses and route
geometry use the existing game state. The next asset step is to replace one
billboard at a time with a glTF model at the same world anchor, without changing
the simulation. See `app/world/three-world.ts`.
