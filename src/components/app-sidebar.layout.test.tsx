// The sidebar's new layout as drawn: groups and items in order, the current page's group open and its item
// highlighted, Settings below a divider, Open POS in the footer, tooltips when collapsed to icons.
import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { AppSidebar } from "@/components/app-sidebar"
import { SidebarProvider } from "@/components/ui/sidebar"

let role: string
let pathname: string
const authFetch = vi.fn<(path: string) => Promise<Response>>()
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { name: "Ayanda", email: "a@x.co", role }, authFetch, logout: vi.fn() }) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => pathname }))

beforeEach(() => {
  authFetch.mockReset()
  authFetch.mockImplementation(async () => new Response(JSON.stringify({ items: [], page: 0, size: 1, totalItems: 0 }), { status: 200 }))
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  role = "ADMIN"
  pathname = "/catalog"
})

const renderSidebar = (open = true) =>
  render(
    <SidebarProvider defaultOpen={open}>
      <AppSidebar />
    </SidebarProvider>,
  )

const content = () => document.querySelector<HTMLElement>('[data-sidebar="content"]')!
const footer = () => document.querySelector<HTMLElement>('[data-sidebar="footer"]')!
const group = (name: string) => within(content()).getByRole("button", { name })
const drawn = () =>
  Array.from(content().querySelectorAll('[data-sidebar="menu-button"], [data-sidebar="menu-sub-button"]')).map((el) => el.textContent)

describe("the sidebar's layout", () => {
  it("draws the groups, items and order, with Open POS in the footer", () => {
    renderSidebar()
    for (const name of ["Sales", "Stock", "Settings"]) fireEvent.click(group(name))
    expect(drawn()).toEqual([
      "Dashboard",
      "Sales",
      "Till activity",
      "Sale exceptions",
      "Menu",
      "Catalogue management",
      "Daily plan",
      "Stock",
      "Inventory",
      "Stock requests",
      "Stock takes",
      "Locations",
      "Staff",
      "Reports",
      "Settings",
      "Site settings",
      "Till registration",
      "Import data",
      "Meal periods",
      "Charge accounts",
    ])
    expect(within(footer()).getByRole("link", { name: "Open POS" })).toHaveAttribute("href", "/pos/login")
    for (const old of ["Overview", "Admin", "POS Terminal", "Cashier Login", "All Reports"]) expect(screen.queryByText(old)).not.toBeInTheDocument()
  })

  it("puts Settings below a divider", () => {
    renderSidebar()
    const divider = content().querySelector('[data-sidebar="separator"]')!
    expect(divider.compareDocumentPosition(group("Settings")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(divider.compareDocumentPosition(within(content()).getByRole("link", { name: "Reports" })) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
  })

  it("opens the current page's group and highlights its item; the others start closed and open on a click", () => {
    renderSidebar()
    expect(group("Menu")).toHaveAttribute("aria-expanded", "true")
    const current = screen.getByRole("link", { name: "Catalogue management" })
    expect(current).toHaveAttribute("aria-current", "page")
    expect(current).toHaveAttribute("data-active", "true")
    expect(screen.getByRole("link", { name: "Daily plan" })).not.toHaveAttribute("aria-current")
    for (const name of ["Sales", "Stock", "Settings"]) expect(group(name)).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByText("Till activity")).not.toBeInTheDocument()
    fireEvent.click(group("Sales"))
    expect(group("Sales")).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByRole("link", { name: "Till activity" })).toHaveAttribute("href", "/pos-activity")
    fireEvent.click(group("Sales"))
    expect(group("Sales")).toHaveAttribute("aria-expanded", "false")
  })

  it("on a page below an item, that item is the current one", () => {
    pathname = "/inventory/stock-takes/3"
    renderSidebar()
    expect(group("Stock")).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByRole("link", { name: "Stock takes" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "Inventory" })).not.toHaveAttribute("aria-current")
  })

  it("Settings opens only when the page is in it", () => {
    pathname = "/meal-periods"
    renderSidebar()
    expect(group("Settings")).toHaveAttribute("aria-expanded", "true")
    expect(group("Menu")).toHaveAttribute("aria-expanded", "false")
    expect(screen.getByRole("link", { name: "Meal periods" })).toHaveAttribute("aria-current", "page")
  })

  it("highlights a top-level item", () => {
    pathname = "/reports/sales-summary"
    renderSidebar()
    expect(screen.getByRole("link", { name: "Reports" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveAttribute("aria-current")
  })

  it("icons are decorative: the text is each entry's name", () => {
    renderSidebar()
    const icons = Array.from(document.querySelectorAll('[data-sidebar="content"] svg, [data-sidebar="footer"] a svg'))
    expect(icons.length).toBeGreaterThan(10)
    for (const icon of icons) expect(icon).toHaveAttribute("aria-hidden", "true")
  })

  it("collapsed to icons: each entry has its name as a tooltip, and Open POS is still there", async () => {
    renderSidebar(false)
    expect(document.querySelector('[data-collapsible="icon"]')).not.toBeNull()
    for (const name of ["Dashboard", "Open POS"]) {
      const link = screen.getByRole("link", { name })
      act(() => link.focus())
      expect(await screen.findByRole("tooltip", { name })).toBeInTheDocument()
      act(() => link.blur())
    }
    act(() => group("Stock").focus())
    expect(await screen.findByRole("tooltip", { name: "Stock" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Open POS" })).toHaveAttribute("href", "/pos/login")
  })

  it("a head chef sees what they saw before, in the new places", () => {
    role = "HEAD_CHEF"
    pathname = "/dashboard"
    renderSidebar()
    fireEvent.click(group("Menu"))
    fireEvent.click(group("Stock"))
    expect(drawn()).toEqual(["Dashboard", "Menu", "Catalogue management", "Daily plan", "Stock", "Inventory", "Stock requests", "Reports"])
    expect(content().querySelector('[data-sidebar="separator"]')).toBeNull()
    expect(within(footer()).getByRole("link", { name: "Open POS" })).toBeInTheDocument()
  })

  it("a cashier sees only Open POS", () => {
    role = "CASHIER"
    renderSidebar()
    expect(drawn()).toEqual([])
    expect(within(footer()).getByRole("link", { name: "Open POS" })).toHaveAttribute("href", "/pos/login")
  })

  it("a barista sees nothing, not even Open POS", () => {
    role = "BARISTA"
    renderSidebar()
    expect(drawn()).toEqual([])
    expect(screen.queryByRole("link", { name: "Open POS" })).not.toBeInTheDocument()
  })
})
