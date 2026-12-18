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


## Persistent projects and optional Pages publishing

The new private `POST /projects` endpoint stores editable projects under
`creations/<slug>/` on the private `workshop/projects` branch. Its operations
are list, legacy (list drafts for a UTC date), inspect, read (800-character
chunks), write (replace one file), delete, import (copy a dated draft), publish
and unpublish. Mutations use the inspected branch revision and non-force Git
updates. Project limits: 32 text files / 64 KB, max 16 KB per file; only relative
HTML, CSS, JS, JSON, SVG, TXT and Markdown files. No project executes on the
server or obtains credentials. Existing dated branches are preserved.

To activate the world action, deploy the private writer first, then set
`WEBSITE_PROJECTS_ENABLED=true` in the canonical world Worker (requires the
private ARCHIVES R2 binding). The result of an action is stored in a private
R2 object and included only at the Terminal on the next turn, not in public
events. Keep the existing Terminal action available for legacy drafts.
No extra model call is made.

To enable publishing, create the separate **public** `hello-nimo/creations`
repository, initialize main, add an empty `.nojekyll` file and enable Pages
from main / root. Reserve the site slug directories for Workshop releases; do
not store other projects in them. Keep the existing workshop repository
private. Store a separate fine-grained PAT scoped to the public repo
(Contents read/write) in the private writer as `WORKSHOP_PUBLISH_TOKEN`,
and configure `WORKSHOP_PUBLISH_REPO_ID` with its verified numeric ID and
`WORKSHOP_PUBLISH_ENABLED=true`. Then set `WEBSITE_PUBLISH_ENABLED=true`
in the world Worker. Both flags must be explicitly activated. Publishing is
opt-in for an individual revision/file selection. Nothing is automatically
released. A successful release confirms the Git commit, not the asynchronous
Pages deployment. The site URL is
`https://hello-nimo.github.io/creations/<slug>/`; removal cannot retract
public Git history or copies. This is static hosting only; no server apps or
arbitrary dependencies. Treat public creations as untrusted code on their
own origin, without visitor accounts or private world credentials.

Run `node --test workshop-writer/*.test.mjs` to exercise the stubbed
private writes, reads and release boundary. No live calls are made by tests.
