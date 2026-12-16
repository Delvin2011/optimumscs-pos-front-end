// T3-1: the vendor portal's pages belong to no customer: the app's Providers fetch no branding, run no staff sign-in
// and leave the tab's title to the portal.
import { act, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Providers } from "@/components/providers"

let pathname = "/portal"
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  localStorage.clear()
  fetchMock.mockReset()
  fetchMock.mockImplementation(async () => new Response(JSON.stringify({ name: "Riverside Canteen", logoUrl: null }), { status: 200 }))
  vi.stubGlobal("fetch", fetchMock)
  document.title = "OptimumSCS portal"
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("the portal's pages", () => {
  it.each(["/portal", "/portal/sign-in", "/portal/not-authorised"])("%s: the page as it is, nothing fetched, the title kept", async (path) => {
    pathname = path
    render(<Providers><p>portal page</p></Providers>)
    expect(screen.getByText("portal page")).toBeInTheDocument()
    act(() => {
      window.dispatchEvent(new Event("online"))
    })
    await act(async () => {})
    expect(fetchMock).not.toHaveBeenCalled()
    expect(document.title).toBe("OptimumSCS portal")
  })

  it("a customer's page still fetches the branding and names the tab", async () => {
    pathname = "/board"
    render(<Providers><p>board</p></Providers>)
    await waitFor(() => expect(document.title).toBe("Riverside Canteen"))
    expect(fetchMock.mock.calls.some(([url]) => String(url) === "/api/public/branding")).toBe(true)
  })
})
