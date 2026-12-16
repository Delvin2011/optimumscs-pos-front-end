"use client"

import { useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { type FirstAdminInvite, formatPortalTime } from "@/lib/portal-customers"

// T3-3: the first admin's link (POST …/first-admin-invite), shown once. It lives only in the customer page's state
// while this dialog is open: never in browser storage, the address bar or a log. Closing the dialog, leaving or
// refreshing the page drops it for good; the operator can get a new one (the old one then stops working). As the
// staff screen's invite dialog (src/components/staff/invite-link-dialog.tsx), without the QR code.
export function FirstAdminLinkDialog({ invite, customerName, onClose }: { invite: FirstAdminInvite; customerName: string; onClose: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle")

  const copyLink = async () => {
    try {
      if (!navigator.clipboard) throw new Error("no clipboard")
      await navigator.clipboard.writeText(invite.link)
      setCopy("copied")
    } catch {
      inputRef.current?.select()
      setCopy("failed")
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>First admin&apos;s link for {customerName}</DialogTitle>
          <DialogDescription>
            It works once and expires at {formatPortalTime(invite.expiresAt)}. Send it to the first admin over a private channel.
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2">
          <Input
            ref={inputRef}
            readOnly
            value={invite.link}
            aria-label="First admin's link"
            onFocus={(event) => event.currentTarget.select()}
            className="font-mono text-xs"
          />
          <Button type="button" variant="outline" onClick={() => void copyLink()}>
            {copy === "copied" ? "Copied" : "Copy"}
          </Button>
        </div>
        {copy === "failed" && <p className="text-sm text-destructive">Couldn&apos;t copy. Select the link and copy it.</p>}

        <p role="note" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
          This link won&apos;t be shown again. Closing this, leaving or refreshing the page loses it; if it&apos;s lost, get a new one
          (the old one then stops working).
        </p>

        <div className="flex justify-end">
          <Button onClick={onClose}>Done</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
