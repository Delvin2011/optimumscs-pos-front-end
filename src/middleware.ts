import { NextResponse, type NextRequest } from "next/server"
import { API_PREFIX } from "@/lib/api-url"
import { addressUsed, isPortalHost, isPortalPath } from "@/lib/portal"

// T3-1: which app answers at this address (src/lib/portal.ts).
// - The portal's address: its pages (/ goes to /portal), the built files and the icon; under `npm run dev` also /api
//   (Caddy and Front Door send /api/* to the backend before it reaches this app). Everything else, the customer
//   screens and the service worker (/sw.js) included, is a plain 404.
// - A customer's address: everything as before, except the portal's pages, which are a plain 404.
// The address is the one the browser used: X-Forwarded-Host from Front Door (production), else Host (src/lib/portal.ts).

const PORTAL_ALSO_SERVES = ["/_next/", `${API_PREFIX}/`]

// AZ-3: in Azure, only our Front Door may reach this app. When POS_FRONT_DOOR_ID (the Front Door profile's id, read
// from the container's environment on each request, never built in) is set, a request without exactly that id in
// X-Azure-FDID is a plain 404, as the backend does (AZ-1). Two ids sent arrive joined ("a, b") and don't match.
// The health-check path (Dockerfile HEALTHCHECK) is always answered. Empty or unset: no check (local stack, npm run dev).
const HEALTH_CHECK_PATH = "/pos/login"

function fromOurFrontDoor(request: NextRequest): boolean {
  const id = process.env.POS_FRONT_DOOR_ID?.trim().toLowerCase()
  if (!id || request.nextUrl.pathname === HEALTH_CHECK_PATH) return true
  return request.headers.get("x-azure-fdid")?.trim().toLowerCase() === id
}

// A path on the address the browser used. The standalone server's request URL names its own host (localhost), not
// that address, and Next needs an absolute redirect: so the address the browser used, and the scheme the gateway saw.
function onAddressUsed(request: NextRequest, path: string): URL {
  const scheme = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() || request.nextUrl.protocol.replace(":", "")
  return new URL(path, `${scheme}://${addressUsed(request.headers)}`)
}

function notFound() {
  return new NextResponse(null, { status: 404 })
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (!fromOurFrontDoor(request)) return notFound()
  if (!isPortalHost(addressUsed(request.headers))) {
    return isPortalPath(pathname) ? notFound() : NextResponse.next()
  }
  if (pathname === "/") return NextResponse.redirect(onAddressUsed(request, "/portal"))
  if (isPortalPath(pathname) || pathname === "/icon.svg" || PORTAL_ALSO_SERVES.some((prefix) => pathname.startsWith(prefix))) {
    return NextResponse.next()
  }
  return notFound()
}
