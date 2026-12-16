// T3-1: the vendor portal at its own address, in a real browser against the production build, the portal's API
// mocked here (Microsoft's sign-in stands in as a redirect back to /, as the backend sends a signed-in operator).
// The portal's address is admin.pos.localhost:3200, mapped to this machine; the customers' address is 127.0.0.1:3200.
// Checks: sign-in, the operator's name, sign-out by form POST with _csrf, the not-authorised page, nothing of a
// customer at the portal (no branding, no customer calls, no service worker), and each address's pages a 404 at the other.
import { expect, test, type BrowserContext, type Request } from "@playwright/test"
import { E2E_APP_URL } from "./urls"

const PORTAL = "http://admin.pos.localhost:3200"
const OPERATOR = { name: "Pat Operator", email: "pat@example.com" }
const TOKEN = "e2e-csrf-token"

test.use({ launchOptions: { args: ["--host-resolver-rules=MAP admin.pos.localhost 127.0.0.1"] } })

interface PortalBackend {
  signedIn: boolean
  apiCalls: string[]
  signOuts: string[] // the sign-out forms' bodies
  freshSignIns: number
}

// The backend at the portal's address: /portal/me (and the XSRF-TOKEN cookie), the sign-in, the sign-out.
async function portalContext(browser: import("@playwright/test").Browser) {
  const context = await browser.newContext({ baseURL: PORTAL, serviceWorkers: "allow" })
  const backend: PortalBackend = { signedIn: false, apiCalls: [], signOuts: [], freshSignIns: 0 }
  await context.route(`${PORTAL}/api/**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    backend.apiCalls.push(`${request.method()} ${url.pathname}`)
    if (url.pathname === "/api/portal/me") {
      if (!backend.signedIn) return route.fulfill({ status: 401, body: "" })
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Set-Cookie": `XSRF-TOKEN=${TOKEN}; Path=/` },
        body: JSON.stringify(OPERATOR),
      })
    }
    // T3-3: the home is the customer list (the screens themselves: e2e/portal-customers.spec.ts).
    if (url.pathname === "/api/portal/customers" && request.method() === "GET") {
      return backend.signedIn ? route.fulfill({ status: 200, contentType: "application/json", body: "[]" }) : route.fulfill({ status: 401, body: "" })
    }
    if (url.pathname === "/api/portal/oauth2/authorization/entra") {
      if (url.searchParams.get("fresh") === "true") backend.freshSignIns += 1
      backend.signedIn = true
      return route.fulfill({ status: 302, headers: { Location: "/" }, body: "" })
    }
    if (url.pathname === "/api/portal/logout" && request.method() === "POST") {
      backend.signOuts.push(request.postData() ?? "")
      backend.signedIn = false
      return route.fulfill({ status: 302, headers: { Location: "/portal/sign-in" }, body: "" })
    }
    return route.fulfill({ status: 404, body: "" })
  })
  return { context, backend, page: await context.newPage() }
}

const serviceWorkers = (context: BrowserContext) =>
  context.pages()[0].evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)

test("an operator signs in with Microsoft, sees their name, and signs out", async ({ browser }) => {
  const { context, backend, page } = await portalContext(browser)
  const otherRequests: string[] = []
  page.on("request", (request: Request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith("/api/") && !url.pathname.startsWith("/api/portal/")) otherRequests.push(url.pathname)
  })

  await page.goto("/")
  await page.waitForURL(`${PORTAL}/portal/sign-in`)
  await expect(page).toHaveTitle("OptimumSCS portal")

  await page.getByRole("link", { name: "Sign in with Microsoft" }).click()
  await page.waitForURL(`${PORTAL}/portal`)
  await expect(page.getByText(OPERATOR.name)).toBeVisible()
  await expect(page.getByText(OPERATOR.email)).toBeVisible()
  await expect(page.getByText("No customers yet.")).toBeVisible()
  await expect(page).toHaveTitle("OptimumSCS portal")

  await page.getByRole("button", { name: "Sign out" }).click()
  await page.waitForURL(`${PORTAL}/portal/sign-in`)
  await expect(page.getByRole("link", { name: "Sign in with Microsoft" })).toBeVisible()
  expect(backend.signOuts).toEqual([`_csrf=${TOKEN}`])

  // Nothing of a customer: only the portal's API, no branding, no service worker.
  expect(otherRequests).toEqual([])
  expect(backend.apiCalls.every((call) => call.includes(" /api/portal/"))).toBe(true)
  expect(await serviceWorkers(context)).toBe(0)
  await context.close()
})

test("not authorised: a sign-in with another account", async ({ browser }) => {
  const { context, backend, page } = await portalContext(browser)
  await page.goto("/portal/not-authorised")
  await expect(page.getByRole("heading", { name: "Not authorised" })).toBeVisible()
  await page.getByRole("link", { name: "Sign in with another account" }).click()
  await page.waitForURL(`${PORTAL}/portal`)
  await expect(page.getByText(OPERATOR.name)).toBeVisible()
  expect(backend.freshSignIns).toBe(1)
  await context.close()
})

test("the portal's address serves no customer screen, and a customer's address no portal page", async ({ browser }) => {
  const { context, page } = await portalContext(browser)
  for (const path of ["/pos/login", "/login", "/board", "/invite", "/dashboard", "/import", "/sw.js"]) {
    expect((await page.goto(path))?.status(), `${path} at the portal's address`).toBe(404)
  }
  await context.close()

  const customer = await browser.newContext({ baseURL: E2E_APP_URL })
  const customerPage = await customer.newPage()
  for (const path of ["/portal", "/portal/sign-in", "/portal/not-authorised", "/portal/customers/new", "/portal/customers/demo", "/portal/audit"]) {
    expect((await customerPage.goto(path))?.status(), `${path} at a customer's address`).toBe(404)
  }
  await customer.close()
})
