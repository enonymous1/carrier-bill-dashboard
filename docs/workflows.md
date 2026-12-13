# GitHub Actions workflows

| Workflow | Trigger | What it does |
|---|---|---|
| `ci.yml` | push/PR to `main`, manual | Calls the reusable check workflow. |
| `check.yml` | `workflow_call` | Python tests, ruff, site checks, build staging smoke test, JS syntax + core tests. |
| `pages.yml` | push to `main`, manual | Validate (reusable check) → build (stage `_site/`, upload Pages artifact) → deploy, as separate jobs. Splitting build and deploy avoids the "Found 0 artifact(s)" visibility transient and lets a failed deploy re-run without uploading a second artifact. |

## Actions used

| Action | Vendor | Typical usage |
|---|---|---|
| [actions/checkout](https://github.com/actions/checkout) | GitHub | Check out the repository. |
| [actions/setup-python](https://github.com/actions/setup-python) | GitHub | Install the pinned Python for tests/tools. |
| [actions/setup-node](https://github.com/actions/setup-node) | GitHub | Install Node for JS syntax/core tests. |
| [actions/configure-pages](https://github.com/actions/configure-pages) | GitHub | Configure GitHub Pages for the deployment. |
| [actions/upload-pages-artifact](https://github.com/actions/upload-pages-artifact) | GitHub | Upload the staged `_site/` as the Pages artifact. |
| [actions/deploy-pages](https://github.com/actions/deploy-pages) | GitHub | Deploy the uploaded artifact to GitHub Pages. |

Dependabot watches GitHub Actions only (grouped, monthly); the site has no
package-manager dependencies. PDF.js is vendored and pinned manually —
update `assets/vendor/` from a pdfjs-dist release and note it in the
changelog.
