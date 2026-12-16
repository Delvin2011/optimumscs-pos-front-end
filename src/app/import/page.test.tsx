// T3-4: the Import page: the cards in the backend's order (no tills), templates, a check (counts, errors by row, the
// file's own problems, notes), Import with the checked bytes, a refused import, the staff links once and stored
// nowhere, 403, offline, ADMIN only. The answers are the backend's ImportService.Response.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import ImportPage from "@/app/import/page"
import type { ImportResponse } from "@/lib/imports"

const replace = vi.fn()
const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }), usePathname: () => "/import" }))
vi.mock("@/components/app-sidebar", () => ({ AppSidebar: () => null }))
vi.mock("@/components/ui/sidebar", () => ({
  SidebarProvider: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SidebarInset: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SidebarTrigger: () => null,
}))

let role: string
const authFetch = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>()
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ isAuthenticated: true, isLoading: false, user: { name: "Ayanda", role }, authFetch }),
}))

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
const read = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.readAsText(blob)
  })

function answer(over: Partial<ImportResponse> = {}): ImportResponse {
  return { type: "menu-items", applied: false, rows: 3, summary: { create: 2, update: 1, unchanged: 0, skipped: 0 }, errors: [], notes: [], invites: [], ...over }
}

const CONTENT = "ITEM,SELLING PRICE VAT INCL,DTAB\nChicken curry,65.00,Hot meals\n"
let validate: () => Response | Promise<Response>
let apply: () => Response | Promise<Response>

beforeEach(() => {
  replace.mockReset()
  push.mockReset()
  role = "ADMIN"
  validate = () => json(200, answer())
  apply = () => json(200, answer({ applied: true }))
  authFetch.mockReset()
  authFetch.mockImplementation(async (path) => {
    if (path.endsWith("/validate")) return validate()
    if (path.endsWith("/apply")) return apply()
    if (path.endsWith("/template")) {
      const type = path.split("/")[3]
      return new Response("NAME\n", { status: 200, headers: { "Content-Disposition": `attachment; filename="${type}-template.csv"` } })
    }
    return new Response(null, { status: 404 })
  })
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true })
})

afterEach(() => {
  vi.restoreAllMocks()
})

const card = (title: string) => screen.getByRole("heading", { name: title, level: 2 }).closest<HTMLElement>(".rounded-lg, [aria-labelledby]")!
const inCard = (title: string) => within(card(title))
const choose = (title: string, content = CONTENT, name = "file.csv") =>
  fireEvent.change(inCard(title).getByLabelText(`Choose a ${title.toLowerCase()} file`), { target: { files: [new File([content], name, { type: "text/csv" })] } })
const press = (title: string, name: string) => fireEvent.click(inCard(title).getByRole("button", { name }))
const posts = (step: string) => authFetch.mock.calls.filter(([path]) => path.endsWith(`/${step}`))
const sentFile = (step: string, i = 0) => (posts(step)[i][1]!.body as FormData).get("file") as File

describe("the page", () => {
  it("one card per type in the backend's order, no tills card; the notes at the top", () => {
    render(<ImportPage />)
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Locations",
      "Meal periods",
      "Stock items",
      "Menu items",
      "Recipes",
      "Staff",
    ])
    expect(screen.queryByRole("heading", { name: /till/i, level: 2 })).not.toBeInTheDocument()
    expect(screen.getByText(/Tills aren't imported: register each till from its own browser/)).toBeInTheDocument()
    expect(screen.getByText(/CSV UTF-8 \(Comma delimited\)/)).toBeInTheDocument()
    expect(authFetch).not.toHaveBeenCalled()
  })

  it("downloads a template with the admin's sign-in, keeping nothing", async () => {
    const createObjectURL = vi.fn(() => "blob:template")
    const revokeObjectURL = vi.fn()
    Object.assign(URL, { createObjectURL, revokeObjectURL })
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("stock-items-template.csv")
      expect(this.href).toBe("blob:template")
    })
    render(<ImportPage />)
    press("Stock items", "Download template")
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
    expect(authFetch.mock.calls[0][0]).toBe("/admin/imports/stock-items/template")
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:template")
  })

  it("non-admins don't get the page", () => {
    role = "CASHIER"
    render(<ImportPage />)
    expect(replace).toHaveBeenCalled()
    expect(screen.queryByRole("heading", { name: "Import data" })).not.toBeInTheDocument()
  })

  it("a 403 says only an admin can import", async () => {
    validate = () => json(403, { error: "Forbidden" })
    render(<ImportPage />)
    choose("Locations")
    press("Locations", "Check file")
    expect(await screen.findByText("Only an admin can import data.")).toBeInTheDocument()
  })
})

describe("checking a file", () => {
  it("an empty file isn't sent", () => {
    render(<ImportPage />)
    choose("Menu items", "")
    expect(inCard("Menu items").getByRole("alert")).toHaveTextContent("The file is empty.")
    expect(inCard("Menu items").getByRole("button", { name: "Check file" })).toBeDisabled()
    expect(authFetch).not.toHaveBeenCalled()
  })

  it("sends the file to validate; row errors by row (as in Excel) with the backend's message; Import disabled", async () => {
    validate = () =>
      json(
        200,
        answer({
          rows: 4,
          summary: { create: 1, update: 0, unchanged: 0, skipped: 1 },
          errors: [
            { row: 3, message: "SELLING PRICE VAT INCL: must be 0 or more" },
            { row: 5, message: "DTAB is missing" },
          ],
        }),
      )
    render(<ImportPage />)
    choose("Menu items")
    press("Menu items", "Check file")
    const table = await inCard("Menu items").findByRole("table", { name: "Errors" })
    expect(posts("validate")[0][0]).toBe("/admin/imports/menu-items/validate")
    expect(await read(sentFile("validate"))).toBe(CONTENT)
    const rows = within(table).getAllByRole("row").slice(1)
    expect(rows.map((row) => row.textContent)).toEqual(["3SELLING PRICE VAT INCL: must be 0 or more", "5DTAB is missing"])
    expect(inCard("Menu items").getByText(/2 rows need fixing\. Rows are numbered as in Excel: the header is row 1\./)).toBeInTheDocument()
    expect(inCard("Menu items").getByTestId("import-counts")).toHaveTextContent("4 rows: 1 to create, 0 to update, 0 unchanged, 1 skipped.")
    expect(inCard("Menu items").getByRole("button", { name: "Import" })).toBeDisabled()
  })

  it.each([
    ["not UTF-8", "The file isn't UTF-8. In Excel, use Save As and choose \"CSV UTF-8 (Comma delimited)\"."],
    ["larger than 1 MB", "The file is larger than 1 MB. Split it into smaller files."],
    ["too many rows", "The file has more than 5,000 rows. Split it into smaller files."],
  ])("the whole file refused (%s): said plainly", async (_, message) => {
    validate = () => json(200, answer({ rows: 0, summary: { create: 0, update: 0, unchanged: 0, skipped: 0 }, errors: [{ row: null, message }] }))
    render(<ImportPage />)
    choose("Stock items")
    press("Stock items", "Check file")
    expect(await inCard("Stock items").findByRole("alert")).toHaveTextContent(message)
    expect(inCard("Stock items").queryByRole("table", { name: "Errors" })).not.toBeInTheDocument()
    expect(inCard("Stock items").getByRole("button", { name: "Import" })).toBeDisabled()
  })

  it("over the server's upload limit (413): said plainly", async () => {
    validate = () => new Response(null, { status: 413 })
    render(<ImportPage />)
    choose("Stock items")
    press("Stock items", "Check file")
    expect(await inCard("Stock items").findByRole("alert")).toHaveTextContent("The file is too large. The limit is 1 MB")
  })

  it("no answer: says a connection is needed", async () => {
    validate = () => Promise.reject(new TypeError("Failed to fetch"))
    render(<ImportPage />)
    choose("Locations")
    press("Locations", "Check file")
    expect(await inCard("Locations").findByRole("alert")).toHaveTextContent("Couldn't reach the server: importing needs a connection. Nothing was checked")
  })

  it("notes are information, not errors; Import stays enabled", async () => {
    validate = () => json(200, answer({ notes: ["POPUPS isn't imported: the system doesn't have choice groups yet."] }))
    render(<ImportPage />)
    choose("Menu items")
    press("Menu items", "Check file")
    const notes = await inCard("Menu items").findByRole("note", { name: "Notes" })
    expect(notes).toHaveTextContent("POPUPS isn't imported")
    expect(inCard("Menu items").queryByRole("alert")).not.toBeInTheDocument()
    expect(inCard("Menu items").getByRole("button", { name: "Import" })).toBeEnabled()
  })
})

describe("importing", () => {
  it("a valid file: check, then Import sends the bytes that were checked; the counts and notes after", async () => {
    validate = () => json(200, answer({ notes: ["1 modifier row (MODIFY) skipped."] }))
    apply = () => json(200, answer({ applied: true, summary: { create: 2, update: 1, unchanged: 0, skipped: 1 }, rows: 4, notes: ["1 modifier row (MODIFY) skipped."] }))
    render(<ImportPage />)
    choose("Menu items")
    press("Menu items", "Check file")
    await inCard("Menu items").findByText(/No problems found/)
    press("Menu items", "Import")
    expect(await inCard("Menu items").findByRole("status")).toHaveTextContent("Imported.")
    expect(posts("apply")[0][0]).toBe("/admin/imports/menu-items/apply")
    expect(await read(sentFile("apply"))).toBe(await read(sentFile("validate")))
    expect(sentFile("apply").name).toBe("file.csv")
    expect(inCard("Menu items").getByTestId("import-counts")).toHaveTextContent("Imported 4 rows: 2 created, 1 updated, 0 unchanged, 1 skipped.")
    expect(inCard("Menu items").getByRole("note", { name: "Notes" })).toHaveTextContent("1 modifier row (MODIFY) skipped.")
    expect(inCard("Menu items").getByRole("button", { name: "Import" })).toBeDisabled()
  })

  it("refused (400): the backend's errors, nothing saved, Import disabled", async () => {
    apply = () => json(400, answer({ errors: [{ row: 2, message: "Sign in again with your password to send a sign-in link to another admin." }] }))
    render(<ImportPage />)
    choose("Staff")
    press("Staff", "Check file")
    await inCard("Staff").findByText(/No problems found/)
    press("Staff", "Import")
    expect(await inCard("Staff").findByText("The import was refused, so nothing was saved.")).toBeInTheDocument()
    expect(within(inCard("Staff").getByRole("table", { name: "Errors" })).getAllByRole("row")[1]).toHaveTextContent("2Sign in again with your password")
    expect(inCard("Staff").getByRole("button", { name: "Import" })).toBeDisabled()
  })

  it("no answer to Import: may or may not be saved, check again", async () => {
    apply = () => Promise.reject(new TypeError("Failed to fetch"))
    render(<ImportPage />)
    choose("Recipes")
    press("Recipes", "Check file")
    await inCard("Recipes").findByText(/No problems found/)
    press("Recipes", "Import")
    expect(await inCard("Recipes").findByRole("alert")).toHaveTextContent("the import may or may not have been saved. Check the file again")
  })

  it("a new file clears the last check", async () => {
    render(<ImportPage />)
    choose("Locations")
    press("Locations", "Check file")
    await inCard("Locations").findByText(/No problems found/)
    choose("Locations", "NAME\nKitchen\n", "other.csv")
    expect(inCard("Locations").queryByText(/No problems found/)).not.toBeInTheDocument()
    expect(inCard("Locations").getByRole("button", { name: "Import" })).toBeDisabled()
  })
})

describe("staff", () => {
  const TOKEN_1 = "staff-setup-token-one"
  const TOKEN_2 = "staff-setup-token-two"
  const invites = [
    { row: 2, staffId: 41, name: "Thandi Mokoena", token: TOKEN_1, link: `https://demo.pos.localhost/invite#t=${TOKEN_1}`, expiresAt: "2026-12-04T09:00:00Z" },
    { row: 3, staffId: 42, name: "Sipho Dlamini", token: TOKEN_2, link: `https://demo.pos.localhost/invite#t=${TOKEN_2}`, expiresAt: "2026-12-04T09:00:00Z" },
  ]

  it("offers a fresh password sign-in for inviting an admin", () => {
    render(<ImportPage />)
    expect(inCard("Staff").getByRole("link", { name: "Sign in again" })).toHaveAttribute("href", "/login?reauth=1&returnTo=%2Fimport")
  })

  it("the set-up links once, Copy and Copy all, the warning; nothing stored; gone after leaving the page", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    const setItem = vi.spyOn(Storage.prototype, "setItem")
    const pushState = vi.spyOn(window.history, "pushState")
    const replaceState = vi.spyOn(window.history, "replaceState")
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level))
    apply = () => json(200, answer({ type: "staff", applied: true, summary: { create: 2, update: 0, unchanged: 0, skipped: 0 }, invites }))

    const page = render(<ImportPage />)
    choose("Staff")
    press("Staff", "Check file")
    await inCard("Staff").findByText(/No problems found/)
    press("Staff", "Import")
    expect(await inCard("Staff").findByLabelText("Set-up link for Thandi Mokoena")).toHaveValue(invites[0].link)
    expect(inCard("Staff").getByLabelText("Set-up link for Sipho Dlamini")).toHaveValue(invites[1].link)
    expect(inCard("Staff").getByRole("note")).toHaveTextContent("shown only now")

    fireEvent.click(inCard("Staff").getByRole("button", { name: "Copy the link for Sipho Dlamini" }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(invites[1].link))
    fireEvent.click(inCard("Staff").getByRole("button", { name: "Copy all" }))
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(`Thandi Mokoena: ${invites[0].link}\nSipho Dlamini: ${invites[1].link}`))
    expect(await inCard("Staff").findByRole("button", { name: "Copied all" })).toBeInTheDocument()

    const kept = JSON.stringify([setItem.mock.calls, pushState.mock.calls, replaceState.mock.calls, logs.map((spy) => spy.mock.calls), { ...localStorage }, { ...sessionStorage }])
    for (const token of [TOKEN_1, TOKEN_2]) {
      expect(kept).not.toContain(token)
      expect(window.location.href).not.toContain(token)
      expect(document.cookie).not.toContain(token)
    }

    page.unmount()
    render(<ImportPage />)
    expect(screen.queryByLabelText(/Set-up link for/)).not.toBeInTheDocument()
    expect(document.body.innerHTML).not.toContain(TOKEN_1)
  })
})

describe("offline", () => {
  it("says import needs a connection, sends nothing, and comes back when online", async () => {
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true })
    render(<ImportPage />)
    expect(await screen.findByText(/Import needs a connection\. Nothing is saved or queued while offline/)).toBeInTheDocument()
    choose("Locations")
    expect(inCard("Locations").getByRole("button", { name: "Check file" })).toBeDisabled()
    expect(inCard("Locations").getByRole("button", { name: "Download template" })).toBeDisabled()
    expect(authFetch).not.toHaveBeenCalled()

    Object.defineProperty(navigator, "onLine", { value: true, configurable: true })
    act(() => {
      window.dispatchEvent(new Event("online"))
    })
    expect(screen.queryByText(/Import needs a connection/)).not.toBeInTheDocument()
    expect(inCard("Locations").getByRole("button", { name: "Check file" })).toBeEnabled()
  })
})
