# Optional Three.js view

Open `/world?renderer=three` to compare renderers. **Use original map** returns
to SVG without reloading, and **Use Three.js** switches back. Plain `/world`
stays on SVG. If WebGL is unavailable, SVG remains visible and interactive.

Both modes use the same live snapshots, SVG hit targets and camera controls.
Nothing changes Nimo's state, navigation or actions. The preview retains the
prototype's blue-fruit tree and original art for the other objects. The only
new model is the shop (`store_001`, column 12, row 5). The model is sized for a 3×2
visual footprint (columns 12–14, rows 4–5) with a low sandstone apron. The
model is scaled uniformly; its original interaction tile and
walkability stay the same. Its locally served GLB
is byte-identical to World 005's `shop.glb` at commit `49653aa488229a8d` (blob
`df28fff22f285c6322b7135acf65999f0a4f2e64`). It replaces the Three.js shop
billboard when loaded; the SVG-derived billboard is its fallback.
