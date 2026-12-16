// T3-1's home tests, moved with the header by T3-3: the operator from GET /api/portal/me, sign-out by a form POST
// with _csrf, 401 to the sign-in page, 403 to not-authorised, "can't reach" with Retry. And T3-3's nav, and the page
// shown only once the operator is known; usePortalCall's session handling for the pages' own calls.
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PortalShell, usePortalOperator } from "@/components/portal/portal-shell"
import { usePortalCall } from "@/components/portal/use-portal-call"

const replace = vi.fn()
const router = { push: vi.fn(), replace, prefetch: vi.fn() }
let pathname = "/portal"
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => pathname,
}))

const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
const OPERATOR = { name: "Pat Operator", email: "pat@example.com" }
const TOKEN = "csrf-token-value"

const shell = () => render(<PortalShell><p>The page</p></PortalShell>)

beforeEach(() => {
  replace.mockReset()
  fetchMock.mockReset()
  pathname = "/portal"
  vi.stubGlobal("fetch", fetchMock)
  document.cookie = `XSRF-TOKEN=${TOKEN}; path=/`
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.cookie = "XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"
})

describe("the portal's signed-in frame", () => {
  it("shows the operator's name and email, the page, and signs out by a form POST with _csrf", async () => {
    fetchMock.mockResolvedValue(json(200, OPERATOR))
    shell()
    expect(await screen.findByText("Pat Operator")).toBeInTheDocument()
    expect(screen.getByText("pat@example.com")).toBeInTheDocument()
    expect(screen.getByText("The page")).toBeInTheDocument()
    expect(String(fetchMock.mock.calls[0][0])).toBe("/api/portal/me")

    const form = screen.getByRole("button", { name: "Sign out" }).closest("form")!
    expect(form.getAttribute("method")).toBe("post")
    expect(form.getAttribute("action")).toBe("/api/portal/logout")
    expect((form.querySelector('input[name="_csrf"]') as HTMLInputElement).value).toBe(TOKEN)
    expect(replace).not.toHaveBeenCalled()
  })

  it("shares the operator from /me, baseDomain included, with the page", async () => {
    fetchMock.mockResolvedValue(json(200, { ...OPERATOR, baseDomain: "pos.localhost" }))
    function Page() {
      const operator = usePortalOperator()
      return <p>The base domain: {operator?.baseDomain}</p>
    }
    render(
      <PortalShell>
        <Page />
      </PortalShell>,
    )
    expect(await screen.findByText("The base domain: pos.localhost")).toBeInTheDocument()
  })

  it.each([
    ["/portal", "Customers"],
    ["/portal/customers/new", "Customers"],
    ["/portal/customers/acme", "Customers"],
    ["/portal/audit", "Audit log"],
  ])("at %s the nav marks %s", async (path, current) => {
    pathname = path
    fetchMock.mockResolvedValue(json(200, OPERATOR))
    shell()
    const link = await screen.findByRole("link", { name: current })
    expect(link).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "Customers" })).toHaveAttribute("href", "/portal")
    expect(screen.getByRole("link", { name: "Audit log" })).toHaveAttribute("href", "/portal/audit")
    expect(screen.getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page")).toHaveLength(1)
  })

  it("signed out (401): goes to the sign-in page, and the page isn't shown", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }))
    shell()
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/portal/sign-in"))
    expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument()
    expect(screen.queryByText("The page")).not.toBeInTheDocument()
  })

  it("not an operator (403): goes to the not-authorised page", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 403 }))
    shell()
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/portal/not-authorised"))
    expect(screen.queryByText("The page")).not.toBeInTheDocument()
  })

  it.each([
    ["the network fails", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["the backend answers 502", () => Promise.resolve(new Response(null, { status: 502 }))],
  ])("%s: says so, and Retry asks again", async (_, failure) => {
    fetchMock.mockImplementationOnce(failure)
    shell()
    const retry = await screen.findByRole("button", { name: "Retry" })
    expect(screen.getByText("Can't reach the portal right now.")).toBeInTheDocument()
    expect(screen.queryByText("The page")).not.toBeInTheDocument()
    fetchMock.mockResolvedValueOnce(json(200, OPERATOR))
    fireEvent.click(retry)
    expect(await screen.findByText("Pat Operator")).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe("the pages' calls (usePortalCall)", () => {
  const hook = () => renderHook(() => usePortalCall()).result.current

  it("never cached; a write carries X-XSRF-TOKEN; other answers go back to the caller", async () => {
    fetchMock.mockResolvedValue(json(409, { error: "x", code: "WRONG_STATUS" }))
    const call = hook()
    let res: Response | null = null
    await act(async () => {
      res = await call("/portal/customers/acme/suspend", { method: "POST" })
    })
    expect(res!.status).toBe(409)
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe("/api/portal/customers/acme/suspend")
    expect(init?.cache).toBe("no-store")
    expect(new Headers(init?.headers).get("X-XSRF-TOKEN")).toBe(TOKEN)
    expect(replace).not.toHaveBeenCalled()
  })

  it.each([
    ["an empty 401 (the session ended)", new Response(null, { status: 401 }), "/portal/sign-in"],
    ["a 401 with another code", json(401, { error: "x", code: "SOMETHING" }), "/portal/sign-in"],
    ["a 403", new Response(null, { status: 403 }), "/portal/not-authorised"],
  ])("%s: goes to %s and answers null", async (_, answer, to) => {
    fetchMock.mockResolvedValue(answer)
    const call = hook()
    let res: Response | null | undefined
    await act(async () => {
      res = await call("/portal/customers")
    })
    expect(res).toBeNull()
    expect(replace).toHaveBeenCalledWith(to)
  })

  it("RECENT_SIGN_IN_REQUIRED goes back to the caller (the dialog explains it)", async () => {
    fetchMock.mockResolvedValue(
      json(401, { error: "Sign in again to do this.", code: "RECENT_SIGN_IN_REQUIRED", details: { signInUrl: "/x?fresh=true" } }),
    )
    const call = hook()
    let res: Response | null = null
    await act(async () => {
      res = await call("/portal/customers/acme/archive", { method: "POST" })
    })
    expect(res!.status).toBe(401)
    expect(replace).not.toHaveBeenCalled()
  })
})
