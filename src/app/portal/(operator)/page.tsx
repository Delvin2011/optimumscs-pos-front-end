"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { usePortalCall } from "@/components/portal/use-portal-call"
import { PORTAL_NEW_CUSTOMER, portalCustomerPage } from "@/lib/portal"
import { CUSTOMERS_API, type CustomerSummary, customerAddressUrl, formatPortalTime, statusWords } from "@/lib/portal-customers"

type View = { kind: "loading" } | { kind: "loaded"; customers: CustomerSummary[] } | { kind: "unreachable" }

function schema(customer: CustomerSummary): string {
  if (!customer.schemaVersion) return "—"
  return customer.appSchemaVersion && customer.appSchemaVersion !== customer.schemaVersion
    ? `${customer.schemaVersion} (app: ${customer.appSchemaVersion})`
    : customer.schemaVersion
}

/** The open request (the worker has it), otherwise the last run's result. */
function lastResult(customer: CustomerSummary): { text: string; message: string | null } {
  const open = customer.openRequest
  if (open) return { text: `${open.kind} ${open.state}${open.stage ? ` (${open.stage})` : ""}`, message: null }
  const run = customer.lastRun
  if (run) return { text: `${run.action}: ${run.outcome}, ${formatPortalTime(run.at)}`, message: run.message }
  return { text: "—", message: null }
}

// T3-3: the portal's home: every customer (GET /portal/customers), loaded on opening and on Refresh; no polling of
// the whole list (a provisioning customer is followed on its own page).
export default function PortalHomePage() {
  const call = usePortalCall()
  const [view, setView] = useState<View>({ kind: "loading" })
  const [where, setWhere] = useState<{ protocol: string; port: string } | null>(null)

  const load = useCallback(async () => {
    setView({ kind: "loading" })
    try {
      const res = await call(CUSTOMERS_API)
      if (!res) return
      if (!res.ok) throw new Error(`GET ${CUSTOMERS_API}: ${res.status}`)
      setView({ kind: "loaded", customers: (await res.json()) as CustomerSummary[] })
    } catch {
      setView({ kind: "unreachable" })
    }
  }, [call])

  useEffect(() => {
    setWhere({ protocol: window.location.protocol, port: window.location.port })
    void load()
  }, [load])

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Customers</h1>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => void load()} disabled={view.kind === "loading"}>
            Refresh
          </Button>
          <Button asChild>
            <Link href={PORTAL_NEW_CUSTOMER}>New customer</Link>
          </Button>
        </div>
      </div>

      {view.kind === "loading" && <p className="text-sm text-muted-foreground">Loading…</p>}
      {view.kind === "unreachable" && (
        <div className="flex items-center gap-4">
          <p className="text-sm">Can&apos;t load the customers right now.</p>
          <Button size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      )}
      {view.kind === "loaded" && view.customers.length === 0 && <p className="text-sm text-muted-foreground">No customers yet.</p>}
      {view.kind === "loaded" && view.customers.length > 0 && (
        <div className="rounded-md border bg-background">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Address</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Schema</TableHead>
                <TableHead>Last request or update</TableHead>
                <TableHead>Checklist</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {view.customers.map((customer) => {
                const result = lastResult(customer)
                return (
                  <TableRow key={customer.slug}>
                    <TableCell>
                      <Link href={portalCustomerPage(customer.slug)} className="font-medium underline-offset-4 hover:underline">
                        {customer.name}
                      </Link>
                      <span className="block font-mono text-xs text-muted-foreground">{customer.slug}</span>
                    </TableCell>
                    <TableCell>
                      {where ? (
                        <a href={customerAddressUrl(customer.address, where)} target="_blank" rel="noreferrer" className="font-mono text-xs underline-offset-4 hover:underline">
                          {customer.address}
                        </a>
                      ) : (
                        <span className="font-mono text-xs">{customer.address}</span>
                      )}
                    </TableCell>
                    <TableCell>{statusWords(customer.status)}</TableCell>
                    <TableCell className="font-mono text-xs">{schema(customer)}</TableCell>
                    <TableCell className="text-xs">
                      {result.text}
                      {result.message && <span className="block text-muted-foreground">{result.message}</span>}
                    </TableCell>
                    <TableCell>{customer.checklist ? `${customer.checklist.done} of ${customer.checklist.total}` : "—"}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  )
}
