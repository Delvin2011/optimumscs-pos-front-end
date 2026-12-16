"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { formatInviteExpiry } from "@/lib/invites"
import { type ImportInvite, invitesText } from "@/lib/imports"

type CopyState = "idle" | "copied" | "failed"

async function copy(text: string): Promise<CopyState> {
  try {
    if (!navigator.clipboard) throw new Error("no clipboard")
    await navigator.clipboard.writeText(text)
    return "copied"
  } catch {
    return "failed"
  }
}

// T3-4: each new person's set-up link from a saved staff import, shown once. They live only in the staff card's
// state: never in browser storage, the address or a log. Leaving or refreshing the page loses them; a new link then
// comes from the Staff screen. The response's token is never shown; the link carries it.
export function StaffLinks({ invites }: { invites: ImportInvite[] }) {
  const [copied, setCopied] = useState<Record<string, CopyState>>({})
  const mark = (key: string, state: CopyState) => setCopied((current) => ({ ...current, [key]: state }))
  const failed = Object.values(copied).includes("failed")

  return (
    <div className="space-y-3 rounded-md border p-3" aria-label="Set-up links">
      <p role="note" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
        Each new person&apos;s set-up link is shown only now. Send each link privately to that person. Leaving or refreshing
        this page loses them; a new link can then be sent from the Staff screen.
      </p>
      <ul className="space-y-2">
        {invites.map((invite) => (
          <li key={invite.staffId} className="space-y-1">
            <p className="text-sm font-medium">
              {invite.name} <span className="font-normal text-muted-foreground">(row {invite.row}; expires {formatInviteExpiry(invite.expiresAt)})</span>
            </p>
            <div className="flex gap-2">
              <Input readOnly value={invite.link} aria-label={`Set-up link for ${invite.name}`} onFocus={(event) => event.currentTarget.select()} className="font-mono text-xs" />
              <Button type="button" variant="outline" aria-label={`Copy the link for ${invite.name}`} onClick={() => void copy(invite.link).then((state) => mark(String(invite.staffId), state))}>
                {copied[String(invite.staffId)] === "copied" ? "Copied" : "Copy"}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Button type="button" variant="outline" onClick={() => void copy(invitesText(invites)).then((state) => mark("all", state))}>
        {copied.all === "copied" ? "Copied all" : "Copy all"}
      </Button>
      {failed && <p className="text-sm text-destructive">Couldn&apos;t copy. Select a link and copy it.</p>}
    </div>
  )
}
