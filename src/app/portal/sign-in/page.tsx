"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { PortalPanel } from "@/components/portal/portal-panel"
import { Button } from "@/components/ui/button"
import { apiFetch, portalApiAddress } from "@/lib/api-fetch"
import { PORTAL_HOME, PORTAL_SIGN_IN_API } from "@/lib/portal"

// T3-1: the portal's sign-in. Also where sign-out returns (from Microsoft's sign-out). An operator still signed in
// goes straight on to the portal.
export default function PortalSignInPage() {
  const router = useRouter()
  useEffect(() => {
    apiFetch("/portal/me", { cache: "no-store" })
      .then((res) => {
        if (res.ok) router.replace(PORTAL_HOME)
      })
      .catch(() => undefined)
  }, [router])

  return (
    <PortalPanel title="Sign in" description="For OptimumSCS operators, with your Microsoft work account.">
      <Button asChild className="w-full">
        <a href={portalApiAddress(PORTAL_SIGN_IN_API)}>Sign in with Microsoft</a>
      </Button>
    </PortalPanel>
  )
}
