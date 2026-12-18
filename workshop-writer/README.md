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
