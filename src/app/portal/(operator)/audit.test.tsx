// T3-3: the audit log page (GET /portal/audit?page=&size=50, the backend's OperatorAudit.Page): newest first as
// answered, each row's time, operator, action, target, result and reason or detail; Newer and Older by hasMore.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import AuditLogPage from "@/app/portal/(operator)/audit/page"
import type { AuditEntry, AuditPage } from "@/lib/portal-customers"

const replace = vi.fn()
const router = { push: vi.fn(), replace, prefetch: vi.fn() }
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/portal/audit",
}))

const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

function entry(over: Partial<AuditEntry>): AuditEntry {
  return {
    id: 1,
    occurredAt: "2026-12-01T09:00:00Z",
    operatorObjectId: "object-id",
    operatorName: "Pat Operator",
    operatorEmail: "pat@example.com",
    action: "SIGN_IN",
    target: null,
    result: "SUCCEEDED",
    reason: null,
    requestId: "req-1",
    detail: null,
    ...over,
  }
}

const FIRST: AuditPage = {
  items: [
    entry({ id: 5, occurredAt: "2026-12-01T10:05:00Z", action: "CUSTOMER_ARCHIVE", target: "acme", detail: "Contract ended" }),
    entry({ id: 4, occurredAt: "2026-12-01T10:04:00Z", action: "CUSTOMER_ARCHIVE", target: "acme", result: "REFUSED", reason: "RECENT_SIGN_IN_REQUIRED" }),
    entry({ id: 3, occurredAt: "2026-12-01T10:03:00Z", action: "CUSTOMER_SUSPEND", target: "acme", detail: "Unpaid invoice" }),
    entry({ id: 2, occurredAt: "2026-12-01T10:02:00Z", action: "SIGN_IN_REFUSED", operatorName: null, operatorEmail: "someone@example.com", result: "REFUSED", reason: "NO_OPERATOR_ROLE" }),
    entry({ id: 1, occurredAt: "2026-12-01T10:01:00Z", action: "SIGN_IN_FAILED", operatorName: null, operatorEmail: null, result: "FAILED", reason: "ACCESS_DENIED" }),
  ],
  page: 0,
  size: 50,
  hasMore: true,
}
const SECOND: AuditPage = { items: [entry({ id: 0, action: "SIGN_IN" })], page: 1, size: 50, hasMore: false }

const urls = () => fetchMock.mock.calls.map(([url]) => String(url))

beforeEach(() => {
  replace.mockReset()
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("the audit log", () => {
  it("shows each row newest first: time, operator, action, target, result, reason or detail", async () => {
    fetchMock.mockResolvedValue(json(200, FIRST))
    render(<AuditLogPage />)
    const table = await screen.findByRole("table", { name: "Audit log" })
    expect(urls()).toEqual(["/api/portal/audit?page=0&size=50"])
    const rows = within(table).getAllByRole("row").slice(1) as HTMLTableRowElement[]
    expect(rows.map((row) => row.cells[2].textContent)).toEqual(["CUSTOMER_ARCHIVE", "CUSTOMER_ARCHIVE", "CUSTOMER_SUSPEND", "SIGN_IN_REFUSED", "SIGN_IN_FAILED"])

    expect(rows[0].cells[0]).toHaveTextContent(/1 Dec 2026, \d\d:05:00/)
    expect(rows[0].cells[1]).toHaveTextContent("Pat Operatorpat@example.com")
    expect(rows[0].cells[3]).toHaveTextContent("acme")
    expect(rows[0].cells[4]).toHaveTextContent("SUCCEEDED")
    expect(rows[0].cells[5]).toHaveTextContent("Contract ended")
    expect(rows[1].cells[4]).toHaveTextContent("REFUSED")
    expect(rows[1].cells[5]).toHaveTextContent("RECENT_SIGN_IN_REQUIRED")
    expect(rows[2].cells[5]).toHaveTextContent("Unpaid invoice")
    expect(rows[3].cells[1]).toHaveTextContent("someone@example.com")
    expect(rows[3].cells[5]).toHaveTextContent("NO_OPERATOR_ROLE")
    expect(rows[4].cells[1]).toHaveTextContent("—")
    expect(rows[4].cells[3]).toHaveTextContent("—")
  })

  it("pages: Older while hasMore, Newer back to the first page", async () => {
    fetchMock.mockImplementation(async (url) => json(200, String(url).includes("page=1") ? SECOND : FIRST))
    render(<AuditLogPage />)
    await screen.findByRole("table", { name: "Audit log" })
    expect(screen.getByRole("button", { name: "Newer" })).toBeDisabled()
    fireEvent.click(screen.getByRole("button", { name: "Older" }))
    await waitFor(() => expect(screen.getByText("Page 2")).toBeInTheDocument())
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Audit log" })).getAllByRole("row")).toHaveLength(2))
    expect(screen.getByRole("button", { name: "Older" })).toBeDisabled()
    fireEvent.click(screen.getByRole("button", { name: "Newer" }))
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Audit log" })).getAllByRole("row")).toHaveLength(6))
    expect(urls()).toEqual(["/api/portal/audit?page=0&size=50", "/api/portal/audit?page=1&size=50", "/api/portal/audit?page=0&size=50"])
  })

  it("Refresh reads the same page again", async () => {
    fetchMock.mockResolvedValue(json(200, FIRST))
    render(<AuditLogPage />)
    await screen.findByRole("table", { name: "Audit log" })
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }))
    await waitFor(() => expect(urls()).toEqual(["/api/portal/audit?page=0&size=50", "/api/portal/audit?page=0&size=50"]))
  })

  it("an empty page: says so", async () => {
    fetchMock.mockResolvedValue(json(200, { items: [], page: 0, size: 50, hasMore: false }))
    render(<AuditLogPage />)
    expect(await screen.findByText("Nothing recorded on this page.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Older" })).toBeDisabled()
  })

  it("refused (INVALID_PAGE): in words, with the code", async () => {
    fetchMock.mockResolvedValue(json(400, { error: "page must be 0 or more", code: "INVALID_PAGE" }))
    render(<AuditLogPage />)
    expect(await screen.findByRole("alert")).toHaveTextContent("That page of the audit log can't be shown.(INVALID_PAGE)")
  })

  it("can't load: says so, and Retry asks again", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }))
    render(<AuditLogPage />)
    const retry = await screen.findByRole("button", { name: "Retry" })
    fetchMock.mockResolvedValueOnce(json(200, FIRST))
    fireEvent.click(retry)
    expect(await screen.findByRole("table", { name: "Audit log" })).toBeInTheDocument()
  })

  it("the session ended (401): the sign-in page", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }))
    render(<AuditLogPage />)
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/portal/sign-in"))
  })
})
