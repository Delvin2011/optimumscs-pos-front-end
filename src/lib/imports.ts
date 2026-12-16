// T3-4: importing a customer's data from CSV files in the back office (the backend's docs/2026-12-01-csv-import.md).
// The backend reads the file and applies every rule; the page only sends the file and shows the answer. Admins only.

type AuthFetch = (path: string, init?: RequestInit & { timeoutMs?: number }) => Promise<Response>

export type ImportType = "locations" | "meal-periods" | "stock-items" | "menu-items" | "recipes" | "staff"

export interface ImportTypeInfo {
  type: ImportType
  title: string
  /** One line: the template's columns and what isn't imported. */
  explanation: string
}

/** The backend's order (its doc, section 4): each file can name what the ones before it made. No tills: see the page. */
export const IMPORT_TYPES: readonly ImportTypeInfo[] = [
  { type: "locations", title: "Locations", explanation: "NAME, KIND (PRIMARY or SECONDARY) and SORT ORDER: the primary location and the secondary ones." },
  { type: "meal-periods", title: "Meal periods", explanation: "NAME, START, END (HH:mm) and SORT ORDER. Periods may not overlap." },
  { type: "stock-items", title: "Stock items", explanation: "NAME, UNIT and COUNT SHEET. COST isn't imported: a stock item's cost comes from its GRVs." },
  {
    type: "menu-items",
    title: "Menu items",
    explanation: "ITEM, SELLING PRICE VAT INCL, DTAB and GROUP. POPUPS aren't imported, and modifier (MODIFY) rows are skipped.",
  },
  {
    type: "recipes",
    title: "Recipes",
    explanation: "PLU ITEM, INGREDIENT, QUANTITY (for one portion, in the stock item's unit) and UNIT ON MASTERFILE. Import stock items and menu items first.",
  },
  { type: "staff", title: "Staff", explanation: "NAME, EMAIL and ROLE. Each new person gets a set-up link, shown once after the import." },
]

// ---------- The answer (the backend's ImportService.Response, field for field) ----------

export interface ImportSummary {
  create: number
  update: number
  unchanged: number
  skipped: number
}

/** A row's problem (its line in the file, the header being row 1, as Excel numbers it), or the whole file's (null). */
export interface ImportError {
  row: number | null
  message: string
}

/** A new person's set-up link, in a saved staff import only, once. The page shows the name and the link only. */
export interface ImportInvite {
  row: number
  staffId: number
  name: string
  token: string
  link: string
  expiresAt: string
}

export interface ImportResponse {
  type: string
  applied: boolean
  rows: number
  summary: ImportSummary
  errors: ImportError[]
  notes: string[]
  invites: ImportInvite[]
}

export type ImportOutcome =
  /** 200 (a check, or a saved import) or 400 (an import refused, with every error). */
  | { kind: "answer"; response: ImportResponse }
  | { kind: "forbidden" }
  /** Larger than the server takes at all (over 2 MB); up to 2 MB the backend's own message comes back as an error. */
  | { kind: "too-large" }
  /** Any other answer: its status. */
  | { kind: "unexpected"; status: number }

/** A check or an import of 5,000 rows runs each row through the backend's services: more than the default 15 s. */
export const IMPORT_TIMEOUT_MS = 120_000

export function importApi(type: ImportType, step: "template" | "validate" | "apply"): string {
  return `/admin/imports/${type}/${step}`
}

function isImportResponse(body: unknown): body is ImportResponse {
  if (!body || typeof body !== "object") return false
  const value = body as Partial<ImportResponse>
  return typeof value.applied === "boolean" && !!value.summary && Array.isArray(value.errors) && Array.isArray(value.notes)
}

/** Sends the file to be checked (nothing saved) or imported (all or nothing). A network failure throws. */
export async function sendImport(authFetch: AuthFetch, type: ImportType, step: "validate" | "apply", file: Blob, fileName: string): Promise<ImportOutcome> {
  const body = new FormData()
  body.append("file", file, fileName)
  const res = await authFetch(importApi(type, step), { method: "POST", body, cache: "no-store", timeoutMs: IMPORT_TIMEOUT_MS })
  if (res.status === 403) return { kind: "forbidden" }
  if (res.status === 413) return { kind: "too-large" }
  if (res.status === 200 || res.status === 400) {
    const parsed = (await res.json().catch(() => null)) as unknown
    if (isImportResponse(parsed)) return { kind: "answer", response: { ...parsed, invites: parsed.invites ?? [] } }
  }
  return { kind: "unexpected", status: res.status }
}

export type TemplateOutcome = { kind: "file"; blob: Blob; fileName: string } | { kind: "forbidden" } | { kind: "unexpected"; status: number }

/** The template's name from Content-Disposition, else "<type>-template.csv". */
export function templateFileName(type: ImportType, disposition: string | null): string {
  const match = disposition?.match(/filename="?([^";]+)"?/i)
  return match?.[1]?.trim() || `${type}-template.csv`
}

export async function fetchTemplate(authFetch: AuthFetch, type: ImportType): Promise<TemplateOutcome> {
  const res = await authFetch(importApi(type, "template"), { cache: "no-store" })
  if (res.status === 403) return { kind: "forbidden" }
  if (!res.ok) return { kind: "unexpected", status: res.status }
  return { kind: "file", blob: await res.blob(), fileName: templateFileName(type, res.headers.get("Content-Disposition")) }
}

/** Saves a downloaded template through a temporary link; nothing of it is kept. */
export function saveFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

/** The "Copy all" text: one line per new person. */
export function invitesText(invites: ImportInvite[]): string {
  return invites.map((invite) => `${invite.name}: ${invite.link}`).join("\n")
}
