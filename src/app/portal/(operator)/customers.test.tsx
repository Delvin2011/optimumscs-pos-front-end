// @vitest-environment-options {"url": "https://admin.pos.localhost/portal"}
// T3-3: the customer list (GET /portal/customers, on opening and on Refresh, never polled) and the new-customer form
// (POST /portal/customers: the slug's format checked here, every other refusal from the backend shown in words next
// to its field). The answers are the backend's records (PortalCustomers.Summary, Accepted, ErrorDto). The page is at
// the portal's address, as in the browser.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import PortalHomePage from "@/app/portal/(operator)/page"
import NewCustomerPage from "@/app/portal/(operator)/customers/new/page"
import { type Operator, PortalOperatorContext } from "@/components/portal/portal-shell"
import type { CustomerSummary } from "@/lib/portal-customers"

const replace = vi.fn()
const push = vi.fn()
const router = { push, replace, prefetch: vi.fn() }
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/portal",
}))

const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
// The operator as the frame shares it (GET /portal/me), with the backend's base domain.
const OPERATOR: Operator = { name: "Pat Operator", email: "pat@example.com", baseDomain: "pos.localhost" }
const renderForm = (operator: Operator = OPERATOR) =>
  render(
    <PortalOperatorContext.Provider value={operator}>
      <NewCustomerPage />
    </PortalOperatorContext.Provider>,
  )
const refusal = (status: number, code: string) => json(status, { error: "The backend's own words.", code })

const ACME: CustomerSummary = {
  slug: "acme",
  name: "Acme Foods",
  status: "ACTIVE",
  address: "acme.pos.localhost",
  schemaVersion: "1.0.130",
  appSchemaVersion: "1.0.130",
  lastRun: { action: "PROVISION_ACTIVATE", outcome: "SUCCEEDED", at: "2026-12-01T09:00:00Z", message: null },
  openRequest: null,
  checklist: { done: 4, total: 7 },
}
const NEWCO: CustomerSummary = {
  slug: "newco",
  name: "New Co",
  status: "PROVISIONING",
  address: "newco.pos.localhost",
  schemaVersion: null,
  appSchemaVersion: "1.0.130",
  lastRun: { action: "CREATE", outcome: "SUCCEEDED", at: "2026-12-01T10:00:00Z", message: null },
  openRequest: { id: 7, kind: "PROVISION", state: "RUNNING", stage: "SCHEMA" },
  checklist: { done: 0, total: 7 },
}
const OLDCO: CustomerSummary = {
  ...ACME,
  slug: "oldco",
  name: "Old Co",
  status: "MIGRATION_FAILED",
  address: "oldco.pos.localhost",
  schemaVersion: "1.0.120",
  lastRun: { action: "MIGRATE", outcome: "FAILED", at: "2026-12-01T08:00:00Z", message: "MIGRATE: V1_0_121 failed" },
  checklist: { done: 6, total: 7 },
}

beforeEach(() => {
  replace.mockReset()
  push.mockReset()
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("the customer list", () => {
  it("shows each customer: name, address as a link, status, schema, last request or update, checklist", async () => {
    fetchMock.mockResolvedValue(json(200, [ACME, NEWCO, OLDCO]))
    render(<PortalHomePage />)
    const acme = (await screen.findByRole("link", { name: "Acme Foods" })).closest("tr")!
    expect(String(fetchMock.mock.calls[0][0])).toBe("/api/portal/customers")
    expect(screen.getByRole("link", { name: "Acme Foods" })).toHaveAttribute("href", "/portal/customers/acme")
    const address = within(acme).getByRole("link", { name: "acme.pos.localhost" })
    expect(address).toHaveAttribute("href", "https://acme.pos.localhost")
    expect(address).toHaveAttribute("target", "_blank")
    expect(within(acme).getByText("Active")).toBeInTheDocument()
    expect(within(acme).getByText("4 of 7")).toBeInTheDocument()
    expect(within(acme).getByText(/PROVISION_ACTIVATE: SUCCEEDED/)).toBeInTheDocument()

    const newco = screen.getByRole("link", { name: "New Co" }).closest("tr")!
    expect(within(newco).getByText("Provisioning")).toBeInTheDocument()
    expect(within(newco).getByText("PROVISION RUNNING (SCHEMA)")).toBeInTheDocument()
    expect(within(newco).getByText("0 of 7")).toBeInTheDocument()

    const oldco = screen.getByRole("link", { name: "Old Co" }).closest("tr")!
    expect(within(oldco).getByText("Database update failed")).toBeInTheDocument()
    expect(within(oldco).getByText("1.0.120 (app: 1.0.130)")).toBeInTheDocument()
    expect(within(oldco).getByText("MIGRATE: V1_0_121 failed")).toBeInTheDocument()

    expect(screen.getByRole("link", { name: "New customer" })).toHaveAttribute("href", "/portal/customers/new")
  })

  it("loads once on opening and again on Refresh; never by itself", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    fetchMock.mockImplementation(async () => json(200, [ACME]))
    render(<PortalHomePage />)
    await screen.findByRole("link", { name: "Acme Foods" })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000)
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }))
    await screen.findByRole("link", { name: "Acme Foods" })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("no customers yet: says so", async () => {
    fetchMock.mockResolvedValue(json(200, []))
    render(<PortalHomePage />)
    expect(await screen.findByText("No customers yet.")).toBeInTheDocument()
  })

  it("can't load: says so, and Retry asks again", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 502 }))
    render(<PortalHomePage />)
    const retry = await screen.findByRole("button", { name: "Retry" })
    fetchMock.mockResolvedValueOnce(json(200, [ACME]))
    fireEvent.click(retry)
    expect(await screen.findByRole("link", { name: "Acme Foods" })).toBeInTheDocument()
  })

  it("the session ended (401): the sign-in page", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }))
    render(<PortalHomePage />)
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/portal/sign-in"))
  })
})

describe("the new-customer form", () => {
  const fill = (values: Partial<Record<"Address name" | "Customer name" | "First admin's name" | "First admin's email", string>>) => {
    for (const [label, value] of Object.entries(values)) fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
  const VALID = { "Address name": "acme-foods", "Customer name": "Acme Foods", "First admin's name": "Sam Admin", "First admin's email": "sam@acme.test" }
  const create = () => fireEvent.click(screen.getByRole("button", { name: "Create customer" }))

  it("previews the address from the backend's baseDomain as the slug is typed; the format's problem instead", () => {
    renderForm()
    expect(screen.getByText(/Lower-case letters, digits and single hyphens, 3-40/)).toBeInTheDocument()
    fill({ "Address name": "acme-foods" })
    expect(screen.getByText("https://acme-foods.pos.localhost")).toBeInTheDocument()
    fill({ "Address name": "acme--foods" })
    expect(screen.queryByText(/pos\.localhost/)).not.toBeInTheDocument()
    expect(screen.getByText(/single hyphens, starting and ending/)).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("takes the base domain from the backend, not from the portal's own address", () => {
    renderForm({ ...OPERATOR, baseDomain: "pos.optimumscs.co.za" })
    fill({ "Address name": "acme-foods" })
    expect(screen.getByText("https://acme-foods.pos.optimumscs.co.za")).toBeInTheDocument()
  })

  it("no baseDomain from the backend: no preview, the format's hint stays", () => {
    renderForm({ name: OPERATOR.name, email: OPERATOR.email })
    fill({ "Address name": "acme-foods" })
    expect(screen.queryByText(/acme-foods\./)).not.toBeInTheDocument()
    expect(screen.getByText(/Lower-case letters, digits and single hyphens, 3-40/)).toBeInTheDocument()
  })

  it.each(["ab", "Acme", "acme--foods", "-acme", "acme_foods"])("refuses the format of %j without calling the backend", (slug) => {
    renderForm()
    fill({ ...VALID, "Address name": slug })
    create()
    expect(screen.getByRole("alert")).toBeInTheDocument()
    expect(screen.getByLabelText("Address name")).toHaveAttribute("aria-invalid", "true")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("on 202: posts the four fields and goes to the customer's page", async () => {
    fetchMock.mockResolvedValue(json(202, { slug: "acme-foods", status: "PROVISIONING", requestId: 12 }))
    renderForm()
    fill({ ...VALID, "Customer name": "  Acme Foods  " })
    create()
    await waitFor(() => expect(push).toHaveBeenCalledWith("/portal/customers/acme-foods"))
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe("/api/portal/customers")
    expect(init?.method).toBe("POST")
    expect(JSON.parse(String(init?.body))).toEqual({ slug: "acme-foods", name: "Acme Foods", firstAdminName: "Sam Admin", firstAdminEmail: "sam@acme.test" })
  })

  // A reserved name passes the format check: the backend refuses it (the frontend keeps no list).
  it.each([
    ["www", 400, "RESERVED_SLUG", "Address name", /reserved for the platform/],
    ["acme", 409, "SLUG_TAKEN", "Address name", /already has this name/],
    ["acme", 409, "ADDRESS_TAKEN", "Address name", /already belongs to another customer/],
    ["acme", 400, "INVALID_NAME", "Customer name", /customer's name is required/],
    ["acme", 400, "INVALID_FIRST_ADMIN_NAME", "First admin's name", /first admin's name is required/],
    ["acme", 400, "INVALID_FIRST_ADMIN_EMAIL", "First admin's email", /isn't a valid email/],
  ])("slug %s refused %i %s: shown in words next to %s, with the code", async (slug, status, code, label, words) => {
    fetchMock.mockResolvedValue(refusal(status, code))
    renderForm()
    fill({ ...VALID, "Address name": slug })
    create()
    const field = screen.getByLabelText(label)
    await waitFor(() => expect(field).toHaveAttribute("aria-invalid", "true"))
    const message = document.getElementById(field.getAttribute("aria-describedby")!)!
    expect(message).toHaveTextContent(words)
    expect(message).toHaveTextContent(`(${code})`)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(push).not.toHaveBeenCalled()
  })

  it("an unknown refusal: generic words above the form, the code shown", async () => {
    fetchMock.mockResolvedValue(refusal(409, "SOMETHING_NEW"))
    renderForm()
    fill(VALID)
    create()
    expect(await screen.findByRole("alert")).toHaveTextContent("The portal refused this.(SOMETHING_NEW)")
  })

  it("the network fails: says so", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"))
    renderForm()
    fill(VALID)
    create()
    expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the portal right now.")
  })

  it("the session ended (401): the sign-in page", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }))
    renderForm()
    fill(VALID)
    create()
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/portal/sign-in"))
  })
})
