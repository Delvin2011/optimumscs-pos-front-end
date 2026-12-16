// @vitest-environment-options {"url": "https://admin.pos.localhost/portal/customers/acme"}
// T3-3: a customer's page (GET /portal/customers/{slug}, the backend's PortalCustomers.Detail): status, address,
// schema version, the checklist, requests and runs; and polling: only while the customer is PROVISIONING with an open
// request, every 3 s after each answer, stopping on ACTIVE, on a FAILED request, on leaving the page and after 10
// minutes.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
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

const KEYS = ["DATABASE_READY", "SCHEMA_CURRENT", "FIRST_ADMIN_INVITED", "INVITE_ACCEPTED", "MENU_ITEMS", "TILL_REGISTERED", "FIRST_SALE"]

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
    checklist: { done: 4, total: 7 },
    ...over,
  }
}

function request(over: Partial<RequestRow> = {}): RequestRow {
  return {
    id: 2,
    kind: "PROVISION",
    state: "DONE",
    stage: "ACTIVATE",
    requestedBy: "Pat Operator",
    requestedAt: "2026-12-01T09:00:00Z",
    finishedAt: "2026-12-01T09:00:20Z",
    attempts: 1,
    message: null,
    ...over,
  }
}

function detail(customer: CustomerSummary = summary(), requests: RequestRow[] = [request()], over: Partial<CustomerDetail> = {}): CustomerDetail {
  return {
    customer,
    checklist: {
      items: KEYS.map((key, i) => ({ key, done: i < 4, count: key === "MENU_ITEMS" ? 12 : key === "TILL_REGISTERED" ? 0 : null })),
      done: 4,
      total: 7,
      countsRead: true,
    },
    requests,
    runs: [
      { id: 21, action: "PROVISION_ACTIVATE", outcome: "SUCCEEDED", operator: null, startedAt: "2026-12-01T09:00:19Z", finishedAt: "2026-12-01T09:00:20Z", message: null, requestId: 2 },
      { id: 20, action: "PROVISION_SCHEMA", outcome: "SUCCEEDED", operator: null, startedAt: "2026-12-01T09:00:05Z", finishedAt: "2026-12-01T09:00:18Z", message: "B116 and 14 migrations", requestId: 2 },
      { id: 19, action: "CREATE", outcome: "SUCCEEDED", operator: "Pat Operator", startedAt: "2026-12-01T09:00:00Z", finishedAt: "2026-12-01T09:00:00Z", message: null, requestId: null },
    ],
    ...over,
  }
}

const provisioning = (stage: string) =>
  detail(summary({ status: "PROVISIONING", schemaVersion: null, openRequest: { id: 2, kind: "PROVISION", state: "RUNNING", stage } }), [
    request({ state: "RUNNING", stage, finishedAt: null }),
  ])
const failed = detail(summary({ status: "PROVISIONING", schemaVersion: null }), [
  request({ state: "FAILED", stage: "LOGINS", message: "LOGINS: login pos_acme_app exists without a stored password" }),
])

const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const calls = () => fetchMock.mock.calls.length

beforeEach(() => {
  replace.mockReset()
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
  vi.useFakeTimers({ shouldAdvanceTime: true })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("a customer's page", () => {
  it("shows status, address, schema, the seven checklist items, requests and runs newest first", async () => {
    fetchMock.mockResolvedValue(json(200, detail()))
    render(<CustomerPage />)
    expect(await screen.findByRole("heading", { name: "Acme Foods" })).toBeInTheDocument()
    expect(String(fetchMock.mock.calls[0][0])).toBe("/api/portal/customers/acme")
    expect(screen.getByTestId("customer-status")).toHaveTextContent("Active")
    expect(screen.getByRole("link", { name: "acme.pos.localhost" })).toHaveAttribute("href", "https://acme.pos.localhost")
    expect(screen.getByText("1.0.130")).toBeInTheDocument()

    const items = screen.getByRole("heading", { name: "Onboarding checklist" }).closest("div")!.parentElement!.querySelectorAll("li")
    expect(items).toHaveLength(7)
    expect(Array.from(items, (li) => li.getAttribute("data-done"))).toEqual(["true", "true", "true", "true", "false", "false", "false"])
    expect(items[4]).toHaveTextContent("Menu items added(12)")
    expect(items[5]).toHaveTextContent("A till registered(0)")
    expect(screen.getByText(/4 of 7 done\. Counts can be up to a minute old\./)).toBeInTheDocument()

    const requests = within(screen.getByRole("table", { name: "Provisioning requests" })).getAllByRole("row")
    expect(requests[1]).toHaveTextContent("PROVISION #2")
    const runs = within(screen.getByRole("table", { name: "Runs" })).getAllByRole("row").slice(1) as HTMLTableRowElement[]
    expect(runs.map((row) => row.cells[0].textContent)).toEqual(["PROVISION_ACTIVATE", "PROVISION_SCHEMA", "CREATE"])
    expect(runs[1]).toHaveTextContent("B116 and 14 migrations")
  })

  it("counts not read: says so", async () => {
    const answer = detail()
    answer.checklist.countsRead = false
    fetchMock.mockResolvedValue(json(200, answer))
    render(<CustomerPage />)
    expect(await screen.findByText(/The counts couldn't be read just now\./)).toBeInTheDocument()
  })

  it("an app newer than the customer's schema: both versions", async () => {
    fetchMock.mockResolvedValue(json(200, detail(summary({ status: "MIGRATION_FAILED", schemaVersion: "1.0.120" }))))
    render(<CustomerPage />)
    expect(await screen.findByText("1.0.120 (app: 1.0.130)")).toBeInTheDocument()
    expect(screen.getByTestId("customer-status")).toHaveTextContent("Database update failed")
  })

  it("no such customer (404 CUSTOMER_NOT_FOUND): in words, with the code", async () => {
    fetchMock.mockResolvedValue(json(404, { error: "There is no customer 'acme'.", code: "CUSTOMER_NOT_FOUND" }))
    render(<CustomerPage />)
    expect(await screen.findByRole("alert")).toHaveTextContent("There is no such customer.(CUSTOMER_NOT_FOUND)")
  })

  it("can't load: says so, and Retry asks again", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 502 }))
    render(<CustomerPage />)
    const retry = await screen.findByRole("button", { name: "Retry" })
    fetchMock.mockResolvedValueOnce(json(200, detail()))
    fireEvent.click(retry)
    expect(await screen.findByRole("heading", { name: "Acme Foods" })).toBeInTheDocument()
  })
})

describe("polling", () => {
  it("never for an ACTIVE customer", async () => {
    fetchMock.mockImplementation(async () => json(200, detail()))
    render(<CustomerPage />)
    await screen.findByRole("heading", { name: "Acme Foods" })
    await tick(60_000)
    expect(calls()).toBe(1)
  })

  it("never for a PROVISIONING customer whose request FAILED; the failure is shown", async () => {
    fetchMock.mockImplementation(async () => json(200, failed))
    render(<CustomerPage />)
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Provisioning failed at LOGINS: LOGINS: login pos_acme_app exists without a stored password. Fix the cause, then retry.",
    )
    await tick(60_000)
    expect(calls()).toBe(1)
  })

  it("every 3 s while provisioning, and stops once ACTIVE", async () => {
    const answers = [provisioning("DATABASE"), provisioning("SCHEMA"), detail()]
    fetchMock.mockImplementation(async () => json(200, answers.shift() ?? detail()))
    render(<CustomerPage />)
    expect(await screen.findByRole("status")).toHaveTextContent("Being set up: PROVISION RUNNING (DATABASE). This page checks again every 3 seconds.")
    await tick(2_900)
    expect(calls()).toBe(1)
    await tick(200)
    expect(calls()).toBe(2)
    expect(screen.getByRole("status")).toHaveTextContent("(SCHEMA)")
    await tick(3_000)
    expect(calls()).toBe(3)
    expect(screen.getByTestId("customer-status")).toHaveTextContent("Active")
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
    await tick(60_000)
    expect(calls()).toBe(3)
    expect(fetchMock.mock.calls.every(([url]) => String(url) === "/api/portal/customers/acme")).toBe(true)
  })

  it("stops when the request FAILED", async () => {
    const answers = [provisioning("LOGINS"), failed]
    fetchMock.mockImplementation(async () => json(200, answers.shift() ?? failed))
    render(<CustomerPage />)
    await screen.findByRole("status")
    await tick(3_000)
    expect(await screen.findByRole("alert")).toHaveTextContent("Provisioning failed at LOGINS")
    await tick(60_000)
    expect(calls()).toBe(2)
  })

  it("stops when the operator leaves the page", async () => {
    fetchMock.mockImplementation(async () => json(200, provisioning("SCHEMA")))
    const page = render(<CustomerPage />)
    await screen.findByRole("status")
    await tick(3_000)
    expect(calls()).toBe(2)
    page.unmount()
    await tick(60_000)
    expect(calls()).toBe(2)
  })

  it("a failed check keeps the page and checks again", async () => {
    const answers: (() => Promise<Response>)[] = [
      async () => json(200, provisioning("SCHEMA")),
      () => Promise.reject(new TypeError("Failed to fetch")),
      async () => json(200, detail()),
    ]
    fetchMock.mockImplementation(() => (answers.shift() ?? (async () => json(200, detail())))())
    render(<CustomerPage />)
    await screen.findByRole("status")
    await tick(3_000)
    expect(screen.getByText("Couldn't check again just now; showing the last answer.")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Acme Foods" })).toBeInTheDocument()
    await tick(3_000)
    expect(screen.getByTestId("customer-status")).toHaveTextContent("Active")
    expect(calls()).toBe(3)
  })

  it("the session ends while polling (401): the sign-in page, no more checks", async () => {
    const answers = [json(200, provisioning("SCHEMA")), new Response(null, { status: 401 })]
    fetchMock.mockImplementation(async () => answers.shift() ?? json(200, provisioning("SCHEMA")))
    render(<CustomerPage />)
    await screen.findByRole("status")
    await tick(3_000)
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/portal/sign-in"))
    await tick(30_000)
    expect(calls()).toBe(2)
  })

  it("stops after 10 minutes and says so; Refresh starts again", async () => {
    fetchMock.mockImplementation(async () => json(200, provisioning("SCHEMA")))
    render(<CustomerPage />)
    await screen.findByRole("status")
    // One step per check: React applies each answer when its act() ends.
    for (let i = 0; i < 205; i++) await tick(3_000)
    expect(screen.getByRole("status")).toHaveTextContent("Still provisioning after 10 minutes, so this page has stopped checking.")
    const stoppedAt = calls()
    expect(stoppedAt).toBeGreaterThan(190)
    expect(stoppedAt).toBeLessThanOrEqual(202)
    await tick(60_000)
    expect(calls()).toBe(stoppedAt)

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }))
    expect(await screen.findByText(/This page checks again every 3 seconds/)).toBeInTheDocument()
    await tick(3_000)
    expect(calls()).toBe(stoppedAt + 2)
  })
})
