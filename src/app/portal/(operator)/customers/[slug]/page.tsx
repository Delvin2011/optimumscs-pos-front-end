"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { Check, Circle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { type ActionProblem, type ActionSpec, ActionDialog } from "@/components/portal/action-dialog"
import { FirstAdminLinkDialog } from "@/components/portal/first-admin-link-dialog"
import { RefusalText } from "@/components/portal/refusal-text"
import { postJson, usePortalCall } from "@/components/portal/use-portal-call"
import { detailString, readApiError } from "@/lib/api-error"
import { PORTAL_HOME } from "@/lib/portal"
import {
  ARCHIVED,
  type CustomerAction,
  type CustomerDetail,
  type CustomerSummary,
  type FirstAdminInvite,
  POLL_LIMIT_MS,
  POLL_MS,
  SUSPENDED,
  checklistWords,
  customerAddressUrl,
  customerApi,
  failedProvision,
  formatPortalTime,
  isBeingProvisioned,
  statusWords,
} from "@/lib/portal-customers"

type View =
  | { kind: "loading" }
  | { kind: "loaded"; detail: CustomerDetail; checkedAt: number; refreshFailed: boolean }
  | { kind: "refused"; code: string | null }
  | { kind: "unreachable" }

const heading = "text-lg font-semibold leading-none tracking-tight"

// ---------- Actions (each confirmed; the backend decides whether it is allowed) ----------

const BUTTON: Record<CustomerAction, string> = {
  retry: "Retry",
  suspend: "Suspend",
  reactivate: "Reactivate",
  "update-database": "Run database update",
  "first-admin-invite": "First admin's link",
  archive: "Archive",
}

const DONE: Record<Exclude<CustomerAction, "first-admin-invite">, string> = {
  retry: "Provisioning queued again.",
  suspend: "Suspended.",
  reactivate: "Reactivated.",
  "update-database": "Database update queued for the provisioning worker.",
  archive: "Archived.",
}

/** Which buttons show: none once archived; Retry after a failed provisioning; Suspend or Reactivate. */
function actionsFor(detail: CustomerDetail): CustomerAction[] {
  const { status } = detail.customer
  if (status === ARCHIVED) return []
  return [
    ...(failedProvision(detail) ? (["retry"] as const) : []),
    status === SUSPENDED ? "reactivate" : "suspend",
    "update-database",
    "first-admin-invite",
    "archive",
  ]
}

function actionSpec(action: CustomerAction, customer: CustomerSummary): ActionSpec {
  switch (action) {
    case "retry":
      return { title: `Retry provisioning ${customer.name}?`, description: "Every stage runs again; the ones already done change nothing.", confirmLabel: "Retry" }
    case "suspend":
      return {
        title: `Suspend ${customer.name}?`,
        description: "Its staff and tills can't use the POS until it is reactivated. Its data is kept.",
        confirmLabel: "Suspend",
        reason: true,
        destructive: true,
      }
    case "reactivate":
      return { title: `Reactivate ${customer.name}?`, description: "Its staff and tills can use the POS again.", confirmLabel: "Reactivate" }
    case "update-database":
      return {
        title: `Run a database update for ${customer.name}?`,
        description: "The provisioning worker brings its database up to the app's schema version.",
        confirmLabel: "Run update",
      }
    case "first-admin-invite":
      return {
        title: `Get the first admin's link for ${customer.name}?`,
        description: "A new link replaces any earlier one, which stops working. It is shown once.",
        confirmLabel: "Get the link",
      }
    case "archive":
      return {
        title: `Archive ${customer.name}?`,
        description: "Its address stops working and its database connections are closed. Its data is kept. The portal can't undo this.",
        confirmLabel: "Archive",
        reason: true,
        typeToConfirm: customer.slug,
        destructive: true,
      }
  }
}

type Pending = { action: CustomerAction; busy: boolean; problem: ActionProblem | null }

// T3-3: one customer (GET /portal/customers/{slug}): status, address, schema version, the onboarding checklist, the
// provisioning requests and runs (newest first, as the backend sends them). While the worker provisions it
// (PROVISIONING with an open request) this customer alone is asked again every POLL_MS, each time after the last
// answer; it stops when the customer is ACTIVE (or any status but PROVISIONING), when its request has ended (FAILED),
// when the operator leaves the page, or after POLL_LIMIT_MS (Refresh starts it again). The actions: each confirmed in
// one dialog, its refusal in words there; after one the page is read again (a retry starts the polling again). The
// first admin's link is held in this page's state only while its dialog is open.
export default function CustomerPage() {
  const call = usePortalCall()
  const { slug } = useParams<{ slug: string }>()
  const [view, setView] = useState<View>({ kind: "loading" })
  const [stalled, setStalled] = useState(false)
  const [pending, setPending] = useState<Pending | null>(null)
  const [invite, setInvite] = useState<FirstAdminInvite | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [where, setWhere] = useState<{ protocol: string; port: string } | null>(null)
  const pollingSince = useRef<number | null>(null)

  // quiet: a poll, which keeps the page as it is when it fails.
  const load = useCallback(
    async (quiet: boolean) => {
      if (!quiet) setView({ kind: "loading" })
      try {
        const res = await call(customerApi(slug))
        if (!res) return
        if (res.ok) {
          const detail = (await res.json()) as CustomerDetail
          return setView({ kind: "loaded", detail, checkedAt: Date.now(), refreshFailed: false })
        }
        if (res.status >= 500) throw new Error(`GET customer: ${res.status}`)
        const { code } = await readApiError(res)
        setView({ kind: "refused", code })
      } catch {
        setView((current) =>
          quiet && current.kind === "loaded" ? { ...current, checkedAt: Date.now(), refreshFailed: true } : { kind: "unreachable" },
        )
      }
    },
    [call, slug],
  )

  const refresh = useCallback(
    (quiet = false) => {
      pollingSince.current = null
      setStalled(false)
      void load(quiet)
    },
    [load],
  )

  useEffect(() => {
    setWhere({ protocol: window.location.protocol, port: window.location.port })
    void load(false)
  }, [load])

  const polling = view.kind === "loaded" && isBeingProvisioned(view.detail.customer) && !stalled
  const checkedAt = view.kind === "loaded" ? view.checkedAt : 0

  useEffect(() => {
    if (!polling) {
      pollingSince.current = null
      return
    }
    pollingSince.current ??= checkedAt
    if (checkedAt - pollingSince.current >= POLL_LIMIT_MS) {
      setStalled(true)
      return
    }
    const timer = setTimeout(() => void load(true), POLL_MS)
    return () => clearTimeout(timer)
  }, [polling, checkedAt, load])

  if (view.kind === "loading") return <p className="text-sm text-muted-foreground">Loading…</p>
  if (view.kind === "refused")
    return (
      <div className="space-y-4">
        <RefusalText code={view.code} />
        <Link href={PORTAL_HOME} className="text-sm underline-offset-4 hover:underline">
          Back to the customers
        </Link>
      </div>
    )
  if (view.kind === "unreachable")
    return (
      <div className="flex items-center gap-4">
        <p className="text-sm">Can&apos;t load this customer right now.</p>
        <Button size="sm" onClick={() => refresh()}>
          Retry
        </Button>
      </div>
    )

  const { customer, checklist, requests, runs } = view.detail
  const open = customer.openRequest
  const failed = failedProvision(view.detail)

  // One action, once confirmed. Never repeated by itself: a refusal (RECENT_SIGN_IN_REQUIRED included) stays in the
  // dialog until the operator acts.
  const confirmAction = async (reason: string) => {
    if (!pending) return
    const { action } = pending
    setPending({ action, busy: true, problem: null })
    try {
      const res = await call(customerApi(slug, action), postJson(actionSpec(action, customer).reason ? { reason } : undefined))
      if (!res) return setPending(null)
      if (res.ok) {
        setPending(null)
        if (action === "first-admin-invite") {
          setInvite((await res.json()) as FirstAdminInvite)
          setDone(null)
        } else {
          setDone(DONE[action])
        }
        return refresh(true)
      }
      const error = await readApiError(res)
      setPending({ action, busy: false, problem: { code: error.code, signInUrl: detailString(error.details, "signInUrl") } })
    } catch {
      setPending({ action, busy: false, problem: { unreachable: true } })
    }
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link href={PORTAL_HOME} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
            Customers
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">{customer.name}</h1>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Status</dt>
            <dd data-testid="customer-status">{statusWords(customer.status)}</dd>
            <dt className="text-muted-foreground">Address</dt>
            <dd className="font-mono text-xs">
              {where ? (
                <a href={customerAddressUrl(customer.address, where)} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">
                  {customer.address}
                </a>
              ) : (
                customer.address
              )}
            </dd>
            <dt className="text-muted-foreground">Schema version</dt>
            <dd className="font-mono text-xs">
              {customer.schemaVersion ?? "—"}
              {customer.appSchemaVersion && customer.appSchemaVersion !== customer.schemaVersion && ` (app: ${customer.appSchemaVersion})`}
            </dd>
          </dl>
        </div>
        <Button variant="outline" onClick={() => refresh()}>
          Refresh
        </Button>
      </div>

      {actionsFor(view.detail).length > 0 && (
        <div role="group" className="flex flex-wrap gap-2" aria-label="Actions">
          {actionsFor(view.detail).map((action) => (
            <Button
              key={action}
              variant={action === "archive" || action === "suspend" ? "destructive" : "outline"}
              size="sm"
              onClick={() => {
                setDone(null)
                setPending({ action, busy: false, problem: null })
              }}
            >
              {BUTTON[action]}
            </Button>
          ))}
        </div>
      )}
      {done && (
        <p aria-live="polite" className="text-sm">
          {done} It is in the audit log.
        </p>
      )}

      {polling && open && (
        <p role="status" className="rounded-md border bg-background p-3 text-sm">
          Being set up: {open.kind} {open.state}
          {open.stage && ` (${open.stage})`}. This page checks again every {POLL_MS / 1000} seconds.
        </p>
      )}
      {stalled && (
        <p role="status" className="rounded-md border bg-background p-3 text-sm">
          Still provisioning after {POLL_LIMIT_MS / 60_000} minutes, so this page has stopped checking. The provisioning worker may be stopped. Refresh to check again.
        </p>
      )}
      {failed && (
        <p role="alert" className="rounded-md border border-destructive bg-background p-3 text-sm text-destructive">
          Provisioning failed{failed.stage && ` at ${failed.stage}`}: {failed.message ?? "no message"}. Fix the cause, then retry.
        </p>
      )}
      {view.refreshFailed && <p className="text-sm text-muted-foreground">Couldn&apos;t check again just now; showing the last answer.</p>}

      <Card>
        <CardHeader>
          <h2 className={heading}>Onboarding checklist</h2>
          <CardDescription>
            {checklist.done} of {checklist.total} done. Counts can be up to a minute old.
            {!checklist.countsRead && " The counts couldn't be read just now."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-1 text-sm">
            {checklist.items.map((item) => (
              <li key={item.key} className="flex items-center gap-2" data-done={item.done}>
                {item.done ? <Check className="h-4 w-4 text-emerald-600" aria-label="Done" /> : <Circle className="h-4 w-4 text-muted-foreground" aria-label="Not done" />}
                <span>{checklistWords(item.key)}</span>
                {item.count !== null && <span className="text-muted-foreground">({item.count})</span>}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <h2 className={heading}>Provisioning requests</h2>
        </CardHeader>
        <CardContent>
          {requests.length === 0 ? (
            <p className="text-sm text-muted-foreground">None.</p>
          ) : (
            <Table aria-label="Provisioning requests">
              <TableHeader>
                <TableRow>
                  <TableHead>Request</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead>By</TableHead>
                  <TableHead>Requested</TableHead>
                  <TableHead>Finished</TableHead>
                  <TableHead>Attempts</TableHead>
                  <TableHead>Message</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {requests.map((request) => (
                  <TableRow key={request.id}>
                    <TableCell className="font-mono text-xs">
                      {request.kind} #{request.id}
                    </TableCell>
                    <TableCell>{request.state}</TableCell>
                    <TableCell>{request.stage ?? "—"}</TableCell>
                    <TableCell>{request.requestedBy ?? "—"}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs">{formatPortalTime(request.requestedAt)}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs">{formatPortalTime(request.finishedAt)}</TableCell>
                    <TableCell>{request.attempts}</TableCell>
                    <TableCell className="text-xs">{request.message ?? ""}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <h2 className={heading}>Runs</h2>
        </CardHeader>
        <CardContent>
          {runs.length === 0 ? (
            <p className="text-sm text-muted-foreground">None.</p>
          ) : (
            <Table aria-label="Runs">
              <TableHeader>
                <TableRow>
                  <TableHead>Stage</TableHead>
                  <TableHead>Result</TableHead>
                  <TableHead>Started</TableHead>
                  <TableHead>Finished</TableHead>
                  <TableHead>By</TableHead>
                  <TableHead>Message</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runs.map((run) => (
                  <TableRow key={run.id}>
                    <TableCell className="font-mono text-xs">{run.action}</TableCell>
                    <TableCell>{run.outcome}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs">{formatPortalTime(run.startedAt)}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs">{formatPortalTime(run.finishedAt)}</TableCell>
                    <TableCell>{run.operator ?? "—"}</TableCell>
                    <TableCell className="text-xs">{run.message ?? ""}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {pending && (
        <ActionDialog
          key={pending.action}
          spec={actionSpec(pending.action, customer)}
          busy={pending.busy}
          problem={pending.problem}
          onCancel={() => setPending(null)}
          onConfirm={(reason) => void confirmAction(reason)}
        />
      )}
      {invite && <FirstAdminLinkDialog invite={invite} customerName={customer.name} onClose={() => setInvite(null)} />}
    </section>
  )
}
