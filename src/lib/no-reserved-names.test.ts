// T3-3: the platform's reserved customer names live in the backend only (CustomerNames.RESERVED, the platform
// database's check, the stack's scripts). The portal's form checks the slug's format and shows RESERVED_SLUG from the
// backend's answer. This fails if a source file under src lists reserved names: four or more of these, each in quotes.
// Tests and mocks may use them as data. ("admin" alone is the portal's own address label, src/lib/portal.ts.)
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

const SRC = join(__dirname, "..")
const NAMES = ["admin", "api", "www", "portal", "platform", "app", "auth", "login", "sso", "status", "mail", "static", "cdn", "assets", "help", "support", "docs", "billing", "internal"]
const LIMIT = 4

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === "__mocks__" ? [] : sourceFiles(path)
    if (!/\.(ts|tsx|mjs|js)$/.test(name) || /\.test\.|test-fixtures|mock/i.test(name)) return []
    return [path]
  })
}

function quotedNames(text: string): string[] {
  return NAMES.filter((name) => new RegExp(`["'\`]${name}["'\`]`).test(text))
}

describe("no reserved-name list in the frontend", () => {
  const files = sourceFiles(SRC).map((path) => ({ path: relative(SRC, path).replace(/\\/g, "/"), text: readFileSync(path, "utf8") }))

  it("scans the app's source, the portal's form included", () => {
    expect(files.length).toBeGreaterThan(50)
    expect(files.some((file) => file.path === "lib/portal-customers.ts")).toBe(true)
  })

  it(`no file quotes ${LIMIT} or more of the reserved names`, () => {
    const offenders = files.flatMap(({ path, text }) => {
      const found = quotedNames(text)
      return found.length >= LIMIT ? [`${path}: ${found.join(", ")}`] : []
    })
    expect(offenders).toEqual([])
  })

  it("would catch a list", () => {
    expect(quotedNames(`const RESERVED = ["www", "api", 'cdn', \`billing\`]`)).toHaveLength(LIMIT)
  })
})
