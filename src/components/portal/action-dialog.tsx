"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RefusalText } from "@/components/portal/refusal-text"
import { portalApiAddress } from "@/lib/api-fetch"
import { PORTAL_SIGN_IN_API } from "@/lib/portal"
import { RECENT_SIGN_IN_REQUIRED } from "@/lib/portal-customers"

export interface ActionSpec {
  title: string
  description: string
  confirmLabel: string
  /** The operator's reason, sent as {reason} (suspend, archive). */
  reason?: boolean
  /** The text the operator must type before confirming (archive: the customer's slug). */
  typeToConfirm?: string
  destructive?: boolean
}

export type ActionProblem = { code: string | null; signInUrl: string | null } | { unreachable: true }

interface ActionDialogProps {
  spec: ActionSpec
  busy: boolean
  problem: ActionProblem | null
  onCancel: () => void
  onConfirm: (reason: string) => void
}

/** The backend's details.signInUrl when it is this site's own path; otherwise the fresh sign-in it names (T3-1). */
function freshSignIn(url: string | null): string {
  return url && url.startsWith("/") && !url.startsWith("//") ? url : portalApiAddress(`${PORTAL_SIGN_IN_API}?fresh=true`)
}

// T3-3: confirms one action on a customer. A reason when the action needs one, the customer's slug typed when asked;
// the backend's refusal in words in the dialog. RECENT_SIGN_IN_REQUIRED: why, and a link to a fresh Microsoft sign-in
// (the backend's details.signInUrl); the action isn't repeated by itself: back in the portal, the operator opens the
// customer and does it again. The parent mounts it afresh (a key) for each action, so nothing typed carries over.
export function ActionDialog({ spec, busy, problem, onCancel, onConfirm }: ActionDialogProps) {
  const [reason, setReason] = useState("")
  const [typed, setTyped] = useState("")
  const recentSignIn = problem && !("unreachable" in problem) && problem.code === RECENT_SIGN_IN_REQUIRED ? problem : null
  const ready = (!spec.reason || reason.trim() !== "") && (spec.typeToConfirm === undefined || typed === spec.typeToConfirm)

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{spec.title}</DialogTitle>
          <DialogDescription>{spec.description}</DialogDescription>
        </DialogHeader>

        {recentSignIn ? (
          <div className="space-y-3">
            <RefusalText code={RECENT_SIGN_IN_REQUIRED} />
            <p className="text-sm text-muted-foreground">
              Microsoft will ask for your account again. Nothing has been changed; this action won&apos;t be repeated by itself.
            </p>
          </div>
        ) : (
          <form
            id="portal-action"
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault()
              if (ready && !busy) onConfirm(reason.trim())
            }}
          >
            {spec.reason && (
              <div className="space-y-1">
                <Label htmlFor="action-reason">Reason</Label>
                <Input id="action-reason" value={reason} autoComplete="off" onChange={(event) => setReason(event.target.value)} />
                <p className="text-xs text-muted-foreground">Kept in the audit log.</p>
              </div>
            )}
            {spec.typeToConfirm !== undefined && (
              <div className="space-y-1">
                <Label htmlFor="action-typed">
                  Type <span className="font-mono">{spec.typeToConfirm}</span> to confirm
                </Label>
                <Input id="action-typed" value={typed} autoComplete="off" onChange={(event) => setTyped(event.target.value)} />
              </div>
            )}
            {problem && "unreachable" in problem && (
              <p role="alert" className="text-sm text-destructive">
                Can&apos;t reach the portal right now. Nothing was changed; try again.
              </p>
            )}
            {problem && !("unreachable" in problem) && <RefusalText code={problem.code} />}
          </form>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          {recentSignIn ? (
            <Button asChild>
              <a href={freshSignIn(recentSignIn.signInUrl)}>Sign in again</a>
            </Button>
          ) : (
            <Button type="submit" form="portal-action" variant={spec.destructive ? "destructive" : "default"} disabled={!ready || busy}>
              {busy ? "Working…" : spec.confirmLabel}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
