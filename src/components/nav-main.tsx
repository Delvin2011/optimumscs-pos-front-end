"use client"

import { usePathname } from "next/navigation"
import { ChevronRight } from "lucide-react"

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarSeparator,
} from "@/components/ui/sidebar"
import { useCustomerBranding } from "@/hooks/use-customer-branding"
import { activeEntry, isMenuGroup, type MenuEntry, type MenuLink } from "@/lib/back-office-menu"

// The current page's item: the sidebar's highlight plus a left accent.
const ACTIVE_ACCENT = "data-[active=true]:shadow-[inset_2px_0_0_hsl(var(--sidebar-primary))]"

export function NavMain({
  entries,
  badges = {},
}: {
  entries: MenuEntry[]
  // O4: a count shown after an item's title, by its address (e.g. open sale exceptions); hidden when 0 or unknown.
  badges?: Record<string, number | null | undefined>
}) {
  const { name } = useCustomerBranding()
  const current = activeEntry(usePathname() ?? "")
  const above = entries.filter((entry) => !(isMenuGroup(entry) && entry.belowDivider))
  const below = entries.filter((entry) => isMenuGroup(entry) && entry.belowDivider)

  const renderEntry = (entry: MenuEntry) => {
    if (!isMenuGroup(entry)) {
      const isActive = current?.item.url === entry.url
      return (
        <SidebarMenuItem key={entry.url}>
          <SidebarMenuButton asChild tooltip={entry.title} isActive={isActive} className={ACTIVE_ACCENT}>
            <a href={entry.url} aria-current={isActive ? "page" : undefined}>
              <entry.icon aria-hidden="true" />
              <span>{entry.title}</span>
            </a>
          </SidebarMenuButton>
        </SidebarMenuItem>
      )
    }
    return (
      <Collapsible key={entry.title} asChild defaultOpen={current?.group?.title === entry.title} className="group/collapsible">
        <SidebarMenuItem>
          <CollapsibleTrigger asChild>
            <SidebarMenuButton tooltip={entry.title}>
              <entry.icon aria-hidden="true" />
              <span>{entry.title}</span>
              <ChevronRight aria-hidden="true" className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
            </SidebarMenuButton>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <SidebarMenuSub>
              {entry.items.map((item) => (
                <SubItem key={item.url} item={item} isActive={current?.item.url === item.url} badge={badges[item.url]} />
              ))}
            </SidebarMenuSub>
          </CollapsibleContent>
        </SidebarMenuItem>
      </Collapsible>
    )
  }

  return (
    <>
      <SidebarGroup>
        <SidebarGroupLabel>{name}</SidebarGroupLabel>
        <SidebarMenu>{above.map(renderEntry)}</SidebarMenu>
      </SidebarGroup>
      {below.length > 0 && (
        <>
          <SidebarSeparator />
          <SidebarGroup>
            <SidebarMenu>{below.map(renderEntry)}</SidebarMenu>
          </SidebarGroup>
        </>
      )}
    </>
  )
}

function SubItem({ item, isActive, badge }: { item: MenuLink; isActive: boolean; badge?: number | null }) {
  return (
    <SidebarMenuSubItem>
      <SidebarMenuSubButton asChild isActive={isActive} className={ACTIVE_ACCENT}>
        <a href={item.url} aria-current={isActive ? "page" : undefined}>
          {/* Smaller and muted, so the groups stay prominent. */}
          <item.icon aria-hidden="true" className="!size-3.5 !text-sidebar-foreground/60" />
          <span>{item.title}</span>
          {typeof badge === "number" && badge > 0 && (
            <span
              aria-label={`${badge} open`}
              className="ml-auto rounded-full bg-rose-500 px-1.5 text-[10px] font-bold leading-4 text-white"
            >
              {badge}
            </span>
          )}
        </a>
      </SidebarMenuSubButton>
    </SidebarMenuSubItem>
  )
}
