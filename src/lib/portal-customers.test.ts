// T3-3: the portal's customer helpers: paths, words for every refusal code, the slug's format, a customer's address.
import { describe, expect, it } from "vitest"
import {
  type CustomerDetail,
  type CustomerSummary,
  type RequestRow,
  checklistWords,
  customerAddressUrl,
  customerApi,
  failedProvision,
  formatPortalTime,
  isBeingProvisioned,
  refusalField,
  refusalWords,
  slugFormatProblem,
  statusWords,
} from "@/lib/portal-customers"

// The backend's doc (section 1), its code (REFUSED, INVALID_PAGE) and the recent sign-in.
const CODES = [
  "CUSTOMER_NOT_FOUND",
  "INVALID_SLUG",
  "RESERVED_SLUG",
  "INVALID_NAME",
  "INVALID_FIRST_ADMIN_EMAIL",
  "INVALID_FIRST_ADMIN_NAME",
  "SLUG_TAKEN",
  "ADDRESS_TAKEN",
  "INVALID_REASON",
  "WRONG_STATUS",
  "REQUEST_OPEN",
  "NO_DATABASE",
  "NOTHING_TO_RETRY",
  "NO_FIRST_ADMIN",
  "FIRST_ADMIN_SET_UP",
  "RECENT_SIGN_IN_REQUIRED",
  "REFUSED",
  "INVALID_PAGE",
]

describe("the API's paths", () => {
  it("names a customer and its actions, the slug encoded", () => {
    expect(customerApi("acme")).toBe("/portal/customers/acme")
    expect(customerApi("acme", "first-admin-invite")).toBe("/portal/customers/acme/first-admin-invite")
    expect(customerApi("a/b")).toBe("/portal/customers/a%2Fb")
  })
})

describe("refusals in words", () => {
  it.each(CODES)("%s has its own words", (code) => {
    expect(refusalWords(code)).not.toBe(refusalWords(null))
  })

  it("an unknown or missing code: a generic sentence (the caller shows the code)", () => {
    expect(refusalWords("SOMETHING_NEW")).toBe("The portal refused this.")
    expect(refusalWords(null)).toBe("The portal refused this.")
  })

  it("puts each create refusal next to its field", () => {
    expect(["INVALID_SLUG", "RESERVED_SLUG", "SLUG_TAKEN", "ADDRESS_TAKEN"].map(refusalField)).toEqual(["slug", "slug", "slug", "slug"])
    expect(refusalField("INVALID_NAME")).toBe("name")
    expect(refusalField("INVALID_FIRST_ADMIN_NAME")).toBe("firstAdminName")
    expect(refusalField("INVALID_FIRST_ADMIN_EMAIL")).toBe("firstAdminEmail")
    expect(refusalField("WRONG_STATUS")).toBeNull()
    expect(refusalField(null)).toBeNull()
  })
})

describe("the slug's format (format only)", () => {
  it.each(["abc", "acme", "acme-foods", "a1-b2-c3", "123", "a".repeat(40)])("accepts %s", (slug) => {
    expect(slugFormatProblem(slug)).toBeNull()
  })

  it.each(["ab", "a".repeat(41), "", "Acme", "acme--foods", "-acme", "acme-", "acme_foods", "acme foods", "acmé"])("refuses %j", (slug) => {
    expect(slugFormatProblem(slug)).not.toBeNull()
  })

  it("leaves reserved names to the backend", () => {
    expect(slugFormatProblem("www")).toBeNull()
  })
})

describe("a customer's address as a link", () => {
  it("on the portal's scheme and port", () => {
    expect(customerAddressUrl("acme.pos.localhost", { protocol: "https:", port: "" })).toBe("https://acme.pos.localhost")
    expect(customerAddressUrl("acme.pos.localhost", { protocol: "http:", port: "3200" })).toBe("http://acme.pos.localhost:3200")
  })
})

describe("following provisioning", () => {
  const customer = (status: string, open: boolean): CustomerSummary => ({
    slug: "acme",
    name: "Acme",
    status,
    address: "acme.pos.localhost",
    schemaVersion: null,
    appSchemaVersion: "1.0.130",
    lastRun: null,
    openRequest: open ? { id: 3, kind: "PROVISION", state: "RUNNING", stage: "SCHEMA" } : null,
    checklist: { done: 0, total: 7 },
  })
  const request = (id: number, kind: string, state: string): RequestRow => ({
    id,
    kind,
    state,
    stage: "SCHEMA",
    requestedBy: "Pat",
    requestedAt: null,
    finishedAt: null,
    attempts: 1,
    message: null,
  })
  const detail = (c: CustomerSummary, requests: RequestRow[]): CustomerDetail => ({
    customer: c,
    checklist: { items: [], done: 0, total: 7, countsRead: true },
    requests,
    runs: [],
  })

  it("follows a PROVISIONING customer only while its request is open", () => {
    expect(isBeingProvisioned(customer("PROVISIONING", true))).toBe(true)
    expect(isBeingProvisioned(customer("PROVISIONING", false))).toBe(false)
    expect(isBeingProvisioned(customer("ACTIVE", false))).toBe(false)
    expect(isBeingProvisioned(customer("ACTIVE", true))).toBe(false)
  })

  it("a failed provisioning: the newest PROVISION request FAILED, nothing open", () => {
    const failed = request(9, "PROVISION", "FAILED")
    expect(failedProvision(detail(customer("PROVISIONING", false), [failed, request(4, "PROVISION", "FAILED")]))).toBe(failed)
    expect(failedProvision(detail(customer("PROVISIONING", false), [request(10, "PROVISION", "DONE"), failed]))).toBeNull()
    expect(failedProvision(detail(customer("PROVISIONING", true), [failed]))).toBeNull()
    expect(failedProvision(detail(customer("ACTIVE", false), [request(11, "MIGRATE", "FAILED")]))).toBeNull()
  })
})

describe("words for statuses, checklist items and times", () => {
  it("known values in words, unknown as they came", () => {
    expect(statusWords("MIGRATION_FAILED")).toBe("Database update failed")
    expect(statusWords("NEW_STATUS")).toBe("NEW_STATUS")
    expect(checklistWords("TILL_REGISTERED")).toBe("A till registered")
    expect(checklistWords("NEW_ITEM")).toBe("NEW_ITEM")
  })

  it("a missing time is a dash, a bad one as it came", () => {
    expect(formatPortalTime(null)).toBe("—")
    expect(formatPortalTime("not a time")).toBe("not a time")
    expect(formatPortalTime("2026-12-01T10:00:00Z")).toMatch(/1 Dec 2026, \d\d:\d\d:00/)
  })
})
