# The frontend container (T1-L0-FE)

The frontend as a container image, for the local stack (backend repository, `docs/2026-11-23-local-stack.md`) and
later for Azure Container Apps behind Front Door. Files: `Dockerfile`, `.dockerignore`, `.gitattributes`.

## 1. The contract

From the local stack doc, section 3, and how `devstack/compose.yaml` uses the image:

| Requirement | How the image meets it |
|---|---|
| A `Dockerfile` at the repository root | `Dockerfile`; compose builds with this repository as the context (`FRONTEND_REPO`) |
| Serves on port 3000, all interfaces | `PORT=3000`, `HOSTNAME=0.0.0.0` in the image (compose sets the same) |
| Next's `output: 'standalone'` server | `node server.js` from `.next/standalone` |

Since T1-0d the app calls `/api` on the page's own address, so one image serves every customer address.

## 2. The stages

| Stage | Does | Why |
|---|---|---|
| `deps` | `npm ci` from `package.json` and `package-lock.json` only | This layer is reused until the dependencies change |
| `build` | Copies the context, then `npm run build` (`next build` and `scripts/build-sw.mjs`, which writes `public/sw.js`), then `npm run check:build` | One build per image; the image build stops if a backend address or a rewrite is in the output |
| `runner` | Copies only `.next/standalone`, `.next/static` and `public/`, as `deploy.ps1` packages them | No sources, dev dependencies or build cache in the running image |

All three use `node:20.19.6-bookworm-slim` (Node 20, as the stack doc names; an exact tag so a rebuild gets the same
base). The runner runs as the image's `node` user, not root, with `NODE_ENV=production` and telemetry off.

**Health check.** Every 30 seconds the image fetches `http://127.0.0.1:3000/pos/login` with Node's own `fetch` (the
slim image has no curl); 3 failures mark it unhealthy. Compose and Container Apps can use it.

**Build argument.**

| Argument | Required | Effect |
|---|---|---|
| `POS_APP_BUILD_ID` | No | The build id: the heartbeat's `appVersion` and the service worker's cache version. Empty or absent: `next.config.mjs` makes one, `<version>-nogit-<time>` (`.git` isn't in the context, so there is no commit hash). Each build still gets a new id, so tills drop the old cached POS |

To put the commit in the id, pass it: `--build-arg POS_APP_BUILD_ID=0.1.0-$(git rev-parse --short HEAD)-$(Get-Date -UFormat %s)`.

## 3. What the build context leaves out (`.dockerignore`)

| Left out | Why |
|---|---|
| `.env`, `.env.*` (any folder) | Local settings and secrets never go into an image. The build needs none |
| `.git`, `.gitignore`, `.vscode`, `.idea`, `.claude` | Not part of the app |
| `node_modules`, `.next`, `out`, `public/sw.js`, `*.tsbuildinfo`, `next-env.d.ts` | The image installs and builds its own; a local build must not leak in |
| `test-results`, `playwright-report`, `coverage`, `*.zip` | Test output and deploy packages |
| `Dockerfile`, `.dockerignore`, `docs`, `README.md` | Not needed to build |

`e2e/` and `playwright.config.ts` stay in: `next build` type-checks every file `tsconfig.json` includes, and the
Playwright config imports `e2e/urls.ts`.

`public/` holds only the generated `sw.js` (git-ignored), so a fresh clone has no `public/` at all;
`scripts/build-sw.mjs` creates it, so the runner's copy of `public/` always exists.

`.gitattributes` keeps `Dockerfile` and `.dockerignore` with Unix line endings on Windows checkouts
(`core.autocrlf=true` would otherwise convert them).

## 4. How it was checked here (no Docker on this machine)

On 2026-11-23, with Node 24 (the image uses Node 20):

1. **The context.** A script copied the repository into a scratch folder with the `.dockerignore` rules applied as
   Docker applies them (patterns from the context root, `*` within one path segment, `**` across any). Result: 416
   files, 5 MB; no `.env*`, `.git`, `node_modules`, `.next`, `sw.js` or zip.
2. **The build stage.** In that copy (not a git repository, no `.env.local`): `npm ci`, then the `RUN` script with an
   empty `POS_APP_BUILD_ID`. Lint, type check and build passed; build id `0.1.0-nogit-…`; `public/sw.js` written.
3. **The build id**, run in `sh`: empty: removed (Next makes one); a given build id: used.
4. **The runner stage.** The three folders assembled as the `COPY` lines do, then `PORT=3000 HOSTNAME=0.0.0.0 node
   server.js`: `/pos/login`, `/login`, `/board`, `/sw.js` and a static chunk answered 200; the health-check command
   exited 0; no `.env` in the runner.
5. **Repository checks:** lint clean, `tsc` clean, Vitest 142 files and 1,175 tests passed.

Steps 2 to 4 were run for T1-L0-FE, before T1-0d took the API address out of the image. The build as it is now,
followed by `npm run check:build`, runs in `npm run test:e2e` and in the backend's `check-all.ps1`.

Not checked here (needs Docker): the image itself (Node 20, Debian, the `node` user's file permissions, the health
check as Docker runs it), and the image behind Caddy on the stack.

**Images: `images.unoptimized` (follow-up C2).** The standalone server's image optimiser needs `sharp`. Without it,
each `/_next/image` request logged "'sharp' is required to be installed in standalone mode" and returned the full
file anyway (measured: the 1.9 MB sign-in PNG at widths 640 and 1920). `sharp` wasn't added because `deploy.ps1`
builds on Windows for Linux App Service, so the traced `sharp` would carry Windows binaries. It would also add a
native dependency, a writable image cache and server CPU for one static picture. With `unoptimized`, `<Image>`
points straight at `/_next/static/media/...` (cached as immutable, precached by the service worker), nothing is
logged, and Azure and the image behave the same. T1's per-customer logos from the branding API also load as they
are, with no `remotePatterns` list. The sign-in picture is still 1.9 MB; re-encoding it was left out (T1's branding
replaces it). Checked: in the build and in the e2e test, the picture's `src` is `/_next/static/media/...`, it loads,
and there's no `/_next/image` request.

## 5. On the Docker machine

From the frontend repository, in PowerShell.

**1. Build and run on its own.**

```powershell
docker build -t pos-frontend:check .        # the log ends with "check:build: no backend address in the build"
docker run -d --name fe-check -p 127.0.0.1:3000:3000 pos-frontend:check
```

**2. Check it.**

```powershell
curl.exe -s -o NUL -w "%{http_code}`n" http://localhost:3000/pos/login     # 200
curl.exe -s -o NUL -w "%{http_code}`n" http://localhost:3000/sw.js         # 200
Start-Sleep 40; docker inspect --format "{{.State.Health.Status}}" fe-check  # healthy
docker exec fe-check id -u                                                  # 1000 (not 0)
docker exec fe-check sh -c "ls -a /app"                                     # no .env*, no src
docker logs fe-check                                                        # "Ready", no errors
docker rm -f fe-check
```

**3. No address in the image.** The client code calls `/api` and names no backend:

```powershell
docker run --rm pos-frontend:check sh -c "grep -rl 'localhost:8080' /app/.next /app/public | wc -l"   # 0
```

**4. On the stack.** In the backend repository (`FRONTEND_REPO` pointing at this repository, `FRONTEND_MODE`
blank or `container`):

```powershell
.\devstack\scripts\up.ps1
.\devstack\scripts\status.ps1
```

Then open `https://demo.pos.localhost/`: the sign-in page with the customer's name; sign in; the browser's network
tab shows API calls to `https://demo.pos.localhost/api/...`. `docker compose -p pos-devstack logs frontend` shows the
server ready and no errors.

## 6. T1-0d (done)

T1-0d makes every API call go to `/api` on the page's own address, so one image serves every customer
(`docs/2026-11-24-relative-api.md`). Done in the `Dockerfile`: `ARG NEXT_PUBLIC_AUTH_API_URL` and its check are gone
(`POS_APP_BUILD_ID` stays), and the build runs `npm run check:build`. The stack's compose passes only
`POS_APP_BUILD_ID` and builds one image, `pos-devstack/frontend`, for every customer.

## 7. Front Door only (AZ-3)

In Azure the frontend, like the backend (AZ-1, backend repository `docs/2026-12-09-azure-readiness.md`, section 2),
answers only requests that come through our Front Door. The check is in `src/middleware.ts`.

| Setting (container environment) | Effect |
|---|---|
| `POS_FRONT_DOOR_ID` | The Front Door profile's id (a GUID). Set: a request without exactly this id in `X-Azure-FDID` is **404 with an empty body**, on every path and every address. Empty or absent: no check (the local stack, `npm run dev`, e2e) |

- **Always answered:** `/pos/login`, the image's health-check path (section 2), so the health check works without
  the header.
- **Read at run time**, on each request, never built in: one image serves with and without it. `npm run check:build`
  also searches the build for the value when `POS_FRONT_DOOR_ID` is set during the check.
- The id is compared ignoring case; the header sent twice arrives as `"a, b"` and never matches.
- The id is not a secret: the app's ingress must still admit only Front Door's address ranges (AZ-2).

**For AZ-2 (backend repository, `infra/modules`), not done here:**

1. Set `POS_FRONT_DOOR_ID` on `ca-pos-prod-frontend`, with the same `frontDoorId` value as the backend's
   `APP_FORWARDED_FRONTDOORID`. Until then the check is off.
2. Front Door's frontend health probe is `HEAD /`. Per AZ-1's doc, Front Door's probes don't carry the id, so `/`
   would answer 404 and Front Door would mark the frontend unhealthy (with one origin it still sends traffic, but
   reports it unhealthy). Set the frontend origin group's `probePath` to `/pos/login`.

**Checked on 2026-12-09** (`npm run build` with a placeholder id set, then the standalone server): `check:build`
passed and the id was nowhere in `.next` or `public`. With the setting: no id or a wrong id 404 (0 bytes), the right
id 200, `/pos/login` without the id 200, the health-check command exit 0. Without the setting: all 200 as before.
