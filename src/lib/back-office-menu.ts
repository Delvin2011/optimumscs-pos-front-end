// The back office's menu: the one definition the sidebar is drawn from (groups, names, order, icons, who sees what).
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Boxes,
  CalendarDays,
  ClipboardCheck,
  Clock,
  LayoutDashboard,
  MapPin,
  MonitorCheck,
  MonitorPlay,
  MonitorSmartphone,
  Package,
  Receipt,
  Settings,
  SlidersHorizontal,
  Upload,
  Users,
  UtensilsCrossed,
  Wallet,
  type LucideIcon,
} from "lucide-react"
import {
  canManageInventory,
  canManageMenu,
  canManageStockTakes,
  canViewDashboard,
  canViewReports,
  isAdminRole,
  isBaristaRole,
} from "@/lib/roles"

// Each tag maps to a role helper in lib/roles. Untagged: everyone.
export type MenuAccess = "admin" | "inventory" | "stockTakes" | "menu" | "reports" | "dashboard"

export interface MenuLink {
  title: string
  url: string
  icon: LucideIcon
  access?: MenuAccess
}

export interface MenuGroup {
  title: string
  icon: LucideIcon
  items: MenuLink[]
  // Drawn below a divider (Settings).
  belowDivider?: boolean
}

export type MenuEntry = MenuLink | MenuGroup

export const isMenuGroup = (entry: MenuEntry): entry is MenuGroup => "items" in entry

export const BACK_OFFICE_MENU: readonly MenuEntry[] = [
  { title: "Dashboard", url: "/dashboard", icon: LayoutDashboard, access: "dashboard" },
  {
    title: "Sales",
    icon: Receipt,
    items: [
      { title: "Till activity", url: "/pos-activity", icon: MonitorSmartphone, access: "admin" },
      { title: "Sale exceptions", url: "/sale-exceptions", icon: AlertTriangle, access: "admin" },
    ],
  },
  {
    title: "Menu",
    icon: UtensilsCrossed,
    items: [
      { title: "Catalogue management", url: "/catalog", icon: BookOpen, access: "menu" },
      { title: "Daily plan", url: "/daily-planning", icon: CalendarDays, access: "menu" },
    ],
  },
  {
    title: "Stock",
    icon: Package,
    items: [
      { title: "Inventory", url: "/inventory", icon: Boxes, access: "inventory" },
      { title: "Stock requests", url: "/inventory/stock-requests", icon: ArrowLeftRight, access: "inventory" },
      { title: "Stock takes", url: "/inventory/stock-takes", icon: ClipboardCheck, access: "stockTakes" },
      { title: "Locations", url: "/stock-locations", icon: MapPin, access: "admin" },
    ],
  },
  { title: "Staff", url: "/staff", icon: Users, access: "admin" },
  { title: "Reports", url: "/reports", icon: BarChart3, access: "reports" },
  {
    title: "Settings",
    icon: Settings,
    belowDivider: true,
    items: [
      { title: "Site settings", url: "/site-settings", icon: SlidersHorizontal, access: "admin" },
      { title: "Till registration", url: "/devices", icon: MonitorCheck, access: "admin" },
      // T3-4: loading the customer's data from CSV files.
      { title: "Import data", url: "/import", icon: Upload, access: "admin" },
      { title: "Meal periods", url: "/meal-periods", icon: Clock, access: "admin" },
      { title: "Charge accounts", url: "/accounts", icon: Wallet, access: "admin" },
    ],
  },
]

// The sidebar footer's button to the till's cashier sign-in.
export const OPEN_POS: MenuLink = { title: "Open POS", url: "/pos/login", icon: MonitorPlay }

function allowed(link: MenuLink, role?: string): boolean {
  switch (link.access) {
    case "admin":
      return isAdminRole(role)
    case "inventory":
      return canManageInventory(role)
    case "stockTakes":
      return canManageStockTakes(role)
    case "menu":
      return canManageMenu(role)
    case "reports":
      return canViewReports(role)
    case "dashboard":
      return canViewDashboard(role)
    default:
      return true
  }
}

// What a role sees: its items, groups with at least one item, and the footer button. A Barista only works the bar
// display: nothing at all.
export function visibleMenu(role?: string): { entries: MenuEntry[]; footer: MenuLink | null } {
  if (isBaristaRole(role)) return { entries: [], footer: null }
  const entries = BACK_OFFICE_MENU.flatMap((entry): MenuEntry[] => {
    if (!isMenuGroup(entry)) return allowed(entry, role) ? [entry] : []
    const items = entry.items.filter((item) => allowed(item, role))
    return items.length > 0 ? [{ ...entry, items }] : []
  })
  return { entries, footer: allowed(OPEN_POS, role) ? OPEN_POS : null }
}

// The menu item for a page: the one whose address is the page's or the longest one above it
// (/inventory/stock-takes/7 → Stock takes, /devices/register → Till registration), with its group.
export function activeEntry(pathname: string): { group: MenuGroup | null; item: MenuLink } | null {
  let found: { group: MenuGroup | null; item: MenuLink } | null = null
  const consider = (item: MenuLink, group: MenuGroup | null) => {
    const matches = pathname === item.url || pathname.startsWith(`${item.url}/`)
    if (matches && (!found || item.url.length > found.item.url.length)) found = { group, item }
  }
  for (const entry of BACK_OFFICE_MENU) {
    if (isMenuGroup(entry)) entry.items.forEach((item) => consider(item, entry))
    else consider(entry, null)
  }
  return found
}

export interface Crumb {
  title: string
  // Set when the crumb leads somewhere: the item's own page, from a page below it.
  href?: string
}

// The breadcrumb for a page, from the same menu: [group ›] item, and `current` (the page's own name) on a page below
// the item (Stock › Inventory › Purchase Order; Reports › a report). A page outside the menu: `current` alone.
export function breadcrumbTrail(pathname: string, current?: string): Crumb[] {
  const found = activeEntry(pathname)
  if (!found) return current ? [{ title: current }] : []
  const below = current !== undefined && pathname !== found.item.url
  return [
    ...(found.group ? [{ title: found.group.title }] : []),
    below ? { title: found.item.title, href: found.item.url } : { title: found.item.title },
    ...(below ? [{ title: current }] : []),
  ]
}
