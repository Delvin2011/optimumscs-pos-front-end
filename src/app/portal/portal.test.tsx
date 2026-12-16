// T3-1: the portal's sign-in with Microsoft and the not-authorised page. The home's header (the operator's name and
// sign-out) moved to the signed-in frame in T3-3: src/components/portal/portal-shell.test.tsx.
import { render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import PortalNotAuthorisedPage from "@/app/portal/not-authorised/page"
import PortalSignInPage from "@/app/portal/sign-in/page"

const replace = vi.fn()
// One router for every render, as Next's.
const router = { push: vi.fn(), replace, prefetch: vi.fn() }
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/portal",
}))

const fetchMock = vi.fn<typeof fetch>()
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
const OPERATOR = { name: "Pat Operator", email: "pat@example.com" }
const TOKEN = "csrf-token-value"

beforeEach(() => {
  replace.mockReset()
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
  document.cookie = `XSRF-TOKEN=${TOKEN}; path=/`
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.cookie = "XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"
})

describe("the portal's sign-in", () => {
  it("links to the backend's sign-in with Microsoft", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }))
    render(<PortalSignInPage />)
    expect(screen.getByRole("link", { name: "Sign in with Microsoft" }).getAttribute("href")).toBe("/api/portal/oauth2/authorization/entra")
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(replace).not.toHaveBeenCalled()
  })

  it("still signed in: goes on to the portal", async () => {
    fetchMock.mockResolvedValue(json(200, OPERATOR))
    render(<PortalSignInPage />)
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/portal"))
  })

  it("the backend unreachable: the link stays", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"))
    render(<PortalSignInPage />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(screen.getByRole("link", { name: "Sign in with Microsoft" })).toBeInTheDocument()
    expect(replace).not.toHaveBeenCalled()
  })
})

describe("the portal's not-authorised page", () => {
  it("offers a sign-in with another account, and calls nothing", () => {
    render(<PortalNotAuthorisedPage />)
    expect(screen.getByRole("heading", { name: "Not authorised" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Sign in with another account" }).getAttribute("href")).toBe(
      "/api/portal/oauth2/authorization/entra?fresh=true",
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
