import type { Metadata } from "next"
import type { ReactNode } from "react"
import { PORTAL_NAME } from "@/lib/portal"

// T3-1: the vendor portal's pages, shown only at the portal's address (src/middleware.ts). No customer branding, no
// offline support, no service worker.
export const metadata: Metadata = {
  title: PORTAL_NAME,
  description: "For OptimumSCS operators",
  robots: { index: false, follow: false },
}

export default function PortalLayout({ children }: { children: ReactNode }) {
  return <div className="min-h-svh bg-muted">{children}</div>
}
