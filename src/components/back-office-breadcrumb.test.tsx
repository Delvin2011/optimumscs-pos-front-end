// The back office's breadcrumbs follow the sidebar's names, from the same menu definition.
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { BackOfficeBreadcrumb } from "@/components/back-office-breadcrumb"
import { breadcrumbTrail } from "@/lib/back-office-menu"

let pathname = "/"
vi.mock("next/navigation", () => ({ usePathname: () => pathname }))

const shown = () => Array.from(document.querySelectorAll("nav[aria-label=breadcrumb] li:not([role=presentation])")).map((li) => li.textContent)

describe("breadcrumbTrail", () => {
  it.each([
    ["/dashboard", undefined, ["Dashboard"]],
    ["/catalog", undefined, ["Menu", "Catalogue management"]],
    ["/daily-planning", undefined, ["Menu", "Daily plan"]],
    ["/accounts", undefined, ["Settings", "Charge accounts"]],
    ["/pos-activity", undefined, ["Sales", "Till activity"]],
    ["/sale-exceptions", undefined, ["Sales", "Sale exceptions"]],
    ["/inventory", undefined, ["Stock", "Inventory"]],
    ["/inventory/stock-requests/12", undefined, ["Stock", "Stock requests"]],
    ["/inventory/stock-takes/3", undefined, ["Stock", "Stock takes"]],
    ["/inventory/purchase-orders/7", "Purchase Order", ["Stock", "Inventory", "Purchase Order"]],
    ["/stock-locations", "Stock locations", ["Stock", "Locations"]],
    ["/staff", undefined, ["Staff"]],
    ["/devices", "Till registration", ["Settings", "Till registration"]],
    ["/devices/register", "Register this till", ["Settings", "Till registration", "Register this till"]],
    ["/import", "Import data", ["Settings", "Import data"]],
    ["/meal-periods", "Meal periods", ["Settings", "Meal periods"]],
    ["/site-settings", "Site settings", ["Settings", "Site settings"]],
    ["/reports", undefined, ["Reports"]],
    ["/reports/sales-summary", "Sales summary", ["Reports", "Sales summary"]],
  ])("%s (%s) → %j", (path, current, titles) => {
    expect(breadcrumbTrail(path, current).map((crumb) => crumb.title)).toEqual(titles)
  })

  it("links the item only from a page below it", () => {
    expect(breadcrumbTrail("/inventory/purchase-orders/7", "Purchase Order")).toEqual([
      { title: "Stock" },
      { title: "Inventory", href: "/inventory" },
      { title: "Purchase Order" },
    ])
    expect(breadcrumbTrail("/inventory")).toEqual([{ title: "Stock" }, { title: "Inventory" }])
  })

  it("a page outside the menu shows its own name, or nothing", () => {
    expect(breadcrumbTrail("/somewhere", "Somewhere")).toEqual([{ title: "Somewhere" }])
    expect(breadcrumbTrail("/somewhere")).toEqual([])
  })
})

describe("BackOfficeBreadcrumb", () => {
  it("shows Menu › Catalogue management, the page last, the group hidden on small screens as before", () => {
    pathname = "/catalog"
    render(<BackOfficeBreadcrumb />)
    expect(shown()).toEqual(["Menu", "Catalogue management"])
    expect(screen.getByText("Menu")).toHaveClass("hidden", "md:block")
    expect(screen.getByText("Catalogue management")).toHaveAttribute("aria-current", "page")
  })

  it("shows Settings › Charge accounts and Sales › Till activity", () => {
    pathname = "/accounts"
    const { unmount } = render(<BackOfficeBreadcrumb />)
    expect(shown()).toEqual(["Settings", "Charge accounts"])
    unmount()
    pathname = "/pos-activity"
    render(<BackOfficeBreadcrumb />)
    expect(shown()).toEqual(["Sales", "Till activity"])
  })

  it("below an item: the item links back, and stays on small screens", () => {
    pathname = "/reports/sales-summary"
    render(<BackOfficeBreadcrumb current="Sales summary" />)
    expect(shown()).toEqual(["Reports", "Sales summary"])
    const link = screen.getByRole("link", { name: "Reports" })
    expect(link).toHaveAttribute("href", "/reports")
    expect(link.closest("li")).not.toHaveClass("hidden")
    expect(screen.getByText("Sales summary")).toHaveAttribute("aria-current", "page")
  })

  it("the old group names are gone", () => {
    for (const path of ["/catalog", "/pos-activity", "/devices", "/dashboard"]) {
      pathname = path
      const { unmount } = render(<BackOfficeBreadcrumb current="x" />)
      for (const old of ["Admin", "POS Terminal", "Overview"]) expect(screen.queryByText(old)).not.toBeInTheDocument()
      unmount()
    }
  })
})
