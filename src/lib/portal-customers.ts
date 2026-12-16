// T3-3: the portal's customer management, as the backend's T3-2 API answers it (the backend's
// docs/2026-12-01-customer-management.md, section 1; the audit page: docs/2026-11-30-operator-sign-in.md, section 6).
// The backend decides every rule: which names are reserved or taken, which status allows which action. The frontend
// checks only the slug's format before sending, and shows each refusal's code in words.

import { format } from "date-fns"

export const CUSTOMERS_API = "/portal/customers"
export const AUDIT_API = "/portal/audit"

export type CustomerAction = "suspend" | "reactivate" | "archive" | "update-database" | "retry" | "first-admin-invite"

/** GET (no action) or POST (an action) on one customer. */
export function customerApi(slug: string, action?: CustomerAction): string {
  const base = `${CUSTOMERS_API}/${encodeURIComponent(slug)}`
  return action ? `${base}/${action}` : base
}

// ---------- The answers (the backend's records, field for field) ----------

export interface LastRun {
  action: string
  outcome: string
  at: string | null
  message: string | null
}

export interface OpenRequest {
  id: number
  kind: string
  state: string
  stage: string | null
}

export interface CustomerSummary {
  slug: string
  name: string
  status: string
  address: string
  schemaVersion: string | null
  appSchemaVersion: string | null
  lastRun: LastRun | null
  openRequest: OpenRequest | null
  checklist: { done: number; total: number } | null
}

export interface ChecklistItem {
  key: string
  done: boolean
  count: number | null
}

export interface Checklist {
  items: ChecklistItem[]
  done: number
  total: number
  countsRead: boolean
}

export interface RequestRow {
  id: number
  kind: string
  state: string
  stage: string | null
  requestedBy: string | null
  requestedAt: string | null
  finishedAt: string | null
  attempts: number
  message: string | null
}

export interface RunRow {
  id: number
  action: string
  outcome: string
  operator: string | null
  startedAt: string | null
  finishedAt: string | null
  message: string | null
  requestId: number | null
}

export interface CustomerDetail {
  customer: CustomerSummary
  checklist: Checklist
  requests: RequestRow[]
  runs: RunRow[]
}

/** 202 to a create, a retry or a database update: the worker does the work. */
export interface Accepted {
  slug: string
  status: string
  requestId: number
}

/** The first admin's link: in this answer only (no-store), never kept by the frontend. */
export interface FirstAdminInvite {
  link: string
  expiresAt: string
}

export interface AuditEntry {
  id: number
  occurredAt: string
  operatorObjectId: string | null
  operatorName: string | null
  operatorEmail: string | null
  action: string
  target: string | null
  result: string
  reason: string | null
  requestId: string | null
  detail: string | null
}

export interface AuditPage {
  items: AuditEntry[]
  page: number
  size: number
  hasMore: boolean
}

export interface NewCustomer {
  slug: string
  name: string
  firstAdminName: string
  firstAdminEmail: string
}

// ---------- Words ----------

export const PROVISIONING = "PROVISIONING"
export const ARCHIVED = "ARCHIVED"
export const SUSPENDED = "SUSPENDED"

const STATUS_WORDS: Record<string, string> = {
  PROVISIONING: "Provisioning",
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
  MIGRATION_FAILED: "Database update failed",
  ARCHIVED: "Archived",
}

export function statusWords(status: string): string {
  return STATUS_WORDS[status] ?? status
}

const CHECKLIST_WORDS: Record<string, string> = {
  DATABASE_READY: "Database ready",
  SCHEMA_CURRENT: "Database up to date",
  FIRST_ADMIN_INVITED: "First admin invited",
  INVITE_ACCEPTED: "Invite accepted",
  MENU_ITEMS: "Menu items added",
  TILL_REGISTERED: "A till registered",
  FIRST_SALE: "First sale",
}

export function checklistWords(key: string): string {
  return CHECKLIST_WORDS[key] ?? key
}

// ---------- Following provisioning ----------

/** A provisioning customer's page asks again this often (the worker itself polls every 5 s). */
export const POLL_MS = 3_000
/** ... and stops after this long, so a stopped worker doesn't mean asking for ever (Refresh starts again). */
export const POLL_LIMIT_MS = 10 * 60_000

/** PROVISIONING with a request the worker has (QUEUED or RUNNING): the customer's page follows it. */
export function isBeingProvisioned(customer: CustomerSummary): boolean {
  return customer.status === PROVISIONING && customer.openRequest !== null
}

/** The newest PROVISION request when it FAILED and nothing is open: the page says so and offers retry. */
export function failedProvision(detail: CustomerDetail): RequestRow | null {
  if (detail.customer.status !== PROVISIONING || detail.customer.openRequest) return null
  const latest = detail.requests.find((request) => request.kind === "PROVISION")
  return latest?.state === "FAILED" ? latest : null
}

// ---------- Refusals ----------

export const RECENT_SIGN_IN_REQUIRED = "RECENT_SIGN_IN_REQUIRED"

// Every code in the backend's doc, and two its code also answers (REFUSED, INVALID_PAGE). An unknown code still shows.
const REFUSAL_WORDS: Record<string, string> = {
  INVALID_SLUG: "The address name must be 3-40 lower-case letters, digits and single hyphens, starting and ending with a letter or digit.",
  RESERVED_SLUG: "This name is reserved for the platform's own addresses. Choose another.",
  SLUG_TAKEN: "A customer already has this name. Choose another.",
  ADDRESS_TAKEN: "This address already belongs to another customer. Choose another name.",
  INVALID_NAME: "The customer's name is required (at most 200 characters).",
  INVALID_FIRST_ADMIN_NAME: "The first admin's name is required (at most 255 characters).",
  INVALID_FIRST_ADMIN_EMAIL: "The first admin's email isn't a valid email address.",
  INVALID_REASON: "A reason is required (at most 500 characters).",
  WRONG_STATUS: "This can't be done while the customer has its current status.",
  REQUEST_OPEN: "The provisioning worker is still busy with a request for this customer. Try again when it has finished.",
  NO_DATABASE: "This customer has no database yet.",
  NOTHING_TO_RETRY: "Provisioning hasn't failed, so there is nothing to retry.",
  NO_FIRST_ADMIN: "This customer has no first admin waiting to set up their sign-in.",
  FIRST_ADMIN_SET_UP: "An admin has already signed in. More admins are added from the customer's own staff screen.",
  CUSTOMER_NOT_FOUND: "There is no such customer.",
  RECENT_SIGN_IN_REQUIRED:
    "For safety, this needs a sign-in within the last 10 minutes. Sign in again: you'll come back to this page. Then do it again.",
  REFUSED: "The platform refused this change.",
  INVALID_PAGE: "That page of the audit log can't be shown.",
}

/** A refusal in words; the code is shown beside it by the caller. Unknown or missing codes: a generic sentence. */
export function refusalWords(code: string | null): string {
  return (code && REFUSAL_WORDS[code]) || "The portal refused this."
}

export type NewCustomerField = keyof NewCustomer

/** Which form field a create refusal belongs next to; null: shown above the form. */
export function refusalField(code: string | null): NewCustomerField | null {
  switch (code) {
    case "INVALID_SLUG":
    case "RESERVED_SLUG":
    case "SLUG_TAKEN":
    case "ADDRESS_TAKEN":
      return "slug"
    case "INVALID_NAME":
      return "name"
    case "INVALID_FIRST_ADMIN_NAME":
      return "firstAdminName"
    case "INVALID_FIRST_ADMIN_EMAIL":
      return "firstAdminEmail"
    default:
      return null
  }
}

// ---------- The slug: format only ----------

export const SLUG_MIN = 3
export const SLUG_MAX = 40
// Lower-case letters and digits in groups joined by single hyphens: a letter or digit at each end, no "--".
const SLUG_FORMAT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Why the slug's format is wrong, or null. Reserved and taken names are the backend's to refuse. */
export function slugFormatProblem(slug: string): string | null {
  if (slug.length < SLUG_MIN || slug.length > SLUG_MAX) return `Use ${SLUG_MIN}-${SLUG_MAX} characters.`
  if (!SLUG_FORMAT.test(slug)) return "Use lower-case letters, digits and single hyphens, starting and ending with a letter or digit."
  return null
}

/**
 * A customer's address (the backend's host name) as a link, on the scheme and port the portal is reached by. Also the
 * new-customer form's preview, for `<slug>.<baseDomain>` (baseDomain from GET /portal/me).
 */
export function customerAddressUrl(address: string, where: { protocol: string; port: string }): string {
  return `${where.protocol}//${address}${where.port ? `:${where.port}` : ""}`
}

// ---------- Times ----------

/** The operator's own clock (the backend answers UTC instants), as the invite dialog's expiry. */
export function formatPortalTime(iso: string | null): string {
  if (!iso) return "—"
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : format(date, "d MMM yyyy, HH:mm:ss")
}
