// T3-4: the Import page in a real browser against the production build. The back office's API is the shared mock
// (e2e/mock-api.ts); the import API is mocked here as the backend answers it (its docs/2026-12-01-csv-import.md,
// section 5): a menu-items file with a row to fix, then the fixed file checked and imported with the same bytes; a
// staff import's set-up links, once and kept nowhere; offline, nothing sent or queued.
import { expect, test, type BrowserContext, type Page } from "@playwright/test"
import { ADMIN, mockApi } from "./mock-api"

const TOKENS = ["e2e-staff-setup-token-one", "e2e-staff-setup-token-two"]
const BAD_MENU = "ITEM,SELLING PRICE VAT INCL,DTAB,POPUPS\nChicken curry,65.00,Hot meals,\nBeef stew,,Hot meals,\nNO ONION,0,MODIFY,\n"
const GOOD_MENU = "ITEM,SELLING PRICE VAT INCL,DTAB,POPUPS\nChicken curry,65.00,Hot meals,Sides\nBeef stew,72.50,Hot meals,\nNO ONION,0,MODIFY,\n"
const STAFF = "NAME,EMAIL,ROLE\nThandi Mokoena,thandi@e2e.test,HEAD CHEF\nSipho Dlamini,,CASHIER\n"

interface Imports {
  calls: { step: string; type: string; file: string }[]
}

// The multipart body's file part, as text.
function filePart(body: string): string {
  const match = body.match(/filename="[^"]*"\r\nContent-Type: [^\r]*\r\n\r\n([\s\S]*?)\r\n--/)
  return match?.[1] ?? ""
}

async function mockImports(context: BrowserContext): Promise<Imports> {
  const imports: Imports = { calls: [] }
  // Registered after the shared mock, so these answer first.
  await context.route("**/api/admin/imports/**", async (route) => {
    const request = route.request()
    const [, , , , type, step] = new URL(request.url()).pathname.split("/")
    if (step === "template") {
      return route.fulfill({
        status: 200,
        headers: { "Content-Type": "text/csv; charset=UTF-8", "Content-Disposition": `attachment; filename="${type}-template.csv"` },
        body: "﻿ITEM,SELLING PRICE VAT INCL,DTAB,POPUPS,GROUP\nChicken curry,65.00,Hot meals,,LIGHT MEALS\n",
      })
    }
    const file = filePart(request.postDataBuffer()?.toString("utf8") ?? "")
    imports.calls.push({ step, type, file })
    const apply = step === "apply"
    const reply = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", headers: apply ? { "Cache-Control": "no-store" } : {}, body: JSON.stringify(body) })
    if (type === "staff") {
      return reply(200, {
        type,
        applied: apply,
        rows: 2,
        summary: { create: 2, update: 0, unchanged: 0, skipped: 0 },
        errors: [],
        notes: [],
        invites: apply
          ? [
              { row: 2, staffId: 41, name: "Thandi Mokoena", token: TOKENS[0], link: `http://127.0.0.1:3200/invite#t=${TOKENS[0]}`, expiresAt: "2026-12-04T09:00:00Z" },
              { row: 3, staffId: 42, name: "Sipho Dlamini", token: TOKENS[1], link: `http://127.0.0.1:3200/invite#t=${TOKENS[1]}`, expiresAt: "2026-12-04T09:00:00Z" },
            ]
          : [],
      })
    }
    const missingPrice = file.includes("Beef stew,,")
    return reply(apply && missingPrice ? 400 : 200, {
      type,
      applied: apply && !missingPrice,
      rows: 3,
      summary: { create: 2, update: 0, unchanged: 0, skipped: 1 },
      errors: missingPrice ? [{ row: 3, message: "SELLING PRICE VAT INCL is missing" }] : [],
      notes: ["POPUPS isn't imported: the system doesn't have choice groups yet.", "1 modifier row (MODIFY) skipped: the system doesn't have modifiers yet."],
      invites: [],
    })
  })
  return imports
}

async function signInAndOpen(page: Page) {
  await page.goto("/login")
  await page.getByLabel("Email").fill(ADMIN.email)
  await page.getByLabel("Password").fill(ADMIN.password)
  await page.getByRole("button", { name: "Login" }).click()
  await page.waitForURL(/\/dashboard/)
  await page.goto("/import")
  await expect(page.getByRole("heading", { name: "Import data", level: 1 })).toBeVisible()
}

const card = (page: Page, title: string) => page.locator("[aria-labelledby]").filter({ has: page.getByRole("heading", { name: title, level: 2 }) })
const choose = (page: Page, title: string, name: string, content: string) =>
  card(page, title).getByLabel(`Choose a ${title.toLowerCase()} file`).setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(content) })

/** Everything the browser keeps for this address: storage, every IndexedDB store's records, caches, the address. */
async function kept(page: Page, context: BrowserContext): Promise<string> {
  const inPage = await page.evaluate(async () => {
    const databases: Record<string, unknown> = {}
    for (const { name } of await indexedDB.databases()) {
      if (!name) continue
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open(name)
        open.onsuccess = () => resolve(open.result)
        open.onerror = () => reject(open.error)
      })
      for (const store of Array.from(db.objectStoreNames)) {
        databases[`${name}/${store}`] = await new Promise((resolve) => {
          const all = db.transaction(store).objectStore(store).getAll()
          all.onsuccess = () => resolve(all.result)
          all.onerror = () => resolve(null)
        })
      }
      db.close()
    }
    return { url: location.href, history: history.state, local: { ...localStorage }, session: { ...sessionStorage }, databases, caches: await caches.keys() }
  })
  return JSON.stringify({ inPage, cookies: await context.cookies() })
}

test("an admin checks a menu-items file, fixes the row it lists, and imports it with the bytes that were checked", async ({ context, page }) => {
  await mockApi(context)
  const imports = await mockImports(context)
  await signInAndOpen(page)

  const titles = await page.getByRole("heading", { level: 2 }).allTextContents()
  expect(titles).toEqual(["Locations", "Meal periods", "Stock items", "Menu items", "Recipes", "Staff"])
  await expect(page.getByText(/Tills aren't imported/)).toBeVisible()

  const download = page.waitForEvent("download")
  await card(page, "Menu items").getByRole("button", { name: "Download template" }).click()
  expect((await download).suggestedFilename()).toBe("menu-items-template.csv")

  // A row to fix: listed by its Excel row number with the backend's words; Import stays off.
  await choose(page, "Menu items", "menu.csv", BAD_MENU)
  await card(page, "Menu items").getByRole("button", { name: "Check file" }).click()
  const errors = card(page, "Menu items").getByRole("table", { name: "Errors" })
  await expect(errors.getByRole("row").nth(1)).toHaveText("3SELLING PRICE VAT INCL is missing")
  await expect(card(page, "Menu items").getByRole("button", { name: "Import" })).toBeDisabled()

  // Fixed: no errors, the notes as information, then Import with the same bytes.
  await choose(page, "Menu items", "menu.csv", GOOD_MENU)
  await card(page, "Menu items").getByRole("button", { name: "Check file" }).click()
  await expect(card(page, "Menu items").getByText(/No problems found/)).toBeVisible()
  await expect(card(page, "Menu items").getByRole("note", { name: "Notes" })).toContainText("POPUPS isn't imported")
  await expect(card(page, "Menu items").getByTestId("import-counts")).toHaveText("3 rows: 2 to create, 0 to update, 0 unchanged, 1 skipped.")
  await card(page, "Menu items").getByRole("button", { name: "Import" }).click()
  await expect(card(page, "Menu items").getByRole("status")).toHaveText("Imported.")
  await expect(card(page, "Menu items").getByTestId("import-counts")).toHaveText("Imported 3 rows: 2 created, 0 updated, 0 unchanged, 1 skipped.")
  await expect(card(page, "Menu items").getByRole("note", { name: "Notes" })).toContainText("modifier row (MODIFY) skipped")

  expect(imports.calls.map((call) => `${call.step} ${call.type}`)).toEqual(["validate menu-items", "validate menu-items", "apply menu-items"])
  expect(imports.calls[2].file, "Import sends the file that was checked").toBe(imports.calls[1].file)
  expect(imports.calls[2].file).toBe(GOOD_MENU)
})

test("a staff import's set-up links: once, copyable, kept nowhere, gone after a reload", async ({ context, page }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  await mockApi(context)
  await mockImports(context)
  const consoleLines: string[] = []
  page.on("console", (message) => consoleLines.push(message.text()))
  await signInAndOpen(page)

  await choose(page, "Staff", "staff.csv", STAFF)
  await card(page, "Staff").getByRole("button", { name: "Check file" }).click()
  await expect(card(page, "Staff").getByText(/No problems found/)).toBeVisible()
  await card(page, "Staff").getByRole("button", { name: "Import" }).click()
  await expect(card(page, "Staff").getByLabel("Set-up link for Thandi Mokoena")).toHaveValue(new RegExp(TOKENS[0]))
  await expect(card(page, "Staff").getByLabel("Set-up link for Sipho Dlamini")).toHaveValue(new RegExp(TOKENS[1]))
  await expect(card(page, "Staff").getByRole("note")).toContainText("shown only now")

  await card(page, "Staff").getByRole("button", { name: "Copy all" }).click()
  await expect(card(page, "Staff").getByRole("button", { name: "Copied all" })).toBeVisible()
  const clipboard = await page.evaluate(() => navigator.clipboard.readText())
  expect(clipboard).toContain(`Thandi Mokoena: http://127.0.0.1:3200/invite#t=${TOKENS[0]}`)
  expect(clipboard).toContain(`Sipho Dlamini: http://127.0.0.1:3200/invite#t=${TOKENS[1]}`)

  const whileShown = await kept(page, context)
  for (const token of TOKENS) expect(whileShown, "a set-up link in browser storage, cookies or the address").not.toContain(token)
  expect(whileShown, "the file's contents kept").not.toContain("thandi@e2e.test")

  await page.reload()
  await expect(page.getByRole("heading", { name: "Import data", level: 1 })).toBeVisible()
  const html = await page.content()
  for (const token of TOKENS) {
    expect(html).not.toContain(token)
    expect(await kept(page, context)).not.toContain(token)
    expect(consoleLines.join("\n"), "a set-up link in the console").not.toContain(token)
  }
})

test("offline: import needs a connection; nothing is sent or queued", async ({ context, page }) => {
  await mockApi(context)
  const imports = await mockImports(context)
  await signInAndOpen(page)

  await context.setOffline(true)
  await expect(page.getByText(/Import needs a connection\. Nothing is saved or queued while offline/)).toBeVisible()
  await choose(page, "Locations", "locations.csv", "NAME,KIND,SORT ORDER\ne2e-store,SECONDARY,\n")
  await expect(card(page, "Locations").getByRole("button", { name: "Check file" })).toBeDisabled()
  await expect(card(page, "Locations").getByRole("button", { name: "Download template" })).toBeDisabled()
  const offlineState = await kept(page, context)
  expect(offlineState, "the file queued or kept").not.toContain("e2e-store")

  await context.setOffline(false)
  await expect(page.getByText(/Import needs a connection/)).toHaveCount(0)
  expect(imports.calls, "nothing sent while offline").toEqual([])
  await card(page, "Locations").getByRole("button", { name: "Check file" }).click()
  await expect(card(page, "Locations").getByText(/No problems found/)).toBeVisible()
  expect(imports.calls.map((call) => call.step)).toEqual(["validate"])
})
