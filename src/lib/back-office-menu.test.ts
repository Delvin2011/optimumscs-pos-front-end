// The sidebar's new layout: the same links as before, each seen by exactly the same roles.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import * as lucide from "lucide-react"
import { describe, expect, it } from "vitest"
import { BACK_OFFICE_MENU, OPEN_POS, activeEntry, isMenuGroup, visibleMenu, type MenuEntry, type MenuLink } from "@/lib/back-office-menu"

const links = (entries: readonly MenuEntry[]): MenuLink[] => entries.flatMap((entry) => (isMenuGroup(entry) ? entry.items : [entry]))
const hrefs = (role?: string) => {
  const { entries, footer } = visibleMenu(role)
  return [...links(entries), ...(footer ? [footer] : [])].map((link) => link.url).sort()
}

// The sidebar before the new layout (Overview, Admin, Reports, POS Terminal): every link, and who saw it.
const ADMIN_ONLY = ["/accounts", "/staff", "/devices", "/sale-exceptions", "/site-settings", "/meal-periods", "/stock-locations", "/import", "/pos-activity"]
const OLD_HREFS = ["/dashboard", "/catalog", "/daily-planning", "/inventory", "/inventory/stock-requests", "/inventory/stock-takes", ...ADMIN_ONLY, "/reports", "/pos/login"]
const OLD_VISIBLE: Record<string, string[]> = {
  ADMIN: OLD_HREFS,
  HEAD_CHEF: ["/dashboard", "/catalog", "/daily-planning", "/inventory", "/inventory/stock-requests", "/reports", "/pos/login"],
  STOCK_ADMIN: ["/inventory", "/inventory/stock-requests", "/inventory/stock-takes", "/pos/login"],
  STOCK_CLERK: ["/pos/login"],
  CASHIER: ["/pos/login"],
  KITCHEN: ["/pos/login"],
  BARISTA: [],
}

describe("back-office menu", () => {
  it("has exactly the links it had before: same addresses, none added, none lost", () => {
    const all = [...links(BACK_OFFICE_MENU), OPEN_POS].map((link) => link.url)
    expect(new Set(all).size).toBe(all.length)
    expect([...all].sort()).toEqual([...OLD_HREFS].sort())
  })

  it.each(Object.keys(OLD_VISIBLE))("%s sees the same links as before", (role) => {
    expect(hrefs(role)).toEqual([...OLD_VISIBLE[role]].sort())
    expect(hrefs(`ROLE_${role}`)).toEqual([...OLD_VISIBLE[role]].sort())
  })

  it("a user without a role sees only Open POS, as they saw only Cashier Login", () => {
    expect(hrefs(undefined)).toEqual(["/pos/login"])
  })

  it("has the new groups, names and order", () => {
    const shape = BACK_OFFICE_MENU.map((entry) => (isMenuGroup(entry) ? [entry.title, entry.items.map((item) => item.title)] : entry.title))
    expect(shape).toEqual([
      "Dashboard",
      ["Sales", ["Till activity", "Sale exceptions"]],
      ["Menu", ["Catalogue management", "Daily plan"]],
      ["Stock", ["Inventory", "Stock requests", "Stock takes", "Locations"]],
      "Staff",
      "Reports",
      ["Settings", ["Site settings", "Till registration", "Import data", "Meal periods", "Charge accounts"]],
    ])
    expect(BACK_OFFICE_MENU.filter((entry) => isMenuGroup(entry) && entry.belowDivider).map((entry) => entry.title)).toEqual(["Settings"])
    expect(OPEN_POS).toMatchObject({ title: "Open POS", url: "/pos/login" })
  })

  it("hides a group with nothing in it for the role", () => {
    const titles = (role: string) => visibleMenu(role).entries.map((entry) => entry.title)
    expect(titles("ADMIN")).toEqual(["Dashboard", "Sales", "Menu", "Stock", "Staff", "Reports", "Settings"])
    expect(titles("HEAD_CHEF")).toEqual(["Dashboard", "Menu", "Stock", "Reports"])
    expect(titles("STOCK_ADMIN")).toEqual(["Stock"])
    expect(titles("CASHIER")).toEqual([])
    expect(visibleMenu("BARISTA").footer).toBeNull()
  })

  it.each([
    ["/dashboard", null, "Dashboard"],
    ["/catalog", "Menu", "Catalogue management"],
    ["/inventory", "Stock", "Inventory"],
    ["/inventory/purchase-orders/7", "Stock", "Inventory"],
    ["/inventory/stock-requests/12", "Stock", "Stock requests"],
    ["/inventory/stock-takes/3", "Stock", "Stock takes"],
    ["/devices/register", "Settings", "Till registration"],
    ["/reports/sales-summary", null, "Reports"],
    ["/accounts", "Settings", "Charge accounts"],
    ["/pos-activity", "Sales", "Till activity"],
  ])("%s is %s › %s", (pathname, group, item) => {
    const found = activeEntry(pathname)
    expect(found?.group?.title ?? null).toBe(group)
    expect(found?.item.title).toBe(item)
  })

  it.each(["/", "/pos", "/pos/login", "/kitchen", "/inventory-x", "/catalogue"])("%s is no menu item", (pathname) => {
    expect(activeEntry(pathname)).toBeNull()
  })

  it("uses the project's own icon library, and no other is added", () => {
    const icons = new Set<unknown>(Object.values(lucide))
    for (const entry of BACK_OFFICE_MENU) {
      expect(icons.has(entry.icon)).toBe(true)
      if (isMenuGroup(entry)) entry.items.forEach((item) => expect(icons.has(item.icon)).toBe(true))
    }
    expect(icons.has(OPEN_POS.icon)).toBe(true)
    const pkg = JSON.parse(readFileSync(join(__dirname, "..", "..", "package.json"), "utf8")) as Record<string, Record<string, string>>
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
    expect(deps.filter((dep) => /icon|lucide|heroicons|phosphor|fortawesome|tabler/i.test(dep))).toEqual(["lucide-react"])
  })
})
