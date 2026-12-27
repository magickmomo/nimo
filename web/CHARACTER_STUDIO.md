# Character Studio
Owner settings → Character Studio at /world/settings/character. The base is the
actual Pebble-v5 GLB from PR #348 (original palette, +6.97% rear shell depth).
The editor and world use the same loader, pose functions, material response,
and deterministic mesh deformation. Default parameters restore the original
asset; edits are always calculated from its original vertices, never from a
previous deformation. The Blender generator remains the source of the base GLB.
Exported GLBs include the edited model's named mesh hierarchy and fitted helmet;
runtime animation and felt shader are applied by the garden rather than baked
as Blender animation clips. Export settings separately to reproduce edits.

## Preview safety
On Vercel Preview (and local development), saving and applying versions writes
only to localStorage in the current browser/origin. Preview garden readers
use that same local data. The owner Web API refuses preview writes even when
the preview shares a production Worker URL; no production D1 migration or
remote write is needed to test the preview.

## Initial production rollout (requires approval)
1. Apply migration 106 to the canonical World Worker using the project's
   documented production migration procedure; deploy the updated Worker.
2. Release the web code with VERCEL_ENV=production. New appearance requests
   are separate from world snapshots and model decision context.
3. Verify owner-only history and write access; verify the public read returns
   only active cosmetic parameters. Test save without apply, save/apply, restore.
4. Active changes are fetched on opening the 3D garden and every 30 seconds
   while visible; open tabs update on focus or the same-tab appearance event.
   The original model is the safe fallback before first successful read and
   if the storage service is unavailable.

Version history is immutable, bounded to 100 versions; restore selects an
existing version (or the original model), without deleting history. A saved
version never becomes active unless the owner explicitly applies it. No changes
to simulation state, memories, economy, or model/tool budgets.
