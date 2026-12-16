# Releasing the frontend to production (T1-0e)

The pipeline is `.github/workflows/release-prod.yml`. It builds one image for every environment (no address, secret
or Front Door id is built in; `npm run check:build` stops the build if one is) and puts it on `ca-pos-prod-frontend`
in `rs-pos-prod`. The infrastructure (backend repository, `docs/2026-12-09-azure-infrastructure.md`) sets the
app's settings, including `POS_FRONT_DOOR_ID`; this pipeline only changes the image.

Pull requests to `feature/infustructureUpdatesFE` and `release` run `.github/workflows/checks.yml`: lint, type-check,
unit tests, the build and check:build. No Azure, no secrets.

## Deploy

A push to `release` reads the `production` environment's variable `PROD_DEPLOY_MODE`: `build-only` or `deploy`
(missing: `build-only`). A run by hand uses its own mode input instead.

First release: leave PROD_DEPLOY_MODE as build-only; after doc step 10, set it to deploy.

1. Merge to `release` (or GitHub, Actions, release-prod, Run workflow on `release`, mode **deploy**).
2. The checks run and the image is built. The release job then waits for your approval (the `production`
   environment): approve it.
3. It pushes `optimumscspos.azurecr.io/pos-frontend:<commit>` (never `latest`; a tag already in the registry is
   never pushed again), updates the app, waits for the new revision to run, and checks that
   `$SMOKE_BASE_URL/portal/sign-in` answers 200 through Front Door (the admin address serves only the portal).
   `SMOKE_BASE_URL` is an optional variable of the `production` environment (default
   `https://admin.pos.optimumscs.co.za`).
4. The run's summary shows the image, the revision and the check's result.

Until the domain is live, run it by hand with **skip-smoke**.

## The first release

The app runs a placeholder image until the infrastructure's first run with real images (backend doc, step 10):

1. Actions, release-prod, Run workflow on `release`, mode **build-only**. Approve the release job. It pushes the
   image and stops; the summary shows its name.
   (A merge to `release` does the same while `PROD_DEPLOY_MODE` is missing or `build-only`.)
2. Give that name as `FRONTEND_IMAGE` in the backend doc's step 10. Then set `PROD_DEPLOY_MODE` to `deploy`
   (Settings, Environments, production, Environment variables): from then on, each merge to `release` deploys.

## Roll back

Either re-run the earlier commit's release-prod run (Actions, that run, Re-run all jobs: its image is already in
the registry and is used as it is), or in Cloud Shell:

```bash
az containerapp update -g rs-pos-prod -n ca-pos-prod-frontend --container-name frontend \
  --image optimumscspos.azurecr.io/pos-frontend:<earlier commit>
```

The tags in the registry: `az acr repository show-tags -n optimumscspos --repository pos-frontend --orderby time_desc -o tsv`.
