"use client"

// T3-4: Admin → Import (ADMIN only): the customer's data from CSV files, one card per type in the backend's order
// (the backend's docs/2026-12-01-csv-import.md). Each file is checked first (nothing saved), then imported all or
// nothing. The backend reads every file and applies every rule; this page sends the file and shows the answer.
// Online only: nothing is queued.

import { useEffect, useState } from "react"
import { DevicePageShell, useDeviceAdminGuard } from "@/components/devices/device-page-shell"
import { ImportCard } from "@/components/import/import-card"
import { IMPORT_TYPES } from "@/lib/imports"

/** The browser's own idea of the connection; a call that fails says so too, on its card. */
function useBrowserOnline(): boolean {
  const [online, setOnline] = useState(true)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    update()
    window.addEventListener("online", update)
    window.addEventListener("offline", update)
    return () => {
      window.removeEventListener("online", update)
      window.removeEventListener("offline", update)
    }
  }, [])
  return online
}

export default function ImportPage() {
  const allowed = useDeviceAdminGuard("/import")
  const online = useBrowserOnline()
  const [forbidden, setForbidden] = useState(false)

  if (!allowed) return null

  return (
    <DevicePageShell title="Import data">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold">Import data</h1>
        <p className="text-sm text-muted-foreground">
          Load this site&apos;s data from CSV files, in the order below: each file can name what the ones before it made.
          Check a file first (nothing is saved), fix the rows it lists, then import it. Importing the same file again is safe:
          what is already there is matched, not duplicated, and nothing missing from a file is removed.
        </p>
      </div>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        <li>
          From Excel: <span className="font-medium">Save As → &quot;CSV UTF-8 (Comma delimited)&quot;</span>, one file per
          template. Columns the template doesn&apos;t have are ignored.
        </li>
        <li>Tills aren&apos;t imported: register each till from its own browser (Settings › Till registration).</li>
      </ul>

      {forbidden && (
        <p role="alert" className="rounded-md border border-destructive p-3 text-sm text-destructive">
          Only an admin can import data.
        </p>
      )}
      {!online && (
        <p role="status" className="rounded-md border p-3 text-sm">
          Import needs a connection. Nothing is saved or queued while offline; try again when the connection is back.
        </p>
      )}

      <div className="grid gap-4">
        {IMPORT_TYPES.map((info) => (
          <ImportCard key={info.type} info={info} online={online} onForbidden={() => setForbidden(true)} />
        ))}
      </div>
    </DevicePageShell>
  )
}
