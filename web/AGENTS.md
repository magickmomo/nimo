# Web app

- `app/world/page.tsx` composes the garden UI; existing panels sit beside the route. Keep interaction logic in the owning feature, not in a generic helper.
- `app/api/world/` proxies to the Worker. Keep internal credentials server-side and preserve the distinction between signed-out and admin data.
- Import engine rules from the shared model (existing `lib/` re-exports are compatibility bridges). Preserve desktop and mobile behaviour when moving code.
