# AZ-3 Front Door only (frontend): change report

Branch `feature/az-3-front-door-only`, from `feature/infustructureUpdatesFE` at `01da04f`. Two commits, one per step;
not pushed or merged, nothing deployed. The setting and its rule are described in
`docs/2026-11-24-frontend-container.md`, section 7; this report records what changed and how it was checked.

## What it gives

In Azure production, the frontend answers only requests that come through our Azure Front Door, as the backend does
since AZ-1 (backend repository, `docs/2026-12-09-azure-readiness.md`, section 2). The apps' ingress admits only Front
Door's address ranges, but those ranges are shared by every Front Door in Azure; the `X-Azure-FDID` header carries our
profile's id and tells our Front Door apart from anyone else's.

The check is off unless the setting is present, so the local stack, `npm run dev` and the e2e tests are unchanged.

## The rule

| Situation | Answer |
|---|---|
| `POS_FRONT_DOOR_ID` empty or not set | No check: everything as before |
| Set, and `X-Azure-FDID` equals it (case ignored) | Passed on to the existing portal / customer logic |
| Set, and `X-Azure-FDID` missing, empty, different, or sent twice | **404 with an empty body**, on every path and every address (pages, `/_next/static`, `/sw.js`, the portal) |
| Set, path `/pos/login` | Always answered (the Dockerfile `HEALTHCHECK` path), whatever the header |

- **Read at run time.** The middleware reads `process.env.POS_FRONT_DOOR_ID` on each request; the value is never built
  into the image, so one image runs with and without it.
- **Header sent twice.** Two values arrive joined as `"a, b"` and never equal the id, so "exactly one" holds without
  extra code.
- **Not a secret.** The id only works together with the ingress restriction to Front Door's ranges (AZ-2).

## Commits

| Step | Commit | Files | Lines |
|---|---|---|---|
| 1 The check, its tests, check:build | `260ccae` | `src/middleware.ts` +13; `src/middleware.test.ts` +46 −1; `scripts/check-build-no-backend.mjs` +3 −1 | +62 −2 |
| 2 Docs | `be5c439` | `docs/2026-11-24-frontend-container.md` +28 (new section 7) | +28 |

Total: **+90 −2**. Code +16 −1, tests +46 −1, docs +28. No new dependency, no Dockerfile change.

## The changes, file by file

### `src/middleware.ts` (+13)

A small function, called first in `middleware()`, before the portal and customer logic:

```ts
const HEALTH_CHECK_PATH = "/pos/login"

function fromOurFrontDoor(request: NextRequest): boolean {
  const id = process.env.POS_FRONT_DOOR_ID?.trim().toLowerCase()
  if (!id || request.nextUrl.pathname === HEALTH_CHECK_PATH) return true
  return request.headers.get("x-azure-fdid")?.trim().toLowerCase() === id
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (!fromOurFrontDoor(request)) return notFound()
  // ... unchanged
}
```

`notFound()` already existed (404, empty body). The middleware has no `matcher`, so the check covers every path.

### `src/middleware.test.ts` (+46 −1)

A new block, "Front Door only (POS_FRONT_DOOR_ID)", with `vi.stubEnv` (9 tests):

| Test | Checks |
|---|---|
| Right id passes (customer address and portal address) | Passed on; also with the id in upper case, and for a static chunk |
| No id, wrong id, empty id, id twice | 404 with an empty body for `/`, `/pos`, a static chunk, `/sw.js` and `/portal`, on both addresses |
| The health-check path | `/pos/login` passed on without the id (as the Dockerfile health check calls it) and with a wrong one |
| Setting empty (`""` and spaces) | No check |

The existing tests run without the setting and still pass, so they cover the "not set" case.

### `scripts/check-build-no-backend.mjs` (+3 −1)

When `POS_FRONT_DOOR_ID` is set while `npm run check:build` runs, its value is added to the strings searched for in
the build output (as `DEV_API_PROXY_TARGET` already is). This proves the id is never built in.

### `docs/2026-11-24-frontend-container.md` (+28)

New section 7, "Front Door only (AZ-3)": the setting, the rule, the always-answered path, run-time reading, how it
was checked, and the two follow-ups for AZ-2 (below).

## How it was checked

Final commit `be5c439`, 2026-12-09, setting unset:

| Check | Result |
|---|---|
| `npm run lint` | No ESLint warnings or errors |
| `tsc --noEmit` | Clean |
| Vitest | 176 of 176 files passed (1,630 tests: 1,621 before + 9 new) |
| `npm run build` | Passed |
| `npm run check:build` | "744 files searched for 5 addresses; 0 rewrites. no backend address in the build" |
| e2e (mock) | 16 passed, 6 skipped (4.8 min) |
| Stack spec | **Not run** (see open items) |

During step 1, the first full Vitest run had one failure that the next three runs didn't repeat; it is taken to be
the known flaky offline tests (backlog), not this change.

**Run-time check (standalone server, commit `260ccae`).** Built with a placeholder id set in the environment:
`check:build` passed with the id among the searched strings, and the id was nowhere in `.next` or `public`. The same
build then ran with `node server.js` (`Host: demo.pos.localhost`):

| Request | Setting on | Setting off |
|---|---|---|
| `/pos/login`, no id | 200 | 200 |
| `/pos`, right id | 200 | 200 |
| `/pos`, no id | 404, 0 bytes | 200 |
| `/pos`, wrong id | 404, 0 bytes | 200 |
| `/`, right id | 200 | 200 |
| `/`, no id | 404, 0 bytes | 200 |
| Dockerfile health-check command | exit 0 | — |

(`/sw.js` with the setting off gave Next's own 404 page in that run only because the bare standalone folder had no
`public/` copied in; the image copies it.)

## Open items

1. **Stack spec.** Not run: the `STACK_E2E_*` settings (addresses and sign-ins) weren't available, and the stack's
   frontend container predates this branch. To run it: rebuild the stack's frontend (backend `devstack/scripts/up.ps1`;
   `FRONTEND_REPO` points at this repository), then `STACK_E2E=1` with the A/B addresses and sign-ins and
   `npm run test:e2e:stack`. The setting is empty on the stack, so no change is expected.
2. **AZ-2, backend repository (not done here):** set `POS_FRONT_DOOR_ID` on `ca-pos-prod-frontend` with the same
   `frontDoorId` value as the backend's `APP_FORWARDED_FRONTDOORID`. Until then the check is off in Azure.
3. **AZ-2, backend repository (not done here):** Front Door's frontend health probe is `HEAD /`. Front Door's probes
   don't carry the id (AZ-1's doc), so once the check is on `/` answers 404 and Front Door reports the frontend
   unhealthy (with one origin it still sends traffic). Set the frontend origin group's `probePath` to `/pos/login`.
