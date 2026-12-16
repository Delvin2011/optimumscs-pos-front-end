# The Import page (T3-4)

A customer's admin loads the site's data from CSV files at **Settings › Import data** (`/import`): locations, meal periods,
stock items, menu items, recipes and staff. The backend reads every file and applies every rule (its
`docs/2026-12-01-csv-import.md`); the page sends the file and shows the answer. It keeps no CSV parsing and no copy of
a rule.

Code: `src/app/import/page.tsx`, `src/components/import/` (one card per type; the staff links), `src/lib/imports.ts`
(the types in order, the calls, the answer's shape).

## 1. The page

- **Admins only.** The sidebar shows "Import data" to ADMIN only (in the Settings group). Anyone else who opens `/import` is
  sent to their own landing page, as on the other admin pages; a 403 from any call shows "Only an admin can import
  data." Not on the till, kitchen, bar or board (it is a back-office page), and a 404 at the portal's address.
- **At the top:** import in the order below (each file can name what the ones before it made); check first, nothing
  is saved; importing the same file again is safe; Excel's **Save As → "CSV UTF-8 (Comma delimited)"**; tills aren't
  imported (each till is registered from its own browser, Settings › Till registration).
- **One card per type, in the backend's order:** Locations, Meal periods, Stock items, Menu items, Recipes, Staff.
  Each: a line naming its columns and what isn't imported, **Download template**, **Choose file**, **Check file**,
  **Import**.
- **Online only.** With the browser offline: "Import needs a connection. Nothing is saved or queued while offline";
  the buttons are off. Nothing goes through the till's offline outbox.

## 2. What it calls

| Button | Call | Answer used |
|---|---|---|
| Download template | `GET /api/admin/imports/{type}/template` (the admin's sign-in) | The CSV (UTF-8 with a byte order mark), saved as the `Content-Disposition` name, else `{type}-template.csv` |
| Check file | `POST /api/admin/imports/{type}/validate`, multipart `file` | 200 with the answer below; nothing is saved |
| Import | `POST /api/admin/imports/{type}/apply`, multipart `file`: **the bytes read at Check file** | 200 saved, or 400 refused with every error (nothing saved). `Cache-Control: no-store` |

`{type}` is `locations`, `meal-periods`, `stock-items`, `menu-items`, `recipes` or `staff`. Check and Import are sent
with a 2-minute time limit (a 5,000-row file runs every row through the backend's services), never cached.

**The answer** (the backend's `ImportService.Response`):

```json
{
  "type": "menu-items", "applied": false, "rows": 4,
  "summary": { "create": 2, "update": 1, "unchanged": 0, "skipped": 1 },
  "errors": [ { "row": 3, "message": "SELLING PRICE VAT INCL is missing" } ],
  "notes": [ "POPUPS isn't imported: the system doesn't have choice groups yet." ],
  "invites": [ { "row": 2, "staffId": 41, "name": "…", "token": "…", "link": "https://…/invite#t=…", "expiresAt": "…" } ]
}
```

## 3. What is shown

| The answer | Shown |
|---|---|
| A check | "4 rows: 2 to create, 1 to update, 0 unchanged, 1 skipped." |
| `errors` with a row | A table, Row and Problem: the row as Excel numbers it (the header is row 1), the backend's message as it is (its column names are in it: `SORT ORDER: must be…`). "N rows need fixing." Import is off |
| `errors` with `row: null` | The whole file's problem, plainly (not UTF-8, larger than 1 MB, more than 5,000 rows) |
| `notes` | An information box (COST, POPUPS, skipped MODIFY rows), after a check and after an import; never an error, never blocks Import |
| No errors | "No problems found. Import saves exactly this file, all or nothing." Import is on |
| Import saved (200) | "Imported." and "Imported 4 rows: 2 created, 1 updated, 0 unchanged, 1 skipped.", the notes |
| Import refused (400) | "The import was refused, so nothing was saved." and its errors |
| 413 | "The file is too large. The limit is 1 MB: split it into smaller files." (over 2 MB the server's own limit answers; up to 2 MB the backend's message comes back as a file error) |
| 403 | "Only an admin can import data." |
| Another answer | "The server couldn't check (import) the file (status)." |
| No answer to Check | "Couldn't reach the server: importing needs a connection. Nothing was checked." |
| No answer to Import | "…the import may or may not have been saved. Check the file again: rows already saved show as unchanged, and importing again is safe." |

An empty file (0 bytes) isn't sent: "The file is empty." That is the only check in the browser.

**The same file.** Check file reads the file's bytes once; Import sends those bytes, so what is imported is exactly
what was checked, even if the file on disk changes in between. The bytes live only in the card's state until another
file is chosen, Import succeeds, or the page is left; never stored or logged. Choosing another file clears the check.

## 4. Staff and their set-up links

A saved staff import answers each new person's set-up link **once**. The Staff card lists them: the name, the row,
the expiry, the link in a read-only field with **Copy**, and **Copy all** (one "name: link" line each), with a warning
that they are shown only now. They live in the card's state only: never in localStorage, sessionStorage, IndexedDB,
a cache, a cookie, the address bar, history or a log. Leaving or refreshing the page loses them; a new link then
comes from the Staff screen ("send a set-up link"). The answer's separate `token` is never shown (the link carries it).
The admin sends each link privately to its person.

**Inviting an admin** needs a recent password sign-in, as on the Staff screen. The backend reports it as a row's
error ("Sign in again with your password to send a sign-in link to another admin."); the Staff card has a **Sign in
again** link (`/login?reauth=1&returnTo=/import`), after which the file is chosen again.

## 5. Tests

| Test | Proves |
|---|---|
| `src/lib/imports.test.ts` | The types in the backend's order, no tills; the calls (multipart `file`, no-store, the time limit); 200 and 400 as answers; 403, 413 and other answers; a network failure; the template's name; Copy all's text |
| `src/components/app-sidebar.import.test.tsx` | "Import" for ADMIN only |
| `src/lib/return-to.test.ts` | `/import` allowed after a password sign-in |
| `src/app/import/page.test.tsx` | The cards' order, no tills card, the notes at the top; templates; row errors and Import off; the file's own errors; 413; notes as information; check then Import with the checked bytes; a refused import; no answer; a new file clears the check; the staff links once, Copy and Copy all, stored nowhere, gone after leaving; 403; non-admins; offline |
| `e2e/import.spec.ts` | In a real browser (the import API mocked): a menu-items file with a row to fix, fixed, checked and imported with the same bytes; a staff import's links once and in no browser storage, cookie or address, gone after a reload; offline, nothing sent or queued |
| `e2e/portal.spec.ts` | `/import` a 404 at the portal's address |
| The stack spec's import test | At both customers, as their admin: every template a CSV with the byte order mark; a check of an `e2e-` locations file answering "create 1" and saving nothing (the same answer twice); tills 404. Nothing is imported (`docs/2026-11-25-customer-responses.md`, section 8) |

## 6. The owner's check on the local stack

Importing real files keeps their rows (imports never delete), so use a **throwaway customer**, not demo or
testcustomer.

**Before.**
1. The backend has T3-4 (the import API); this repository is on the branch to check, nothing uncommitted. Run the
   backend's `.\devstack\scripts\up.ps1`, then `status.ps1`.
2. In the portal (`https://admin.pos.localhost`, `docs/2026-12-01-portal-screens.md`): create a customer
   `imp-<today's date>` (for example `imp-20261201`) with your name and an email for its first admin; wait for Active;
   get the first admin's link, open it in a **private window**, set a password, and sign in at
   `https://imp-20261201.pos.localhost`. Stay in that window for the rest.

**The page.**
3. Settings › **Import data**: the six cards in order, the note that tills aren't imported, and the Excel note.
4. **Download template** on each card: six files, `locations-template.csv` … `staff-template.csv`, each with its
   header and two example rows. Open one in Excel: accents and the header intact.

**Fill and import, in order** (from the PLU master workbook; the backend's doc, section 7). For each: copy a few rows
into the template under its header (delete the example rows), **Save As → "CSV UTF-8 (Comma delimited)"**, then on
its card **Choose file → Check file**, read the counts, errors and notes, fix and check again until there are no
errors, then **Import**.

5. **Locations:** the primary location and one or two secondary ones. Before fixing, try a KIND of `MAIN` on one row:
   that row is listed with its Excel row number. After importing, **Check file** again with the same file: everything
   "unchanged".
6. **Meal periods:** two or three periods with START and END (for example Breakfast 07:00–10:00, Lunch 11:30–14:30).
7. **Stock items (Master Template):** a handful of rows, keeping the COST column: the note says COST isn't imported.
   One row with UNIT `PORTION` is refused with the units the system has; change it to `EACH`.
8. **Menu items (PLU Template):** a few items across two departments, the POPUPS column kept, and one `MODIFY` row
   (for example `NO ONION`): the notes name POPUPS and the skipped modifier; the counts show 1 skipped.
9. **Recipes (Costings and recipes):** the ingredient rows of one or two of those menu items, QUANTITY for one portion
   in the stock item's unit (140 g of a KG item is 0.140). One row naming a stock item you didn't import is refused
   ("import stock items first").
10. **Staff:** two people: a CASHIER without an email and a HEAD CHEF with an email you can use. **Import**: both
    set-up links are listed once with the warning. **Copy** one, **Copy all**, paste them somewhere private. Refresh
    the page: the links are gone. Open the HEAD CHEF's link in another private window: their set-up page.
    (Optional: a row with ROLE `ADMIN`; if the check asks for a recent password sign-in, use **Sign in again**,
    then choose the file again.)
11. **A file that isn't UTF-8:** save a template from Excel as plain "CSV (Comma delimited)" with an accented name
    (for example "Crème brûlée") and check it: "The file isn't UTF-8…", shown for the whole file.

**The result.** Open Stock › Locations, Settings › Meal periods, Stock › Inventory (Ingredient Master), Menu ›
Catalogue management and Staff: the imported rows are there; nothing was duplicated by checking or importing twice.

**After.** In the portal, archive `imp-20261201` (`docs/2026-12-01-portal-screens.md`, section 7). Use a new name for
each check.

## 7. Open items

- **Errors carry no separate column.** The backend's `{row, message}` names the file's columns inside the message;
  the page shows it as it is.
- **The recent sign-in for inviting an admin** comes as a row's message, with no code; the Staff card always offers
  **Sign in again** rather than matching the words.
- **Over 2 MB** the server's upload limit answers (expected 413) before the backend's own 1 MB message can.
- **The existing bulk uploads** (Inventory's ingredients and GRV, the component catalogue) are unchanged; moving them
  onto these imports or retiring them is a later decision (the backend's doc, section 9).
