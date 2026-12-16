// T3-3: the vendor portal's screens in a real browser against the production build, the portal's API mocked here as
// the backend's T3-2 answers it (docs/2026-12-01-customer-management.md), with state: a created customer is
// PROVISIONING until the page has asked twice, then ACTIVE (or its request FAILED, for a slug with "fails"). The
// operator is signed in; an archive asks for a recent sign-in once (RECENT_SIGN_IN_REQUIRED), as the backend does
// when the sign-in is older than 10 minutes, and, as the backend does since the T3 follow-up, its signInUrl carries
// the page the request came from (its Referer) as returnTo, where the sign-in lands. /portal/me gives the base domain.
// The portal's address is admin.pos.localhost:3200, mapped to this machine.
import { expect, test, type BrowserContext, type Page, type Route } from "@playwright/test"

const PORTAL = "http://admin.pos.localhost:3200"
const OPERATOR = { name: "Pat Operator", email: "pat@example.com", baseDomain: "pos.localhost" }
// The backend's PortalReturnPath: a portal page's path, nothing else.
const RETURN_PATH = /^\/portal(?:\/[A-Za-z0-9_-]+)+$/
const XSRF = "e2e-csrf-token"
const FRESH_SIGN_IN = "/api/portal/oauth2/authorization/entra?fresh=true"
const LINK_TOKEN = "e2e-first-admin-token-0123456789"
const APP_SCHEMA = "1.0.130"
const KEYS = ["DATABASE_READY", "SCHEMA_CURRENT", "FIRST_ADMIN_INVITED", "INVITE_ACCEPTED", "MENU_ITEMS", "TILL_REGISTERED", "FIRST_SALE"]

test.use({ launchOptions: { args: ["--host-resolver-rules=MAP admin.pos.localhost 127.0.0.1"] } })

interface Request {
  id: number
  kind: string
  state: string
  stage: string | null
  requestedBy: string
  requestedAt: string
  finishedAt: string | null
  attempts: number
  message: string | null
}

interface Customer {
  slug: string
  name: string
  status: string
  schemaVersion: string | null
  invited: boolean
  polls: number
  requests: Request[]
  runs: { id: number; action: string; outcome: string; operator: string | null; startedAt: string; finishedAt: string; message: string | null; requestId: number | null }[]
}

interface Backend {
  customers: Map<string, Customer>
  audit: Record<string, unknown>[]
  posts: { path: string; xsrf: string | null; body: unknown }[]
  detailGets: number
  recentSignIn: boolean
  freshSignIns: number
  referers: string[]
}

let ids = 100
const now = () => new Date().toISOString()

function openRequest(customer: Customer) {
  const request = customer.requests.find((r) => r.state === "QUEUED" || r.state === "RUNNING")
  return request ? { id: request.id, kind: request.kind, state: request.state, stage: request.stage } : null
}

function summary(customer: Customer) {
  const active = customer.status !== "PROVISIONING"
  const run = customer.runs[0]
  return {
    slug: customer.slug,
    name: customer.name,
    status: customer.status,
    address: `${customer.slug}.pos.localhost`,
    schemaVersion: customer.schemaVersion,
    appSchemaVersion: APP_SCHEMA,
    lastRun: run ? { action: run.action, outcome: run.outcome, at: run.finishedAt, message: run.message } : null,
    openRequest: openRequest(customer),
    checklist: { done: (active ? 2 : 0) + (customer.invited ? 1 : 0), total: 7 },
  }
}

function detail(customer: Customer) {
  const active = customer.status !== "PROVISIONING"
  const done: Record<string, boolean> = { DATABASE_READY: active, SCHEMA_CURRENT: active, FIRST_ADMIN_INVITED: customer.invited }
  const items = KEYS.map((key) => ({ key, done: done[key] ?? false, count: key === "DATABASE_READY" || key === "SCHEMA_CURRENT" || key === "FIRST_SALE" ? null : 0 }))
  return { customer: summary(customer), checklist: { items, done: items.filter((i) => i.done).length, total: 7, countsRead: active }, requests: customer.requests, runs: customer.runs }
}

/** The worker's progress, seen by the customer's page: two checks, then ACTIVE (or FAILED once, for "fails"). */
function advance(customer: Customer) {
  const request = customer.requests[0]
  if (!request || (request.state !== "QUEUED" && request.state !== "RUNNING")) return
  customer.polls += 1
  if (customer.polls === 1) Object.assign(request, { state: "RUNNING", stage: "SCHEMA" })
  if (customer.polls < 2) return
  if (customer.slug.includes("fails") && request.attempts === 1) {
    Object.assign(request, { state: "FAILED", stage: "LOGINS", finishedAt: now(), message: "LOGINS: the login exists without a stored password" })
    customer.runs.unshift({ id: ids++, action: "PROVISION_LOGINS", outcome: "FAILED", operator: null, startedAt: now(), finishedAt: now(), message: request.message, requestId: request.id })
    return
  }
  Object.assign(request, { state: "DONE", stage: "ACTIVATE", finishedAt: now() })
  customer.status = "ACTIVE"
  customer.schemaVersion = APP_SCHEMA
  customer.runs.unshift({ id: ids++, action: "PROVISION_ACTIVATE", outcome: "SUCCEEDED", operator: null, startedAt: now(), finishedAt: now(), message: null, requestId: request.id })
}

function queue(customer: Customer, attempts: number) {
  customer.polls = 0
  customer.requests.unshift({ id: ids++, kind: "PROVISION", state: "QUEUED", stage: null, requestedBy: OPERATOR.name, requestedAt: now(), finishedAt: null, attempts, message: null })
}

async function portalContext(browser: import("@playwright/test").Browser) {
  const context = await browser.newContext({ baseURL: PORTAL, serviceWorkers: "allow" })
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: PORTAL })
  const backend: Backend = { customers: new Map(), audit: [], posts: [], detailGets: 0, recentSignIn: false, freshSignIns: 0, referers: [] }
  const reply = (route: Route, status: number, body?: unknown, headers: Record<string, string> = {}) =>
    route.fulfill({ status, contentType: "application/json", headers, body: body === undefined ? "" : JSON.stringify(body) })
  const refuse = (route: Route, status: number, code: string, details?: Record<string, unknown>) =>
    reply(route, status, { error: "The backend's own words.", code, ...(details ? { details } : {}) })
  const audit = (action: string, target: string, result: string, reason: string | null = null, detail: string | null = null) =>
    backend.audit.push({ id: ids++, occurredAt: now(), operatorObjectId: "e2e", operatorName: OPERATOR.name, operatorEmail: OPERATOR.email, action, target, result, reason, requestId: `r${ids}`, detail })

  await context.route(`${PORTAL}/api/**`, async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace(/^\/api/, "")
    const method = request.method()
    if (path === "/portal/me") return reply(route, 200, OPERATOR, { "Set-Cookie": `XSRF-TOKEN=${XSRF}; Path=/` })
    if (path === "/portal/oauth2/authorization/entra") {
      backend.freshSignIns += 1
      backend.recentSignIn = true
      const returnTo = new URL(request.url()).searchParams.get("returnTo") ?? ""
      return route.fulfill({ status: 302, headers: { Location: RETURN_PATH.test(returnTo) ? returnTo : "/" }, body: "" })
    }
    if (path === "/portal/audit") return reply(route, 200, { items: [...backend.audit].reverse(), page: 0, size: 50, hasMore: false })
    if (method === "POST") {
      const body = request.postData() ? JSON.parse(request.postData()!) : undefined
      backend.posts.push({ path, xsrf: request.headers()["x-xsrf-token"] ?? null, body })
      if (request.headers()["x-xsrf-token"] !== XSRF) return route.fulfill({ status: 403, body: "" })
    }
    if (path === "/portal/customers" && method === "GET") return reply(route, 200, Array.from(backend.customers.values(), summary))
    if (path === "/portal/customers" && method === "POST") {
      const { slug, name } = JSON.parse(request.postData() ?? "{}") as { slug: string; name: string }
      if (slug === "www") {
        audit("CUSTOMER_CREATE", slug, "REFUSED", "RESERVED_SLUG")
        return refuse(route, 400, "RESERVED_SLUG")
      }
      if (backend.customers.has(slug)) return refuse(route, 409, "SLUG_TAKEN")
      const customer: Customer = { slug, name, status: "PROVISIONING", schemaVersion: null, invited: false, polls: 0, requests: [], runs: [] }
      customer.runs.push({ id: ids++, action: "CREATE", outcome: "SUCCEEDED", operator: OPERATOR.name, startedAt: now(), finishedAt: now(), message: null, requestId: null })
      queue(customer, 1)
      backend.customers.set(slug, customer)
      audit("CUSTOMER_CREATE", slug, "SUCCEEDED")
      return reply(route, 202, { slug, status: "PROVISIONING", requestId: customer.requests[0].id })
    }
    const match = path.match(/^\/portal\/customers\/([^/]+)(?:\/(.+))?$/)
    const customer = match ? backend.customers.get(match[1]) : undefined
    if (!match || !customer) return refuse(route, 404, "CUSTOMER_NOT_FOUND")
    const action = match[2]
    if (!action && method === "GET") {
      backend.detailGets += 1
      advance(customer)
      return reply(route, 200, detail(customer))
    }
    const reason = (JSON.parse(request.postData() ?? "{}") as { reason?: string }).reason ?? null
    switch (action) {
      case "retry":
        queue(customer, customer.requests[0].attempts + 1)
        audit("CUSTOMER_RETRY", customer.slug, "SUCCEEDED")
        return reply(route, 202, { slug: customer.slug, status: customer.status, requestId: customer.requests[0].id })
      case "first-admin-invite":
        customer.invited = true
        audit("FIRST_ADMIN_INVITE", customer.slug, "SUCCEEDED")
        return reply(
          route,
          200,
          { link: `http://${customer.slug}.pos.localhost:3200/invite#token=${LINK_TOKEN}`, expiresAt: new Date(Date.now() + 72 * 3600_000).toISOString() },
          { "Cache-Control": "no-store" },
        )
      case "suspend":
      case "reactivate":
        customer.status = action === "suspend" ? "SUSPENDED" : "ACTIVE"
        audit(`CUSTOMER_${action.toUpperCase()}`, customer.slug, "SUCCEEDED", null, reason)
        return reply(route, 200, summary(customer))
      case "archive":
        if (!backend.recentSignIn) {
          audit("CUSTOMER_ARCHIVE", customer.slug, "REFUSED", "RECENT_SIGN_IN_REQUIRED")
          // The page the request came from, when it is one of the portal's own (the browser's Referer).
          const referer = request.headers()["referer"] ?? ""
          backend.referers.push(referer)
          const from = referer.startsWith(`${PORTAL}/`) ? new URL(referer).pathname : ""
          const signInUrl = RETURN_PATH.test(from) ? `${FRESH_SIGN_IN}&returnTo=${encodeURIComponent(from)}` : FRESH_SIGN_IN
          return refuse(route, 401, "RECENT_SIGN_IN_REQUIRED", { signInUrl })
        }
        customer.status = "ARCHIVED"
        audit("CUSTOMER_ARCHIVE", customer.slug, "SUCCEEDED", null, reason)
        return reply(route, 200, summary(customer))
    }
    return route.fulfill({ status: 404, body: "" })
  })
  const page = await context.newPage()
  const consoleLines: string[] = []
  page.on("console", (message) => consoleLines.push(message.text()))
  return { context, backend, page, consoleLines }
}

/** Everything the browser keeps for the portal's address, and where the page is. */
async function kept(page: Page, context: BrowserContext): Promise<string> {
  const inPage = await page.evaluate(async () => ({
    url: location.href,
    history: history.state,
    local: { ...localStorage },
    session: { ...sessionStorage },
    databases: (await indexedDB.databases()).map((db) => db.name),
    caches: await caches.keys(),
    serviceWorkers: (await navigator.serviceWorker.getRegistrations()).length,
  }))
  return JSON.stringify({ inPage, cookies: await context.cookies() })
}

const actions = (page: Page) => page.getByRole("group", { name: "Actions" })
const dialog = (page: Page) => page.getByRole("dialog")
const status = (page: Page) => page.getByTestId("customer-status")

test("an operator onboards a customer: create, ACTIVE, the link once, suspend, reactivate, archive, the audit log", async ({ browser }) => {
  const { context, backend, page, consoleLines } = await portalContext(browser)

  await page.goto("/")
  await page.waitForURL(`${PORTAL}/portal`)
  await expect(page.getByText("No customers yet.")).toBeVisible()

  // Create: a reserved name passes the format check and is refused by the backend, in words next to the field.
  await page.getByRole("link", { name: "New customer" }).click()
  await page.waitForURL(`${PORTAL}/portal/customers/new`)
  await page.getByLabel("Address name").fill("acme--foods")
  await expect(page.getByText(/single hyphens, starting and ending/)).toBeVisible()
  await page.getByLabel("Address name").fill("www")
  await page.getByLabel("Customer name").fill("E2E Foods")
  await page.getByLabel("First admin's name").fill("Sam Admin")
  await page.getByLabel("First admin's email").fill("sam@e2e.test")
  await page.getByRole("button", { name: "Create customer" }).click()
  await expect(page.getByText(/reserved for the platform's own addresses/)).toBeVisible()
  await expect(page.getByText("(RESERVED_SLUG)")).toBeVisible()
  await page.getByLabel("Address name").fill("e2e-foods")
  await expect(page.getByText("http://e2e-foods.pos.localhost:3200")).toBeVisible()
  await page.getByRole("button", { name: "Create customer" }).click()

  // Its page follows provisioning until ACTIVE, then stops asking.
  await page.waitForURL(`${PORTAL}/portal/customers/e2e-foods`)
  await expect(page.getByRole("status")).toContainText("Being set up")
  await expect(status(page)).toHaveText("Active", { timeout: 15_000 })
  await expect(page.getByText(/2 of 7 done/)).toBeVisible()
  const getsWhenActive = backend.detailGets
  await page.waitForTimeout(7_000)
  expect(backend.detailGets, "no checks once ACTIVE").toBe(getsWhenActive)

  // The first admin's link: once, copyable, kept nowhere.
  await actions(page).getByRole("button", { name: "First admin's link" }).click()
  await dialog(page).getByRole("button", { name: "Get the link" }).click()
  const field = page.getByLabel("First admin's link", { exact: true })
  await expect(field).toHaveValue(new RegExp(LINK_TOKEN))
  await expect(page.getByRole("note")).toContainText("This link won't be shown again.")
  await page.getByRole("button", { name: "Copy" }).click()
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(LINK_TOKEN)
  const whileShown = await kept(page, context)
  expect(whileShown, "the link in storage, cookies or the address").not.toContain(LINK_TOKEN)
  expect(JSON.parse(whileShown).inPage.databases, "IndexedDB at the portal").toEqual([])
  expect(JSON.parse(whileShown).inPage.caches, "Cache Storage at the portal").toEqual([])
  await page.getByRole("button", { name: "Done" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  expect(await page.content()).not.toContain(LINK_TOKEN)
  await page.reload()
  await expect(status(page)).toHaveText("Active")
  expect(await page.content()).not.toContain(LINK_TOKEN)
  expect(await kept(page, context)).not.toContain(LINK_TOKEN)
  expect(consoleLines.join("\n"), "the link in the console").not.toContain(LINK_TOKEN)

  // Suspend (a reason), reactivate.
  await actions(page).getByRole("button", { name: "Suspend" }).click()
  await expect(dialog(page).getByRole("button", { name: "Suspend" })).toBeDisabled()
  await dialog(page).getByLabel("Reason").fill("Unpaid invoice")
  await dialog(page).getByRole("button", { name: "Suspend" }).click()
  await expect(status(page)).toHaveText("Suspended")
  await expect(page.getByText("Suspended. It is in the audit log.")).toBeVisible()
  await actions(page).getByRole("button", { name: "Reactivate" }).click()
  await dialog(page).getByRole("button", { name: "Reactivate" }).click()
  await expect(status(page)).toHaveText("Active")

  // Archive: a reason and the slug typed; the backend wants a recent sign-in first, then brings the operator back to
  // this page. Not repeated by itself.
  const archive = async () => {
    await actions(page).getByRole("button", { name: "Archive" }).click()
    await dialog(page).getByLabel("Reason").fill("Contract ended")
    await expect(dialog(page).getByRole("button", { name: "Archive" })).toBeDisabled()
    await dialog(page).getByLabel(/to confirm/).fill("e2e-foods")
    await dialog(page).getByRole("button", { name: "Archive" }).click()
  }
  await archive()
  await expect(dialog(page)).toContainText("this needs a sign-in within the last 10 minutes")
  expect(backend.referers, "the browser names the page the archive came from").toEqual([`${PORTAL}/portal/customers/e2e-foods`])
  await expect(dialog(page).getByRole("link", { name: "Sign in again" })).toHaveAttribute("href", `${FRESH_SIGN_IN}&returnTo=%2Fportal%2Fcustomers%2Fe2e-foods`)
  await dialog(page).getByRole("link", { name: "Sign in again" }).click()
  await page.waitForURL(`${PORTAL}/portal/customers/e2e-foods`)
  expect(backend.freshSignIns).toBe(1)
  await expect(status(page)).toHaveText("Active")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.waitForTimeout(1_000)
  expect(backend.posts.filter((post) => post.path.endsWith("/archive")), "the archive not repeated by itself").toHaveLength(1)
  await archive()
  await expect(status(page)).toHaveText("Archived")
  await expect(page.getByRole("group", { name: "Actions" })).toHaveCount(0)

  // Every write carried the CSRF token; the reasons went as typed.
  expect(backend.posts.every((post) => post.xsrf === XSRF)).toBe(true)
  expect(backend.posts.map((post) => post.path)).toEqual([
    "/portal/customers",
    "/portal/customers",
    "/portal/customers/e2e-foods/first-admin-invite",
    "/portal/customers/e2e-foods/suspend",
    "/portal/customers/e2e-foods/reactivate",
    "/portal/customers/e2e-foods/archive",
    "/portal/customers/e2e-foods/archive",
  ])
  expect(backend.posts[3].body).toEqual({ reason: "Unpaid invoice" })

  // The audit log, newest first.
  await page.getByRole("link", { name: "Audit log" }).click()
  await page.waitForURL(`${PORTAL}/portal/audit`)
  const rows = page.getByRole("table", { name: "Audit log" }).getByRole("row")
  await expect(rows).toHaveCount(8)
  const actionsLogged = await rows.evaluateAll((all) => all.slice(1).map((row) => (row as HTMLTableRowElement).cells[2].textContent))
  expect(actionsLogged).toEqual([
    "CUSTOMER_ARCHIVE",
    "CUSTOMER_ARCHIVE",
    "CUSTOMER_REACTIVATE",
    "CUSTOMER_SUSPEND",
    "FIRST_ADMIN_INVITE",
    "CUSTOMER_CREATE",
    "CUSTOMER_CREATE",
  ])
  await expect(rows.nth(1)).toContainText("Contract ended")
  await expect(rows.nth(2)).toContainText("RECENT_SIGN_IN_REQUIRED")
  await expect(rows.nth(7)).toContainText("RESERVED_SLUG")
  await context.close()
})

test("a failed provisioning: shown, no more checks, Retry follows it to ACTIVE; the list is read on Refresh only", async ({ browser }) => {
  const { context, backend, page } = await portalContext(browser)
  let lists = 0
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/portal/customers" && request.method() === "GET") lists += 1
  })

  await page.goto("/portal/customers/new")
  await page.getByLabel("Address name").fill("e2e-fails")
  await page.getByLabel("Customer name").fill("E2E Fails")
  await page.getByLabel("First admin's name").fill("Sam Admin")
  await page.getByLabel("First admin's email").fill("sam@e2e.test")
  await page.getByRole("button", { name: "Create customer" }).click()
  await page.waitForURL(`${PORTAL}/portal/customers/e2e-fails`)
  await expect(page.getByText(/Provisioning failed at LOGINS/)).toBeVisible({ timeout: 15_000 })
  const getsWhenFailed = backend.detailGets
  await page.waitForTimeout(7_000)
  expect(backend.detailGets, "no checks after a FAILED request").toBe(getsWhenFailed)

  await actions(page).getByRole("button", { name: "Retry" }).click()
  await dialog(page).getByRole("button", { name: "Retry" }).click()
  await expect(status(page)).toHaveText("Active", { timeout: 15_000 })

  // The list: read on opening and on Refresh, never polled.
  await page.getByRole("link", { name: "Customers" }).first().click()
  await page.waitForURL(`${PORTAL}/portal`)
  await expect(page.getByRole("link", { name: "E2E Fails" })).toBeVisible()
  const listsOnOpening = lists
  await page.waitForTimeout(7_000)
  expect(lists, "the list not polled").toBe(listsOnOpening)
  await page.getByRole("button", { name: "Refresh" }).click()
  await expect.poll(() => lists).toBe(listsOnOpening + 1)
  await context.close()
})
