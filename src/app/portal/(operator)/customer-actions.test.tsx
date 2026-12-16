// @vitest-environment-options {"url": "https://admin.pos.localhost/portal/customers/acme"}
// T3-3: the actions on a customer's page, each confirmed, each with success and the backend's refusal in words:
// retry, suspend (a reason), reactivate, run database update, archive (a reason and the slug typed); the recent
// sign-in (RECENT_SIGN_IN_REQUIRED: to details.signInUrl, the action not repeated); the first admin's link (shown once,
// copyable, never stored).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import CustomerPage from "@/app/portal/(operator)/customers/[slug]/page"
import type { CustomerDetail, CustomerSummary, RequestRow } from "@/lib/portal-customers"

const replace = vi.fn()
const router = { push: vi.fn(), replace, prefetch: vi.fn() }
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/portal/customers/acme",
  useParams: () => ({ slug: "acme" }),
}))

const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
const refusal = (status: number, code: string, details?: Record<string, unknown>) =>
  json(status, { error: "The backend's own words.", code, ...(details ? { details } : {}) })

const LINK = "https://acme.pos.localhost/invite#token=first-admin-secret-token-value"
const TOKEN = "first-admin-secret-token-value"

function summary(over: Partial<CustomerSummary> = {}): CustomerSummary {
  return {
    slug: "acme",
    name: "Acme Foods",
    status: "ACTIVE",
    address: "acme.pos.localhost",
    schemaVersion: "1.0.130",
    appSchemaVersion: "1.0.130",
    lastRun: null,
    openRequest: null,
    checklist: { done: 2, total: 7 },
    ...over,
  }
}
const failedRequest: RequestRow = {
  id: 2,
  kind: "PROVISION",
  state: "FAILED",
  stage: "LOGINS",
  requestedBy: "Pat Operator",
  requestedAt: "2026-12-01T09:00:00Z",
  finishedAt: "2026-12-01T09:00:05Z",
  attempts: 1,
  message: "LOGINS: failed",
}
const detail = (customer: CustomerSummary, requests: RequestRow[] = []): CustomerDetail => ({
  customer,
  checklist: { items: [], done: 2, total: 7, countsRead: true },
  requests,
  runs: [],
})

// The page's answers: GET the customer as it is now; each POST recorded, answered by `answer`.
let current: CustomerDetail
let answer: () => Response | Promise<Response>
let posts: { url: string; body: unknown; xsrf: string | null }[]

beforeEach(() => {
  replace.mockReset()
  fetchMock.mockReset()
  posts = []
  current = detail(summary())
  answer = () => json(200, current.customer)
  fetchMock.mockImplementation(async (input, init) => {
    if (init?.method === "POST") {
      posts.push({ url: String(input), body: init.body ? JSON.parse(String(init.body)) : undefined, xsrf: new Headers(init.headers).get("X-XSRF-TOKEN") })
      return answer()
    }
    return json(200, current)
  })
  vi.stubGlobal("fetch", fetchMock)
  document.cookie = "XSRF-TOKEN=csrf-value; path=/"
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.cookie = "XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"
})

const open = async () => {
  render(<CustomerPage />)
  await screen.findByRole("heading", { name: "Acme Foods" })
}
const actions = () => within(screen.getByRole("group", { name: "Actions" }))
const press = (name: string) => fireEvent.click(actions().getByRole("button", { name }))
const dialog = () => screen.getByRole("dialog")
const confirm = (name: string) => fireEvent.click(within(dialog()).getByRole("button", { name }))
const type = (label: RegExp | string, value: string) => fireEvent.change(within(dialog()).getByLabelText(label), { target: { value } })
const gets = () => fetchMock.mock.calls.filter(([, init]) => init?.method !== "POST").length

describe("which actions show", () => {
  it.each([
    ["ACTIVE", [], ["Suspend", "Run database update", "First admin's link", "Archive"]],
    ["SUSPENDED", [], ["Reactivate", "Run database update", "First admin's link", "Archive"]],
    ["MIGRATION_FAILED", [], ["Suspend", "Run database update", "First admin's link", "Archive"]],
    ["PROVISIONING", [failedRequest], ["Retry", "Suspend", "Run database update", "First admin's link", "Archive"]],
  ] as const)("%s: %j", async (status, requests, buttons) => {
    current = detail(summary({ status }), [...requests])
    await open()
    expect(actions().getAllByRole("button").map((b) => b.textContent)).toEqual(buttons)
  })

  it("ARCHIVED: none", async () => {
    current = detail(summary({ status: "ARCHIVED" }))
    await open()
    expect(screen.queryByRole("group", { name: "Actions" })).not.toBeInTheDocument()
  })
})

describe("each action", () => {
  it("Cancel sends nothing", async () => {
    await open()
    press("Suspend")
    confirm("Cancel")
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(posts).toEqual([])
  })

  it("retry: confirmed, POST …/retry (CSRF), the page read again and followed while provisioning", async () => {
    current = detail(summary({ status: "PROVISIONING", schemaVersion: null }), [failedRequest])
    answer = () => {
      current = detail(summary({ status: "PROVISIONING", schemaVersion: null, openRequest: { id: 3, kind: "PROVISION", state: "QUEUED", stage: null } }))
      return json(202, { slug: "acme", status: "PROVISIONING", requestId: 3 })
    }
    await open()
    press("Retry")
    expect(dialog()).toHaveTextContent("Every stage runs again")
    confirm("Retry")
    expect(await screen.findByText(/Provisioning queued again\. It is in the audit log\./)).toBeInTheDocument()
    expect(posts).toEqual([{ url: "/api/portal/customers/acme/retry", body: undefined, xsrf: "csrf-value" }])
    expect(await screen.findByRole("status")).toHaveTextContent("Being set up: PROVISION QUEUED")
    expect(gets()).toBe(2)
  })

  it("retry refused (NOTHING_TO_RETRY): in words in the dialog", async () => {
    current = detail(summary({ status: "PROVISIONING", schemaVersion: null }), [failedRequest])
    answer = () => refusal(409, "NOTHING_TO_RETRY")
    await open()
    press("Retry")
    confirm("Retry")
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("Provisioning hasn't failed, so there is nothing to retry.(NOTHING_TO_RETRY)")
  })

  it("suspend: a reason is required, then POST {reason}", async () => {
    answer = () => {
      current = detail(summary({ status: "SUSPENDED" }))
      return json(200, current.customer)
    }
    await open()
    press("Suspend")
    const button = within(dialog()).getByRole("button", { name: "Suspend" })
    expect(button).toBeDisabled()
    type("Reason", "   ")
    expect(button).toBeDisabled()
    type("Reason", "  Unpaid invoice 2026-11  ")
    expect(button).toBeEnabled()
    confirm("Suspend")
    expect(await screen.findByText(/Suspended\. It is in the audit log\./)).toBeInTheDocument()
    expect(posts).toEqual([{ url: "/api/portal/customers/acme/suspend", body: { reason: "Unpaid invoice 2026-11" }, xsrf: "csrf-value" }])
    expect(screen.getByTestId("customer-status")).toHaveTextContent("Suspended")
    expect(actions().getByRole("button", { name: "Reactivate" })).toBeInTheDocument()
  })

  it.each([
    [400, "INVALID_REASON", "A reason is required (at most 500 characters)."],
    [409, "WRONG_STATUS", "This can't be done while the customer has its current status."],
    [409, "REQUEST_OPEN", "The provisioning worker is still busy"],
  ])("suspend refused %i %s: in words, nothing changed", async (status, code, words) => {
    answer = () => refusal(status, code)
    await open()
    press("Suspend")
    type("Reason", "x".repeat(20))
    confirm("Suspend")
    const alert = await within(dialog()).findByRole("alert")
    expect(alert).toHaveTextContent(words)
    expect(alert).toHaveTextContent(`(${code})`)
    expect(screen.getByTestId("customer-status")).toHaveTextContent("Active")
  })

  it("reactivate: POST without a body", async () => {
    current = detail(summary({ status: "SUSPENDED" }))
    answer = () => {
      current = detail(summary())
      return json(200, current.customer)
    }
    await open()
    press("Reactivate")
    confirm("Reactivate")
    expect(await screen.findByText(/Reactivated\./)).toBeInTheDocument()
    expect(posts).toEqual([{ url: "/api/portal/customers/acme/reactivate", body: undefined, xsrf: "csrf-value" }])
    expect(screen.getByTestId("customer-status")).toHaveTextContent("Active")
  })

  it("reactivate refused (WRONG_STATUS)", async () => {
    current = detail(summary({ status: "SUSPENDED" }))
    answer = () => refusal(409, "WRONG_STATUS")
    await open()
    press("Reactivate")
    confirm("Reactivate")
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("(WRONG_STATUS)")
  })

  it("run database update: 202, queued", async () => {
    answer = () => json(202, { slug: "acme", status: "ACTIVE", requestId: 9 })
    await open()
    press("Run database update")
    confirm("Run update")
    expect(await screen.findByText(/Database update queued for the provisioning worker\./)).toBeInTheDocument()
    expect(posts.map((p) => p.url)).toEqual(["/api/portal/customers/acme/update-database"])
  })

  it.each(["NO_DATABASE", "REQUEST_OPEN", "WRONG_STATUS"])("run database update refused (%s)", async (code) => {
    answer = () => refusal(409, code)
    await open()
    press("Run database update")
    confirm("Run update")
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent(`(${code})`)
  })

  it("archive: a reason and the slug typed exactly, then POST {reason}", async () => {
    answer = () => {
      current = detail(summary({ status: "ARCHIVED" }))
      return json(200, current.customer)
    }
    await open()
    press("Archive")
    const button = within(dialog()).getByRole("button", { name: "Archive" })
    type("Reason", "Contract ended")
    expect(button).toBeDisabled()
    type(/to confirm/, "Acme")
    expect(button).toBeDisabled()
    type(/to confirm/, "acme ")
    expect(button).toBeDisabled()
    type(/to confirm/, "acme")
    expect(button).toBeEnabled()
    type("Reason", "")
    expect(button).toBeDisabled()
    type("Reason", "Contract ended")
    confirm("Archive")
    expect(await screen.findByText(/Archived\./)).toBeInTheDocument()
    expect(posts).toEqual([{ url: "/api/portal/customers/acme/archive", body: { reason: "Contract ended" }, xsrf: "csrf-value" }])
    expect(screen.queryByRole("group", { name: "Actions" })).not.toBeInTheDocument()
  })

  it("archive refused (WRONG_STATUS)", async () => {
    answer = () => refusal(409, "WRONG_STATUS")
    await open()
    press("Archive")
    type("Reason", "Contract ended")
    type(/to confirm/, "acme")
    confirm("Archive")
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("(WRONG_STATUS)")
  })

  it("the network fails: says nothing was changed", async () => {
    answer = () => Promise.reject(new TypeError("Failed to fetch"))
    await open()
    press("Run database update")
    confirm("Run update")
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("Can't reach the portal right now. Nothing was changed")
  })

  it("the session ended (an empty 401): the sign-in page", async () => {
    answer = () => new Response(null, { status: 401 })
    await open()
    press("Run database update")
    confirm("Run update")
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/portal/sign-in"))
  })
})

describe("a recent sign-in (RECENT_SIGN_IN_REQUIRED)", () => {
  const SIGN_IN = "/api/portal/oauth2/authorization/entra?fresh=true"

  it("explains, links to details.signInUrl, and doesn't repeat the action", async () => {
    answer = () => refusal(401, "RECENT_SIGN_IN_REQUIRED", { signInUrl: SIGN_IN })
    await open()
    press("Archive")
    type("Reason", "Contract ended")
    type(/to confirm/, "acme")
    confirm("Archive")
    const link = await within(dialog()).findByRole("link", { name: "Sign in again" })
    expect(link).toHaveAttribute("href", SIGN_IN)
    expect(dialog()).toHaveTextContent("this needs a sign-in within the last 10 minutes")
    expect(dialog()).toHaveTextContent("this action won't be repeated by itself")
    expect(within(dialog()).queryByRole("button", { name: "Archive" })).not.toBeInTheDocument()
    expect(replace).not.toHaveBeenCalled()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(posts).toHaveLength(1)
    confirm("Cancel")
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(posts).toHaveLength(1)
  })

  // The backend's signInUrl carries the page the refusal came from (returnTo), so the sign-in comes back here.
  it("links to signInUrl as given, returnTo included; back on the page, nothing is sent again", async () => {
    const back = `${SIGN_IN}&returnTo=%2Fportal%2Fcustomers%2Facme`
    answer = () => refusal(401, "RECENT_SIGN_IN_REQUIRED", { signInUrl: back })
    const page = render(<CustomerPage />)
    await screen.findByRole("heading", { name: "Acme Foods" })
    press("Archive")
    type("Reason", "Contract ended")
    type(/to confirm/, "acme")
    confirm("Archive")
    expect(await within(dialog()).findByRole("link", { name: "Sign in again" })).toHaveAttribute("href", back)
    expect(dialog()).toHaveTextContent("Sign in again: you'll come back to this page. Then do it again.")
    expect(posts).toHaveLength(1)

    // The sign-in leaves the page and the backend brings the operator back to it: a fresh page, which only reads.
    page.unmount()
    render(<CustomerPage />)
    await screen.findByRole("heading", { name: "Acme Foods" })
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(posts, "the archive not repeated on coming back").toHaveLength(1)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("a sign-in address not on this site: the portal's own fresh sign-in instead", async () => {
    answer = () => refusal(401, "RECENT_SIGN_IN_REQUIRED", { signInUrl: "https://elsewhere.example/steal" })
    await open()
    press("Suspend")
    type("Reason", "x")
    confirm("Suspend")
    expect(await within(dialog()).findByRole("link", { name: "Sign in again" })).toHaveAttribute("href", SIGN_IN)
  })
})

describe("the first admin's link", () => {
  it("shown once with Copy and the warning; never stored, in the address or a log; gone once closed", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    const setItem = vi.spyOn(Storage.prototype, "setItem")
    const pushState = vi.spyOn(window.history, "pushState")
    const replaceState = vi.spyOn(window.history, "replaceState")
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level))
    answer = () => json(200, { link: LINK, expiresAt: "2026-12-04T09:00:00Z" })

    await open()
    press("First admin's link")
    confirm("Get the link")
    const field = await screen.findByLabelText("First admin's link")
    expect(field).toHaveValue(LINK)
    expect(posts.map((p) => p.url)).toEqual(["/api/portal/customers/acme/first-admin-invite"])
    expect(screen.getByRole("note")).toHaveTextContent("This link won't be shown again.")
    expect(screen.getByRole("dialog")).toHaveTextContent(/expires at 4 Dec 2026/)

    fireEvent.click(screen.getByRole("button", { name: "Copy" }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(LINK))
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument()

    const stored = [...setItem.mock.calls, ...pushState.mock.calls, ...replaceState.mock.calls, ...logs.flatMap((spy) => spy.mock.calls)]
    expect(JSON.stringify(stored)).not.toContain(TOKEN)
    expect(window.location.href).not.toContain(TOKEN)
    expect(JSON.stringify({ ...localStorage })).not.toContain(TOKEN)
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(TOKEN)
    expect(document.cookie).not.toContain(TOKEN)

    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(document.body.innerHTML).not.toContain(TOKEN)
    expect(gets()).toBe(2)
  })

  it("Copy not possible: selects the link and says so", async () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true })
    answer = () => json(200, { link: LINK, expiresAt: "2026-12-04T09:00:00Z" })
    await open()
    press("First admin's link")
    confirm("Get the link")
    await screen.findByLabelText("First admin's link")
    fireEvent.click(screen.getByRole("button", { name: "Copy" }))
    expect(await screen.findByText("Couldn't copy. Select the link and copy it.")).toBeInTheDocument()
  })

  it.each(["FIRST_ADMIN_SET_UP", "NO_FIRST_ADMIN", "WRONG_STATUS"])("refused (%s): in words, no link", async (code) => {
    answer = () => refusal(409, code)
    await open()
    press("First admin's link")
    confirm("Get the link")
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent(`(${code})`)
    expect(screen.queryByLabelText("First admin's link")).not.toBeInTheDocument()
  })
})
