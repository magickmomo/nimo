# Terminal draft writer

This separate, service-binding-only Worker writes inert files to the fixed private
`hello-nimo/nimo-workshop` repository. One branch per UTC date, with multiple projects and same-day revisions recorded as non-force commits. It does not run,
merge, deploy, publish, or invoke a model. It will refuse a public repository, a
changed repository identity, or a base tree with GitHub Actions workflows.

Do not add public routes, version preview URLs, or a workers.dev hostname.
Deploying the Terminal UI does not enable its coding action. Only after explicit
approval to activate, either reuse the existing isolated Workshop Worker via a content-only update
that preserves its secret and leaves public routes and schedules off, or
configure the writer's `WORKSHOP_GITHUB_TOKEN` as an
encrypted secret restricted to that private repository. Bind the private service to the
world Worker as `WORKSHOP_WRITER` with `TERMINAL_ENABLED="true"`. The repository
must have `main` initialized. Leave the branch private and review the source
before executing it anywhere. No credential belongs in the world Worker,
configuration files, logs, or model prompt.

Local verification: `node --test workshop-writer/worker.test.mjs`. Its transport
is stubbed and it does not contact GitHub.


## Independent repositories
Each project slug creates hello-nimo/<slug>-draft (private). Explicit publish
creates hello-nimo/<slug> (public) and copies only selected files from the
verified private revision, without sharing history. Pages is configured from
main/root. Unpublish disables Pages and removes release files; public history
cannot be retracted. No repository deletion, visibility changes, workflows,
or arbitrary API access are exposed. Existing dated drafts can be imported.
A maximum of 20 projects is initially allowed. Interrupted creations fail closed
and need operator reconciliation. Registry KV assumes the existing single world
decision writer; do not expose or bind the service to concurrent callers.

Activation requires a new private PROJECT_REGISTRY KV binding and a dedicated
hello-nimo fine-grained token WORKSHOP_REPOSITORY_TOKEN covering newly created
repositories, with repository creation/administration, Contents and Pages
permissions as required by GitHub. Never grant workflow permissions. Verify
the account and permissions before enabling WORKSHOP_REPOSITORIES_ENABLED.
Keep the existing private draft token separate. Enable WEBSITE_PROJECTS_ENABLED
in the world Worker only after the service is configured. Publishing additionally
requires WORKSHOP_PUBLISH_ENABLED and WEBSITE_PUBLISH_ENABLED. Both default off.
The writer remains service-binding-only. A release commit is not proof of live
deployment. Browser testing and public gallery remain future work.

## Production content-only deployment

Once the private service is activated, the Deploy private Workshop publisher workflow
runs tests on pull requests and updates **only** the existing `nimo-workshop-test`
Worker on main changes to this directory or the workflow. It uses the existing
`world-004` environment and Cloudflare Worker deployment credentials. No new
resources, permissions, secrets, routes, schedules, migrations, or model calls
are needed. The deployment checks the world service binding, private subdomain
settings, 100% active version, and existing secret/registry bindings first. It
uploads ES module content through the content-only endpoint, then verifies the
configuration and exact deployed source. An already-current version is a no-op.
The workflow can also be dispatched manually from main. On failure, inspect the
reported step and active version; do not retry by replacing the Worker settings.
