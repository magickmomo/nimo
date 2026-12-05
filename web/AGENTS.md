# Web app

- `app/world/page.tsx` composes the garden UI. `use-world-snapshot.ts` owns session and snapshot polling; `world-stage.tsx` and `use-world-camera.ts` own map presentation; `world-journal-panel.tsx` owns history and export; `world-panel-controls.tsx` and `world-details-drawer.tsx` own dialogs and details.
- `app/api/world/` proxies to the Worker. Keep internal credentials server-side and preserve the distinction between signed-out and admin data.
- Import engine rules from the shared model (existing `lib/` re-exports are compatibility bridges). Preserve desktop and mobile behaviour when moving code.
