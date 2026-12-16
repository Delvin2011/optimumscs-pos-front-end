"use client"

import { type ReactNode, createContext, useCallback, useContext, useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Button } from "@/components/ui/button"
import { usePortalCall } from "@/components/portal/use-portal-call"
import { portalApiAddress, readXsrfToken } from "@/lib/api-fetch"
import { PORTAL_AUDIT, PORTAL_HOME, PORTAL_NAME } from "@/lib/portal"

export interface Operator {
  name: string
  email: string
  /** Where customers' addresses go (<slug>.<baseDomain>), for the new-customer form's preview. */
  baseDomain?: string
}

/** The signed-in operator from GET /portal/me, for the pages inside the frame. */
export const PortalOperatorContext = createContext<Operator | null>(null)

export function usePortalOperator(): Operator | null {
  return useContext(PortalOperatorContext)
}

type View = { kind: "loading" } | { kind: "signed-in"; operator: Operator; csrf: string } | { kind: "unreachable" }

const NAV = [
  { href: PORTAL_HOME, label: "Customers", current: (path: string) => path === PORTAL_HOME || path.startsWith(`${PORTAL_HOME}/customers`) },
  { href: PORTAL_AUDIT, label: "Audit log", current: (path: string) => path.startsWith(PORTAL_AUDIT) },
]

// T3-1, moved here by T3-3: the signed-in pages' frame. The operator from GET /api/portal/me (which also sets the
// XSRF-TOKEN cookie the pages' writes send back) and sign-out, a form POST with _csrf: the backend ends the session and
// redirects to Microsoft's sign-out, which a fetch can't follow. Signed out (401): the sign-in page; not an operator
// (403): the not-authorised page. The page itself renders only once the operator is known.
export function PortalShell({ children }: { children: ReactNode }) {
  const call = usePortalCall()
  const pathname = usePathname() ?? ""
  const [view, setView] = useState<View>({ kind: "loading" })

  const load = useCallback(async () => {
    setView({ kind: "loading" })
    try {
      const res = await call("/portal/me")
      if (!res) return
      if (!res.ok) throw new Error(`GET /portal/me: ${res.status}`)
      const operator = (await res.json()) as Operator
      setView({ kind: "signed-in", operator, csrf: readXsrfToken() ?? "" })
    } catch {
      setView({ kind: "unreachable" })
    }
  }, [call])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-4 border-b bg-background px-6 py-3">
        <div className="flex items-center gap-6">
          <span className="font-semibold">{PORTAL_NAME}</span>
          {view.kind === "signed-in" && (
            <nav className="flex gap-4 text-sm">
              {NAV.map((item) => {
                const current = item.current(pathname)
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={current ? "page" : undefined}
                    className={current ? "font-medium" : "text-muted-foreground hover:text-foreground"}
                  >
                    {item.label}
                  </Link>
                )
              })}
            </nav>
          )}
        </div>
        {view.kind === "signed-in" && (
          <div className="flex items-center gap-4">
            <span className="text-right text-sm">
              <span className="block font-medium">{view.operator.name}</span>
              <span className="block text-muted-foreground">{view.operator.email}</span>
            </span>
            <form method="post" action={portalApiAddress("/portal/logout")}>
              <input type="hidden" name="_csrf" value={view.csrf} />
              <Button type="submit" variant="outline" size="sm">
                Sign out
              </Button>
            </form>
          </div>
        )}
      </header>
      <main className="p-6">
        {view.kind === "loading" && <p className="text-sm text-muted-foreground">Loading…</p>}
        {view.kind === "signed-in" && <PortalOperatorContext.Provider value={view.operator}>{children}</PortalOperatorContext.Provider>}
        {view.kind === "unreachable" && (
          <div className="flex items-center gap-4">
            <p className="text-sm">Can&apos;t reach the portal right now.</p>
            <Button size="sm" onClick={() => void load()}>
              Retry
            </Button>
          </div>
        )}
      </main>
    </>
  )
}
