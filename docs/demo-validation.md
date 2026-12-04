# Analytics demo validation

Verified on branch `codex/urly-interactive-demo` from `origin/main` at `9b4ba2f`. GitHub shows the [backend performance PR](https://github.com/alexmekhail/URLy/pull/9) and [Focus frontend PR](https://github.com/alexmekhail/URLy/pull/10) merged.

## Isolation decision

A separate deployment and database would need provisioning and maintenance. A separate datastore or server session would need authentication boundaries, request limits, and resource cleanup. URLy instead derives the synthetic links and analytics in the browser and keeps mutations in React state. Demo links use the reserved `urly.example` host and the reserved example destination `example.com`. The `/dashboard/demo` page uses the established dashboard rewrite, so demo aliases never enter the redirect namespace. Reloading or exiting ends the workspace.

The link table, statistics panels, charts, and QR dialog serve both views. The admin routes retain their existing API calls and server-side API-key checks. The demo route neither reads that key nor calls an API. The public exact-slug lookup and redirect remain part of the existing service contract.

## Validation results

| Command or check | Result |
|---|---|
| `git fetch origin main` and `git switch -c codex/urly-interactive-demo origin/main` | Fetched and branched from the merged Focus revision. Existing README edits carried forward. |
| `dotnet restore urlshortener.sln` | Passed. |
| `dotnet build urlshortener.sln --no-restore -c Release` | Passed with zero warnings and errors. |
| `dotnet test urlshortener.sln --no-build -c Release --logger 'console;verbosity=minimal'` | 77 passed with disposable PostgreSQL and Redis. Includes admin authorization, redirect eligibility, click ingestion, cache consistency and outage coverage. |
| `docker compose -p urly-demo-validation --profile observability config --quiet` | Passed. |
| `URLY_DB_PORT=5487 URLY_API_PORT=5187 docker compose -p urly-demo-validation up --build -d` | API image built and isolated stack started. A temporary Compose override allowed the browser test origin on port 3187. |
| `docker compose ... exec -T redis redis-cli --scan --pattern 'urly:redirect:v1:*'` | Only the real sample redirect's key appeared after the demo smoke test. |
| `docker compose ... stop redis` and `curl` to the local sample slug | 302 to the expected example destination during outage. |
| `URLY_REDIS_CONNECTION= docker compose ... up --no-deps --no-build -d api` and `curl` to health and the sample slug | API became healthy and returned the expected 302 with PostgreSQL only. |
| `OTEL_EXPORTER_OTLP_ENDPOINT=http://collector:4317 docker compose ... --profile observability up -d --no-build` and collector logs | Verified route-template spans and redirect, cache, and database metrics from the local API. The demo-only browser test passed with an interceptor that rejects and records API, external, credential-bearing, and mutation requests. |
| `npm install -D @playwright/test` and `npm ci --no-audit` | Installed Playwright and reproduced the lockfile installation. |
| `npm run lint` and `npm run typecheck` | Passed. |
| `NEXT_PUBLIC_API_URL= NEXT_TELEMETRY_DISABLED=1 npm run build` | Passed. Next.js prerendered the demo route. The build printed an existing Browserslist data-age reminder. |
| `URLY_TEST_BROWSER_CHANNEL=chrome URLY_TEST_API_ORIGIN=http://localhost:5187 URLY_CAPTURE_SCREENSHOTS=1 npm test -- --workers=1` | Four tests passed on Node 20 and local Chrome. Coverage includes coherent chart totals, search and empty state, duplicate alias validation, QR download, copy, create, deactivate, reset, direct detail links, mobile layout, theme persistence, and real API smoke. |
| `curl -IsS https://www.url-y.net` and homepage inspection | Live homepage returned HTTP 200 with the shortener. The branch's analytics demo remains local. |
| README link check and Mermaid render | Repository-relative links resolve. Mermaid 11 rendered the architecture flowchart in Chrome. |
| PNG dimensions and visual review | Seven screenshots captured from the app with disposable records and synthetic analytics. |
| `git diff --check` and source review | Passed whitespace check. Demo code has no production credentials, API client calls, or storage access. The smoke test uses the documented Compose-only development key. |

The first Chrome pass exposed an ambiguous alert selector and a navigation timing issue in the tests. Both were corrected and the reruns passed. Node 18 cannot run the current Playwright release. The local run used Node 20 and CI is configured for Node 22. No production load test, hosted preview, deployment, or live analytics read was performed. GitHub Actions configuration was added and the associated commands ran locally.

## Dependency security review

The initial npm audit flagged Next.js 14.2.5 and vulnerable transitive dependencies. The updated lockfile resolves Next.js 16.5.0 and React 19.3.1, with compatible transitive patches. The ESLint CLI and flat configuration replace the removed `next lint` command. ESLint 9 matches the peer requirements of the Next.js lint plugins. The final `npm audit --json` reported zero known vulnerabilities, including development dependencies. [Next.js support policy](https://nextjs.org/support-policy) · [Next.js advisory](https://github.com/advisories/GHSA-2464-fhr4-w9xw)

The API now resolves `Microsoft.Extensions.Caching.Memory` 8.0.1 and `System.Text.Json` 8.0.6. The Testcontainers project resolves `SSH.NET` 2026.0.1. After restore, `dotnet list urlshortener.sln package --vulnerable --include-transitive` found no known vulnerabilities in either project, and all 77 backend tests passed. [Caching advisory](https://github.com/advisories/GHSA-qj66-m88j-hmgj) · [JSON advisory](https://github.com/advisories/GHSA-8g4q-xg66-9fp4) · [SSH.NET advisory 1](https://github.com/advisories/GHSA-q939-rpr3-3284) · [SSH.NET advisory 2](https://github.com/advisories/GHSA-mggc-4xg6-vcxf)

## Production checklist

1. Confirm the frontend, backend, and dependency checks pass against the proposed deploy revision.
2. Confirm Vercel preview routes `/dashboard/demo` and its detail URLs to Next.js. Use preview or disposable data for shortener, redirect, and admin smoke tests.
3. Verify anonymous admin requests still return 401 and demo actions issue no API requests. Check desktop, mobile, theme switching and QR downloads.
4. Keep API credentials scoped to the API service and retain the current Redis policy. The demo requires no secrets, migrations, cache configuration, or new infrastructure.
5. After approval, deploy and verify the live homepage and demo. Existing click ingestion is best effort and creation limits apply per instance.

## Suggested PR

**Title** — Add an isolated interactive analytics demo to URLy

**Description** — Add Explore Demo to the Focus navigation and let visitors inspect synthetic link analytics and try search, link creation, deactivation, and QR downloads. Reuse the existing dashboard UI while keeping the entire demo workspace in browser memory. Add browser and isolation coverage, refresh the README with verified benchmark results and screenshots, and document dependency findings and preview checks.
