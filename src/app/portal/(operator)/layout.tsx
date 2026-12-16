import type { ReactNode } from "react"
import { PortalShell } from "@/components/portal/portal-shell"

// T3-3: the operator's pages (customers, a customer, the audit log), each inside the signed-in frame. The sign-in and
// not-authorised pages are outside this group.
export default function OperatorLayout({ children }: { children: ReactNode }) {
  return <PortalShell>{children}</PortalShell>
}
