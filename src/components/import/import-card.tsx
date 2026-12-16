"use client"

import { type ChangeEvent, useId, useRef, useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { StaffLinks } from "@/components/import/staff-links"
import { useAuth } from "@/hooks/use-auth"
import { type ImportInvite, type ImportResponse, type ImportTypeInfo, fetchTemplate, saveFile, sendImport } from "@/lib/imports"
import { reauthLoginPath } from "@/lib/return-to"

/** What "Check file" read: the bytes Import sends, so the import is exactly the file that was checked. */
interface Checked {
  bytes: Blob
  fileName: string
  response: ImportResponse
  /** The import was refused (400): its errors replace the check's. */
  refused: boolean
}

type Busy = "template" | "check" | "import" | null

// The file's bytes as the browser reads them, kept only in this card's state until the next file or Import.
function readBytes(file: File): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Blob([reader.result as ArrayBuffer], { type: file.type || "text/csv" }))
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
}

function Counts({ response, imported }: { response: ImportResponse; imported: boolean }) {
  const { create, update, unchanged, skipped } = response.summary
  return (
    <p className="text-sm" data-testid="import-counts">
      {imported
        ? `Imported ${response.rows} rows: ${create} created, ${update} updated, ${unchanged} unchanged, ${skipped} skipped.`
        : `${response.rows} rows: ${create} to create, ${update} to update, ${unchanged} unchanged, ${skipped} skipped.`}
    </p>
  )
}

function Errors({ response }: { response: ImportResponse }) {
  const whole = response.errors.filter((error) => error.row === null)
  const rows = response.errors.filter((error) => error.row !== null)
  return (
    <>
      {whole.map((error, i) => (
        <p key={i} role="alert" className="rounded-md border border-destructive p-3 text-sm text-destructive">
          {error.message}
        </p>
      ))}
      {rows.length > 0 && (
        <div className="space-y-1">
          <p className="text-sm font-medium text-destructive">
            {rows.length} {rows.length === 1 ? "row needs" : "rows need"} fixing. Rows are numbered as in Excel: the header is row 1.
          </p>
          <Table aria-label="Errors">
            <TableHeader>
              <TableRow>
                <TableHead className="w-20">Row</TableHead>
                <TableHead>Problem</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((error, i) => (
                <TableRow key={i}>
                  <TableCell className="font-mono">{error.row}</TableCell>
                  <TableCell>{error.message}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  )
}

function Notes({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null
  return (
    <div role="note" aria-label="Notes" className="rounded-md border bg-muted/50 p-3 text-sm">
      <p className="font-medium">Notes</p>
      <ul className="list-disc pl-5">
        {notes.map((note, i) => (
          <li key={i}>{note}</li>
        ))}
      </ul>
    </div>
  )
}

// T3-4: one type's card: its template, a file chosen, checked (POST …/validate: nothing saved) and imported
// (POST …/apply: all or nothing) with the bytes that were checked. The backend reads the file and applies every
// rule; this shows its answer: the counts, every error by row, the file's own problems, the notes. Staff: the new
// people's set-up links, once.
export function ImportCard({ info, online, onForbidden }: { info: ImportTypeInfo; online: boolean; onForbidden: () => void }) {
  const { authFetch } = useAuth()
  const headingId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [checked, setChecked] = useState<Checked | null>(null)
  const [imported, setImported] = useState<ImportResponse | null>(null)
  const [invites, setInvites] = useState<ImportInvite[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState<Busy>(null)

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0] ?? null
    setFile(chosen)
    setChecked(null)
    setImported(null)
    setInvites([])
    setProblem(chosen && chosen.size === 0 ? "The file is empty. Choose a CSV file with a header row and at least one row." : null)
  }

  const downloadTemplate = async () => {
    setBusy("template")
    setProblem(null)
    try {
      const outcome = await fetchTemplate(authFetch, info.type)
      if (outcome.kind === "forbidden") return onForbidden()
      if (outcome.kind === "unexpected") return setProblem(`The template couldn't be downloaded (${outcome.status}). Try again.`)
      saveFile(outcome.blob, outcome.fileName)
    } catch {
      setProblem("Couldn't reach the server: importing needs a connection. Try again.")
    } finally {
      setBusy(null)
    }
  }

  const check = async () => {
    if (!file || file.size === 0) return
    setBusy("check")
    setProblem(null)
    setChecked(null)
    setImported(null)
    setInvites([])
    try {
      let bytes: Blob
      try {
        bytes = await readBytes(file)
      } catch {
        return setProblem("The file couldn't be read. Choose it again.")
      }
      const outcome = await sendImport(authFetch, info.type, "validate", bytes, file.name)
      if (outcome.kind === "forbidden") return onForbidden()
      if (outcome.kind === "too-large") return setProblem("The file is too large. The limit is 1 MB: split it into smaller files.")
      if (outcome.kind === "unexpected") return setProblem(`The server couldn't check the file (${outcome.status}). Try again.`)
      setChecked({ bytes, fileName: file.name, response: outcome.response, refused: false })
    } catch {
      setProblem("Couldn't reach the server: importing needs a connection. Nothing was checked; try again.")
    } finally {
      setBusy(null)
    }
  }

  const runImport = async () => {
    if (!checked || checked.response.errors.length > 0) return
    setBusy("import")
    setProblem(null)
    try {
      const outcome = await sendImport(authFetch, info.type, "apply", checked.bytes, checked.fileName)
      if (outcome.kind === "forbidden") return onForbidden()
      if (outcome.kind === "too-large") return setProblem("The file is too large. The limit is 1 MB: split it into smaller files.")
      if (outcome.kind === "unexpected") return setProblem(`The server couldn't import the file (${outcome.status}). Check the file again to see what was saved.`)
      if (outcome.response.applied) {
        setImported(outcome.response)
        setInvites(outcome.response.invites)
        setChecked(null)
        setFile(null)
        if (inputRef.current) inputRef.current.value = ""
      } else {
        setChecked({ ...checked, response: outcome.response, refused: true })
      }
    } catch {
      setProblem(
        "No answer from the server, so the import may or may not have been saved. Check the file again: rows already saved show as unchanged, and importing again is safe.",
      )
    } finally {
      setBusy(null)
    }
  }

  const canImport = !!checked && checked.response.errors.length === 0 && online && busy === null

  return (
    <Card aria-labelledby={headingId}>
      <CardHeader>
        <h2 id={headingId} className="text-lg font-semibold leading-none tracking-tight">
          {info.title}
        </h2>
        <CardDescription>{info.explanation}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={!online || busy !== null} onClick={() => void downloadTemplate()}>
            {busy === "template" ? "Downloading…" : "Download template"}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            aria-label={`Choose a ${info.title.toLowerCase()} file`}
            disabled={busy !== null}
            onChange={choose}
            className="max-w-xs text-sm file:mr-2 file:rounded-md file:border file:bg-background file:px-3 file:py-1"
          />
          <Button type="button" size="sm" disabled={!online || !file || file.size === 0 || busy !== null} onClick={() => void check()}>
            {busy === "check" ? "Checking…" : "Check file"}
          </Button>
          <Button type="button" size="sm" disabled={!canImport} onClick={() => void runImport()}>
            {busy === "import" ? "Importing…" : "Import"}
          </Button>
        </div>

        {info.type === "staff" && (
          <p className="text-xs text-muted-foreground">
            Inviting an admin needs a recent password sign-in.{" "}
            <Link href={reauthLoginPath("/import")} className="underline underline-offset-4">
              Sign in again
            </Link>{" "}
            if the check says so, then choose the file again.
          </p>
        )}

        {problem && (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        )}

        {checked && (
          <div className="space-y-3" aria-label={checked.refused ? "Import refused" : "Check result"}>
            {checked.refused && <p className="text-sm font-medium text-destructive">The import was refused, so nothing was saved.</p>}
            <Counts response={checked.response} imported={false} />
            <Errors response={checked.response} />
            {!checked.refused && checked.response.errors.length === 0 && (
              <p className="text-sm">No problems found. Import saves exactly this file, all or nothing.</p>
            )}
            <Notes notes={checked.response.notes} />
          </div>
        )}

        {imported && (
          <div className="space-y-3" aria-label="Import result">
            <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
              Imported.
            </p>
            <Counts response={imported} imported />
            <Notes notes={imported.notes} />
            {invites.length > 0 && <StaffLinks invites={invites} />}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
