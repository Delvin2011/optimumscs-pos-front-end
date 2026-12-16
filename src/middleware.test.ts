// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { middleware } from "@/middleware"
import { isPortalHost } from "@/lib/portal"

function at(host: string, path: string) {
  return middleware(new NextRequest(`https://${host}${path}`, { headers: { host } }))
}

// NextResponse.next() marks the request as passed on; a 404 or a redirect is answered here.
const passedOn = (response: Response) => response.headers.get("x-middleware-next") === "1"

describe("the portal's address", () => {
  it("is the one whose first label is admin, whatever the case or port", () => {
    expect(isPortalHost("admin.pos.localhost")).toBe(true)
    expect(isPortalHost("ADMIN.pos.optimumscs.co.za")).toBe(true)
    expect(isPortalHost("admin.pos.localhost:3200")).toBe(true)
    expect(isPortalHost("demo.pos.localhost")).toBe(false)
    expect(isPortalHost("admins.pos.localhost")).toBe(false)
    expect(isPortalHost("demo.admin.pos.localhost")).toBe(false)
    expect(isPortalHost("127.0.0.1:3200")).toBe(false)
    expect(isPortalHost(null)).toBe(false)
  })

  it("sends / to /portal on the address the browser used, not the server's own", () => {
    const behindGateway = new NextRequest("http://localhost:3000/", {
      headers: { host: "admin.pos.localhost", "x-forwarded-proto": "https" },
    })
    const response = middleware(behindGateway)
    expect(response.status).toBe(307)
    expect(response.headers.get("location")).toBe("https://admin.pos.localhost/portal")

    const direct = middleware(new NextRequest("http://localhost:3200/", { headers: { host: "admin.pos.localhost:3200" } }))
    expect(direct.headers.get("location")).toBe("http://admin.pos.localhost:3200/portal")
  })

  it.each([
    "/portal",
    "/portal/sign-in",
    "/portal/not-authorised",
    "/portal/customers/new",
    "/portal/customers/acme",
    "/portal/audit",
    "/_next/static/chunks/main.js",
    "/icon.svg",
    "/api/portal/me",
    "/api/portal/customers",
  ])(
    "serves %s",
    (path) => {
      expect(passedOn(at("admin.pos.localhost", path))).toBe(true)
    },
  )

  it.each(["/pos", "/pos/login", "/login", "/dashboard", "/board", "/invite", "/sw.js", "/portals", "/api"])(
    "answers %s with a plain 404",
    async (path) => {
      const response = at("admin.pos.localhost", path)
      expect(response.status).toBe(404)
      expect(await response.text()).toBe("")
    },
  )
})

describe("behind Front Door (Host is the container's address, X-Forwarded-Host the browser's)", () => {
  const CONTAINER = "pos-frontend.kindhill-1a2b3c4d.southafricanorth.azurecontainerapps.io"
  const via = (forwardedHost: string, path: string) =>
    middleware(
      new NextRequest(`http://localhost:3000${path}`, {
        headers: { host: CONTAINER, "x-forwarded-host": forwardedHost, "x-forwarded-proto": "https" },
      }),
    )

  it("serves the portal at admin.pos.optimumscs.co.za and sends / to /portal there", () => {
    expect(passedOn(via("admin.pos.optimumscs.co.za", "/portal"))).toBe(true)
    const response = via("admin.pos.optimumscs.co.za", "/")
    expect(response.status).toBe(307)
    expect(response.headers.get("location")).toBe("https://admin.pos.optimumscs.co.za/portal")
    expect(via("admin.pos.optimumscs.co.za", "/pos/login").status).toBe(404)
  })

  it("serves the customer app at a customer's address, and not the portal", () => {
    expect(passedOn(via("demo.pos.optimumscs.co.za", "/"))).toBe(true)
    expect(via("demo.pos.optimumscs.co.za", "/portal").status).toBe(404)
  })

  // Front Door overwrites a client's X-Forwarded-Host; a second value can only come from a proxy after it.
  it("takes the first of two values (Front Door's)", () => {
    expect(passedOn(via("admin.pos.optimumscs.co.za, demo.pos.optimumscs.co.za", "/portal"))).toBe(true)
    expect(via("demo.pos.optimumscs.co.za, admin.pos.optimumscs.co.za", "/portal").status).toBe(404)
  })

  it("uses Host when X-Forwarded-Host is empty", () => {
    expect(via("", "/portal").status).toBe(404)
  })

  // Front Door's probe: the container's own Host, perhaps no X-Forwarded-Host, no X-Azure-FDID.
  it("answers the frontend probe's /pos/login", () => {
    vi.stubEnv("POS_FRONT_DOOR_ID", "0f8e6a1c-2b3d-4e5f-8a9b-0c1d2e3f4a5b")
    expect(passedOn(middleware(new NextRequest(`https://${CONTAINER}/pos/login`, { headers: { host: CONTAINER } })))).toBe(true)
    vi.unstubAllEnvs()
  })
})

describe("a customer's address", () => {
  it.each([
    "/portal",
    "/portal/",
    "/portal/sign-in",
    "/portal/not-authorised",
    "/portal/customers/new",
    "/portal/customers/acme",
    "/portal/audit",
  ])("answers %s with a plain 404", async (path) => {
    const response = at("demo.pos.localhost", path)
    expect(response.status).toBe(404)
    expect(await response.text()).toBe("")
  })

  it.each(["/", "/pos", "/login", "/board", "/sw.js", "/portals", "/api/health"])("serves %s as before", (path) => {
    expect(passedOn(at("demo.pos.localhost", path))).toBe(true)
  })
})

describe("Front Door only (POS_FRONT_DOOR_ID)", () => {
  const ID = "0f8e6a1c-2b3d-4e5f-8a9b-0c1d2e3f4a5b"
  const via = (host: string, path: string, fdid?: string) =>
    middleware(
      new NextRequest(`https://${host}${path}`, { headers: { host, ...(fdid === undefined ? {} : { "x-azure-fdid": fdid }) } }),
    )

  afterEach(() => vi.unstubAllEnvs())

  it.each(["demo.pos.localhost", "admin.pos.localhost"])("passes a request with the right id on (%s)", (host) => {
    vi.stubEnv("POS_FRONT_DOOR_ID", ID)
    expect(passedOn(via(host, host.startsWith("admin") ? "/portal" : "/pos", ID))).toBe(true)
    expect(passedOn(via(host, "/_next/static/chunks/main.js", ID.toUpperCase()))).toBe(true)
  })

  it.each([
    ["no id", undefined],
    ["a wrong id", "11111111-2222-3333-4444-555555555555"],
    ["an empty id", ""],
    ["the id twice", `${ID}, ${ID}`],
  ])("answers a request with %s with a plain 404", async (_, fdid) => {
    vi.stubEnv("POS_FRONT_DOOR_ID", ID)
    for (const path of ["/", "/pos", "/_next/static/chunks/main.js", "/sw.js", "/portal"]) {
      for (const host of ["demo.pos.localhost", "admin.pos.localhost"]) {
        const response = via(host, path, fdid)
        expect(response.status).toBe(404)
        expect(await response.text()).toBe("")
      }
    }
  })

  it("always answers the health-check path", () => {
    vi.stubEnv("POS_FRONT_DOOR_ID", ID)
    const healthCheck = new NextRequest("http://127.0.0.1:3000/pos/login", { headers: { host: "127.0.0.1:3000" } })
    expect(passedOn(middleware(healthCheck))).toBe(true)
    expect(passedOn(via("demo.pos.localhost", "/pos/login", "wrong"))).toBe(true)
  })

  it.each(["", "   "])("does no check when the setting is empty (%j)", (value) => {
    vi.stubEnv("POS_FRONT_DOOR_ID", value)
    expect(passedOn(via("demo.pos.localhost", "/pos"))).toBe(true)
    expect(passedOn(via("admin.pos.localhost", "/portal", "wrong"))).toBe(true)
  })
})
