"use client"

import { Fragment } from "react"
import { usePathname } from "next/navigation"
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { breadcrumbTrail } from "@/lib/back-office-menu"

// The back office's breadcrumb, named from the sidebar's menu (lib/back-office-menu). `current`: the page's own name,
// shown after the menu item on a page below it. Plain parent names are hidden on small screens, as before; links stay.
export function BackOfficeBreadcrumb({ current }: { current?: string }) {
  const trail = breadcrumbTrail(usePathname() ?? "", current)
  return (
    <Breadcrumb>
      <BreadcrumbList>
        {trail.map((crumb, index) => {
          const last = index === trail.length - 1
          const hiddenOnMobile = !last && !crumb.href
          return (
            <Fragment key={`${index}-${crumb.title}`}>
              <BreadcrumbItem className={hiddenOnMobile ? "hidden md:block" : undefined}>
                {last ? (
                  <BreadcrumbPage>{crumb.title}</BreadcrumbPage>
                ) : crumb.href ? (
                  <BreadcrumbLink href={crumb.href}>{crumb.title}</BreadcrumbLink>
                ) : (
                  crumb.title
                )}
              </BreadcrumbItem>
              {!last && <BreadcrumbSeparator className={hiddenOnMobile ? "hidden md:block" : undefined} />}
            </Fragment>
          )
        })}
      </BreadcrumbList>
    </Breadcrumb>
  )
}
