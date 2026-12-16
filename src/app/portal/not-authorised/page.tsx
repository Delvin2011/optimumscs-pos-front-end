import { PortalPanel } from "@/components/portal/portal-panel"
import { Button } from "@/components/ui/button"
import { portalApiAddress } from "@/lib/api-fetch"
import { PORTAL_SIGN_IN_API } from "@/lib/portal"

// T3-1: where the backend sends a sign-in it refused (an account without the Operator role) or one that failed. The
// link asks Microsoft for the account again (?fresh=true), so another account can be chosen.
export default function PortalNotAuthorisedPage() {
  return (
    <PortalPanel
      title="Not authorised"
      description="This Microsoft account can't use the portal, or the sign-in didn't finish. An OptimumSCS administrator can give your account the Operator role."
    >
      <Button asChild variant="outline" className="w-full">
        <a href={portalApiAddress(`${PORTAL_SIGN_IN_API}?fresh=true`)}>Sign in with another account</a>
      </Button>
    </PortalPanel>
  )
}
