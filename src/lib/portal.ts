// T3-1: the vendor portal (the OptimumSCS operators' pages) and the customer app are one app; the address decides
// which one answers (src/middleware.ts). The portal's address is the one whose first label is "admin"
// (admin.pos.localhost, admin.pos.optimumscs.co.za): the backend reserves "admin" as a customer name, so no customer
// address can have it. This only decides what is shown; the backend refuses /api/portal/* without an operator session.

export const PORTAL_HOST_LABEL = "admin"

/** The portal's name, in its tab and on its pages. */
export const PORTAL_NAME = "OptimumSCS portal"

// The portal's pages (the backend's redirects name the last two: docs/2026-11-24-relative-api.md, section 14).
export const PORTAL_HOME = "/portal"
export const PORTAL_SIGN_IN = "/portal/sign-in"
export const PORTAL_NOT_AUTHORISED = "/portal/not-authorised"
// T3-3: the operator's pages (PORTAL_HOME is the customer list).
export const PORTAL_NEW_CUSTOMER = "/portal/customers/new"
export const PORTAL_AUDIT = "/portal/audit"

export function portalCustomerPage(slug: string): string {
  return `/portal/customers/${encodeURIComponent(slug)}`
}

// The backend's sign-in with Microsoft (Entra ID); ?fresh=true asks Microsoft for the account again.
export const PORTAL_SIGN_IN_API = "/portal/oauth2/authorization/entra"

/**
 * The address the browser used. Front Door sends the container's own address as Host (Container Apps routes by it)
 * and the browser's in X-Forwarded-Host, overwriting any value the client sent; Caddy sends the same in both. If a
 * proxy after Front Door appends another value, Front Door's is still the first.
 */
export function addressUsed(headers: Headers): string | null {
  return headers.get("x-forwarded-host")?.split(",")[0].trim() || headers.get("host")
}

/** The address (name, optional port) is the portal's. */
export function isPortalHost(host: string | null | undefined): boolean {
  if (!host) return false
  return host.split(":")[0].split(".")[0].toLowerCase() === PORTAL_HOST_LABEL
}

/** One of the portal's pages: /portal and below. */
export function isPortalPath(pathname: string): boolean {
  return pathname === "/portal" || pathname.startsWith("/portal/")
}
