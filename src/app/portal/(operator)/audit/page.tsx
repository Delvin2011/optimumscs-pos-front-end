"use client"

import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { RefusalText } from "@/components/portal/refusal-text"
import { usePortalCall } from "@/components/portal/use-portal-call"
import { readApiError } from "@/lib/api-error"
import { AUDIT_API, type AuditPage, formatPortalTime } from "@/lib/portal-customers"

const PAGE_SIZE = 50

type View =
  | { kind: "loading" }
  | { kind: "loaded"; page: AuditPage }
  | { kind: "refused"; code: string | null }
  | { kind: "unreachable" }

// T3-3: the operators' audit log (GET /portal/audit?page=&size=, the backend's docs/2026-11-30-operator-sign-in.md,
// section 6): newest first, PAGE_SIZE rows a page, Newer and Older by the answer's hasMore. Each row: time, operator,
// action, target, result, and the reason code or the operator's own words (detail). Loaded on opening, on paging and
// on Refresh.
export default function AuditLogPage() {
  const call = usePortalCall()
  const [page, setPage] = useState(0)
  const [view, setView] = useState<View>({ kind: "loading" })

  const load = useCallback(
    async (number: number) => {
      setView({ kind: "loading" })
      try {
        const res = await call(`${AUDIT_API}?page=${number}&size=${PAGE_SIZE}`)
        if (!res) return
        if (res.ok) return setView({ kind: "loaded", page: (await res.json()) as AuditPage })
        if (res.status >= 500) throw new Error(`GET audit: ${res.status}`)
        setView({ kind: "refused", code: (await readApiError(res)).code })
      } catch {
        setView({ kind: "unreachable" })
      }
    },
    [call],
  )

  useEffect(() => {
    void load(page)
  }, [load, page])

  const hasMore = view.kind === "loaded" && view.page.hasMore

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
          <p className="text-sm text-muted-foreground">Every sign-in and every change made in the portal, newest first.</p>
        </div>
        <Button variant="outline" onClick={() => void load(page)} disabled={view.kind === "loading"}>
          Refresh
        </Button>
      </div>

      {view.kind === "loading" && <p className="text-sm text-muted-foreground">Loading…</p>}
      {view.kind === "refused" && <RefusalText code={view.code} />}
      {view.kind === "unreachable" && (
        <div className="flex items-center gap-4">
          <p className="text-sm">Can&apos;t load the audit log right now.</p>
          <Button size="sm" onClick={() => void load(page)}>
            Retry
          </Button>
        </div>
      )}
      {view.kind === "loaded" && view.page.items.length === 0 && <p className="text-sm text-muted-foreground">Nothing recorded on this page.</p>}
      {view.kind === "loaded" && view.page.items.length > 0 && (
        <div className="rounded-md border bg-background">
          <Table aria-label="Audit log">
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Operator</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Target</TableHead>
                <TableHead>Result</TableHead>
                <TableHead>Reason or detail</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {view.page.items.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="whitespace-nowrap text-xs">{formatPortalTime(entry.occurredAt)}</TableCell>
                  <TableCell>
                    {entry.operatorName ?? entry.operatorEmail ?? "—"}
                    {entry.operatorName && entry.operatorEmail && <span className="block text-xs text-muted-foreground">{entry.operatorEmail}</span>}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{entry.action}</TableCell>
                  <TableCell className="font-mono text-xs">{entry.target ?? "—"}</TableCell>
                  <TableCell>{entry.result}</TableCell>
                  <TableCell className="text-xs">
                    {entry.reason && <span className="block font-mono">{entry.reason}</span>}
                    {entry.detail && <span className="block">{entry.detail}</span>}
                    {!entry.reason && !entry.detail && "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="flex items-center justify-between gap-4">
        <Button variant="outline" size="sm" onClick={() => setPage((p) => p - 1)} disabled={page === 0 || view.kind === "loading"}>
          Newer
        </Button>
        <span className="text-sm text-muted-foreground">Page {page + 1}</span>
        <Button variant="outline" size="sm" onClick={() => setPage((p) => p + 1)} disabled={!hasMore}>
          Older
        </Button>
      </div>
    </section>
  )
}
