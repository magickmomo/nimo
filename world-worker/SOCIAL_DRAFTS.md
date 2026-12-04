# Nimo’s Bluesky draft pilot

1. Apply `migrations/038_social_drafts.sql` to the target D1 before enabling the pilot. The production deployment workflow applies the additive migration before deploying.
2. The canonical Worker config enables `SOCIAL_DRAFTS_ENABLED`; other environments remain off unless explicitly enabled. Use the existing admin account and open **Settings → Social drafts**.
3. On a normal decision Nimo can choose to draft a thought or select one of his recent finished non-empty sketches. D1 enforces one draft per UTC day without a new timer or an extra model call. The private page loads up to 14 drafts on demand.
4. For the initial trial, copy a draft and optionally download its sketch as a PNG. Post manually from Nimo’s own Bluesky account only after reviewing the content. Use the separate tagged world link in the same post or a follow-up when length allows. No Bluesky credentials are needed for this pilot.

Tagged links identify the source and draft date for analytics, but do not collect visits by themselves. The next step is to capture aggregate landings (and, optionally, first exploration) and give Nimo only bounded per-post summaries. No analytics polling, publishing, replies, or direct messages are implemented here.
