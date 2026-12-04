# Nimo owner authentication
This Worker stores Better Auth users and sessions in the dedicated nimo-auth D1 database, never in nimo-world. Registration is closed. The existing world owner token is still supported during rollout. Public world data is unchanged.

## Preview and first use
Configure the Worker secrets BETTER_AUTH_SECRET and NIMO_AUTH_PROXY_SECRET with separate strong, random values. The Next.js deployment needs NIMO_AUTH_WORKER_URL plus that same NIMO_AUTH_PROXY_SECRET as server-side environment values. For first-time setup, set NIMO_ADMIN_SETUP_CODE as a sensitive server-only environment variable scoped to the protected preview branch. Generate a random 32-byte value in hex or base64url (for example, `openssl rand -hex 32`). Never put any of these values in Git. The existing WORLD_OWNER_TOKEN is not needed for administrator setup.

Open /login from the protected preview. Enter your setup code, email, and password under **Create administrator**, then sign in with only your email and password. The code cannot create a second account and can be removed from the preview configuration after setup. Test **Account → Sign out** before considering retirement of the owner-token fallback.

## Checks and deploy
Run npm ci, npm run typecheck, npm run build and npm test in this directory. Tests use an isolated local D1 and do not contact the live world. The **Check and deploy Nimo Auth** GitHub workflow checks pull requests and accepts manual deployments from main only; it uses the existing world-004 CI credentials, migrates only the auth database, and deploys only nimo-auth. A Worker may be deployed ahead of the web rollout because the production Next.js deployment is unchanged until it opts in to the two server-side settings. The health endpoint exposes readiness only.

The Next.js bootstrap path is disabled unless explicitly configured. It requires a same-origin POST and matches a separate server-side setup code; the Worker atomically creates at most one owner. The Worker requires a distinct server-to-server secret on all non-health requests. The browser never calls the Worker directly. Keep the legacy login configured until the password workflow is verified. No email reset flow is included in this rollout; do not disable the fallback.
