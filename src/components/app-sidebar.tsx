"use client"

import * as React from "react"
import { Fuel } from "lucide-react"

import { NavMain } from "@/components/nav-main"
import { NavUser } from "@/components/nav-user"
import { TeamSwitcher } from "@/components/team-switcher"
import { useAuth } from "@/hooks/use-auth"
import { BRAND } from "@/lib/brand"
import { CustomerLogo } from "@/components/customer/customer-name"
import { useCustomerBranding } from "@/hooks/use-customer-branding"
import { fetchOpenExceptionCount } from "@/lib/sale-exceptions"
import { isAdminRole } from "@/lib/roles"
import { visibleMenu } from "@/lib/back-office-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar"

// T1-8: the customer's logo in the team icon's place, when it has one.
function SidebarLogo({ className }: { className?: string }) {
  return <CustomerLogo className={`${className ?? ""} object-contain`} />
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { user, authFetch } = useAuth()
  const branding = useCustomerBranding()
  const role = user?.role
  // O4: open REVIEW sale exceptions (GET /admin/sale-exceptions?size=1, totalItems), for admins, every minute.
  const [openExceptions, setOpenExceptions] = React.useState<number | null>(null)
  React.useEffect(() => {
    if (!isAdminRole(role)) return
    let active = true
    const load = () =>
      void fetchOpenExceptionCount(authFetch).then((count) => {
        if (active) setOpenExceptions(count)
      })
    load()
    const timer = window.setInterval(load, 60_000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [role, authFetch])
  const { entries, footer } = React.useMemo(() => visibleMenu(role), [role])

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        {/* T1-8: the customer's name. Remounted when it arrives: the switcher keeps its first team in state. */}
        <TeamSwitcher
          key={`${branding.name}|${branding.logoUrl ?? ""}`}
          teams={[{ name: branding.name, logo: branding.logoUrl ? SidebarLogo : Fuel, plan: BRAND.planLabel }]}
        />
      </SidebarHeader>
      <SidebarContent>
        <NavMain entries={entries} badges={{ "/sale-exceptions": openExceptions }} />
      </SidebarContent>
      <SidebarFooter>
        {footer && (
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild variant="outline" tooltip={footer.title}>
                <a href={footer.url}>
                  <footer.icon aria-hidden="true" />
                  <span>{footer.title}</span>
                </a>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        )}
        <NavUser />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
