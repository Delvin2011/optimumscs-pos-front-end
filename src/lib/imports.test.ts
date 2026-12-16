// T3-4: the import calls: the six types in the backend's order (no tills), the template, a check and an import as
// the backend answers them (ImportService.Response), and what isn't an answer.
import { describe, expect, it, vi } from "vitest"
import { IMPORT_TIMEOUT_MS, IMPORT_TYPES, fetchTemplate, invitesText, sendImport, templateFileName, type ImportResponse } from "@/lib/imports"

// jsdom's Blob has no text(): read it as the browser would.
const read = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.readAsText(blob)
  })
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

const ANSWER: ImportResponse = {
  type: "menu-items",
  applied: false,
  rows: 4,
  summary: { create: 2, update: 1, unchanged: 0, skipped: 1 },
  errors: [{ row: 12, message: "SELLING PRICE VAT INCL is missing" }],
  notes: ["POPUPS isn't imported: the system doesn't have choice groups yet."],
  invites: [],
}

describe("the types", () => {
  it("are the backend's, in its order, without tills", () => {
    expect(IMPORT_TYPES.map((t) => t.type)).toEqual(["locations", "meal-periods", "stock-items", "menu-items", "recipes", "staff"])
    expect(IMPORT_TYPES.every((t) => t.title && t.explanation)).toBe(true)
  })
})

describe("a check or an import", () => {
  it("sends the file as multipart `file`, never cached, with a long time limit", async () => {
    const authFetch = vi.fn(async () => json(200, ANSWER))
    const file = new Blob(["ITEM\n"], { type: "text/csv" })
    const outcome = await sendImport(authFetch, "menu-items", "validate", file, "menu.csv")
    expect(outcome).toEqual({ kind: "answer", response: ANSWER })
    const [path, init] = authFetch.mock.calls[0] as unknown as [string, RequestInit & { timeoutMs: number }]
    expect(path).toBe("/admin/imports/menu-items/validate")
    expect(init.method).toBe("POST")
    expect(init.cache).toBe("no-store")
    expect(init.timeoutMs).toBe(IMPORT_TIMEOUT_MS)
    const sent = (init.body as FormData).get("file") as File
    expect(sent.name).toBe("menu.csv")
    expect(await read(sent)).toBe("ITEM\n")
  })

  it("an import refused (400) is an answer with its errors; invites default to none", async () => {
    const { invites: _none, ...withoutInvites } = ANSWER
    void _none
    const outcome = await sendImport(vi.fn(async () => json(400, withoutInvites)), "menu-items", "apply", new Blob(["x"]), "f.csv")
    expect(outcome).toEqual({ kind: "answer", response: { ...ANSWER, invites: [] } })
  })

  it.each([
    [json(403, { error: "Forbidden" }), { kind: "forbidden" }],
    [new Response(null, { status: 413 }), { kind: "too-large" }],
    [new Response("<html>", { status: 500 }), { kind: "unexpected", status: 500 }],
    [new Response("not json", { status: 200 }), { kind: "unexpected", status: 200 }],
    [json(404, { error: "Not found" }), { kind: "unexpected", status: 404 }],
  ])("%#: not an import answer", async (res, outcome) => {
    expect(await sendImport(vi.fn(async () => res), "staff", "apply", new Blob(["x"]), "f.csv")).toEqual(outcome)
  })

  it("a network failure throws", async () => {
    await expect(sendImport(vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))), "staff", "validate", new Blob(["x"]), "f.csv")).rejects.toThrow()
  })
})

describe("templates", () => {
  it("named from Content-Disposition, else <type>-template.csv", () => {
    expect(templateFileName("locations", 'attachment; filename="locations-template.csv"')).toBe("locations-template.csv")
    expect(templateFileName("recipes", null)).toBe("recipes-template.csv")
  })

  it("fetched with the admin's sign-in; 403 and other answers said", async () => {
    const authFetch = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>(async () => new Response("NAME,KIND,SORT ORDER\n", { status: 200, headers: { "Content-Disposition": 'attachment; filename="locations-template.csv"' } }))
    const outcome = await fetchTemplate(authFetch, "locations")
    expect(authFetch.mock.calls[0][0]).toBe("/admin/imports/locations/template")
    expect(outcome.kind).toBe("file")
    if (outcome.kind === "file") {
      expect(outcome.fileName).toBe("locations-template.csv")
      expect(outcome.blob.size).toBe("NAME,KIND,SORT ORDER\n".length)
    }
    expect(await fetchTemplate(vi.fn(async () => new Response(null, { status: 403 })), "staff")).toEqual({ kind: "forbidden" })
    expect(await fetchTemplate(vi.fn(async () => new Response(null, { status: 502 })), "staff")).toEqual({ kind: "unexpected", status: 502 })
  })
})

describe("Copy all", () => {
  it("one line per new person: name and link", () => {
    expect(
      invitesText([
        { row: 2, staffId: 41, name: "Thandi M", token: "t1", link: "https://demo.pos.localhost/invite#t=t1", expiresAt: "2026-12-04T09:00:00Z" },
        { row: 3, staffId: 42, name: "Sipho D", token: "t2", link: "https://demo.pos.localhost/invite#t=t2", expiresAt: "2026-12-04T09:00:00Z" },
      ]),
    ).toBe("Thandi M: https://demo.pos.localhost/invite#t=t1\nSipho D: https://demo.pos.localhost/invite#t=t2")
  })
})
