# The vendor portal's screens (T3-3)

OptimumSCS operators manage customers in the vendor portal at `https://admin.pos.localhost` (later
`https://admin.pos.optimumscs.co.za`): a list of customers, a new customer, each customer's page with its actions, and
the audit log. The screens sit on T3-1's portal shell (`docs/2026-11-24-relative-api.md`, section 14) and use the
backend's T3-2 API exactly as built (the backend's `docs/2026-12-01-customer-management.md`, section 1;
`docs/2026-11-30-operator-sign-in.md` for the session, CSRF and the recent sign-in). The backend decides every rule;
the frontend checks only the slug's format and shows each refusal in words.

Code: `src/app/portal/(operator)/` (the pages), `src/components/portal/` (the frame, the dialogs),
`src/lib/portal-customers.ts` (the answers' shapes, the words, the slug's format, polling).

## 1. The screens and what each calls

Every page is inside the signed-in frame (`portal-shell.tsx`): `GET /api/portal/me` (`{name, email, baseDomain}`;
it sets `XSRF-TOKEN`), a header with the operator's name and **Sign out**, and a nav, **Customers** and **Audit log**.
The page renders only once the operator is known, and reads it with `usePortalOperator()`. Every call goes through `apiFetch` (`usePortalCall`): never cached, `X-XSRF-TOKEN` on
every write.

| Screen | Address | Calls |
|---|---|---|
| Customers | `/portal` | `GET /api/portal/customers` on opening and on **Refresh**, never polled. Each row: name (to its page) and slug, address (opens the customer's site), status in words, schema version (and the app's when different), the open request (`PROVISION RUNNING (SCHEMA)`) or else the last run (`action: outcome, time`, its message), checklist `done of total`. **New customer** |
| New customer | `/portal/customers/new` | `POST /api/portal/customers` `{slug, name, firstAdminName, firstAdminEmail}`. The slug's format is checked before sending; a live preview of the address. 202: the customer's page. A refusal: in words next to its field |
| A customer | `/portal/customers/<slug>` | `GET /api/portal/customers/<slug>`: status, address, schema version, the checklist (seven items, done or not, counts where given, "up to a minute old", or "couldn't be read"), the provisioning requests and the runs, newest first as the backend sends them. The actions below |
| Audit log | `/portal/audit` | `GET /api/portal/audit?page=N&size=50`, newest first: time, operator (name and email; the email alone; none for a sign-in that failed before Microsoft proved who it was), action, target, result, the reason code or the operator's own words. **Newer** / **Older** by `hasMore`, **Refresh** |

**The actions** on a customer's page (`POST /api/portal/customers/<slug>/<action>`), each confirmed in one dialog
(`action-dialog.tsx`), the refusal in words there; after one, the page is read again:

| Button | Action | Shown | Confirmation |
|---|---|---|---|
| Retry | `retry` (202) | The newest PROVISION request FAILED and none is open | |
| Suspend | `suspend` `{reason}` | Not suspended | A reason (kept in the audit log) |
| Reactivate | `reactivate` | Suspended | |
| Run database update | `update-database` (202) | Always | |
| First admin's link | `first-admin-invite` | Always | |
| Archive | `archive` `{reason}` | Always | A reason, and the customer's slug typed exactly |

None once the customer is ARCHIVED. Which status allows which action is the backend's: a button shown at the wrong
time is refused with `WRONG_STATUS` (and the like), in words.

**The address preview.** `<slug>.<baseDomain>`, `baseDomain` from `GET /api/portal/me` (the backend's
`app.customers.base-domain`), on the scheme and port the portal is reached by; no preview without it. Once created,
the backend's own address is shown. The list and the customer's page link the backend's `address` (a host
name) on the portal's scheme and port.

## 2. Refusals in words

One map (`refusalWords` in `src/lib/portal-customers.ts`); the code is always shown beside the words, also for a code
without words of its own ("The portal refused this.").

| Code | Words |
|---|---|
| `INVALID_SLUG` | The address name must be 3-40 lower-case letters, digits and single hyphens, starting and ending with a letter or digit. |
| `RESERVED_SLUG` | This name is reserved for the platform's own addresses. Choose another. |
| `SLUG_TAKEN` | A customer already has this name. Choose another. |
| `ADDRESS_TAKEN` | This address already belongs to another customer. Choose another name. |
| `INVALID_NAME` | The customer's name is required (at most 200 characters). |
| `INVALID_FIRST_ADMIN_NAME` | The first admin's name is required (at most 255 characters). |
| `INVALID_FIRST_ADMIN_EMAIL` | The first admin's email isn't a valid email address. |
| `INVALID_REASON` | A reason is required (at most 500 characters). |
| `WRONG_STATUS` | This can't be done while the customer has its current status. |
| `REQUEST_OPEN` | The provisioning worker is still busy with a request for this customer. Try again when it has finished. |
| `NO_DATABASE` | This customer has no database yet. |
| `NOTHING_TO_RETRY` | Provisioning hasn't failed, so there is nothing to retry. |
| `NO_FIRST_ADMIN` | This customer has no first admin waiting to set up their sign-in. |
| `FIRST_ADMIN_SET_UP` | An admin has already signed in. More admins are added from the customer's own staff screen. |
| `CUSTOMER_NOT_FOUND` | There is no such customer. |
| `RECENT_SIGN_IN_REQUIRED` | For safety, this needs a sign-in within the last 10 minutes. Sign in again: you'll come back to this page. Then do it again. |
| `REFUSED` | The platform refused this change. (In the backend's code, not its doc: a status change `PlatformCustomers` refused) |
| `INVALID_PAGE` | That page of the audit log can't be shown. (In the backend's code, not its doc) |

The create refusals go next to their field (the four slug codes next to the address name). **No reserved-name list in
the frontend:** the backend keeps it (`CustomerNames.RESERVED`, the platform database's check, the stack's scripts);
`src/lib/no-reserved-names.test.ts` fails if a source file lists them.

## 3. Following provisioning

A customer's page asks for that customer again **every 3 s**, each time after the last answer (never overlapping),
while it is PROVISIONING with an open request (QUEUED or RUNNING). It stops when the customer is ACTIVE (or any other
status), when the request has ended (FAILED: the stage and message are shown, and Retry), when the operator leaves the
page, when the session ends, and after **10 minutes** ("Still provisioning after 10 minutes … the provisioning worker
may be stopped"; **Refresh** starts again). A failed check keeps the last answer on screen and tries again. The list
is never polled. A database update (an open MIGRATE request on an ACTIVE customer) isn't followed: **Refresh**.

3 s is below the worker's own 5 s poll, so each stage shows without lag; the backend's checklist counts are kept for
60 s, so polling doesn't reach the customer's database each time.

## 4. The first admin's link

`POST …/first-admin-invite` answers `{link, expiresAt}` once (`Cache-Control: no-store`). The page keeps it only in
its own state while the dialog (`first-admin-link-dialog.tsx`) is open: the link in a read-only field, **Copy**, its
expiry and a warning that it won't be shown again. Closing the dialog, leaving or refreshing the page loses it for
good; the operator can get a new one, and the earlier one then stops working. It is never put in localStorage,
sessionStorage, IndexedDB, Cache Storage, a cookie, the address bar, history or a log line (tested in Vitest and in a
real browser). Send it to the first admin over a private channel (the backend's first-admin doc, section 3).

## 5. Session, recent sign-in, CSRF

- **The session ended** (any 401 other than below): the sign-in page. **Not an operator** (403): the not-authorised
  page. Both from any call, polling included.
- **`RECENT_SIGN_IN_REQUIRED`** (401, archive today): the dialog explains why and offers **Sign in again**, a link to
  the backend's `details.signInUrl` (only a path on this site; otherwise the portal's own `?fresh=true` sign-in), so
  Microsoft asks for the account again. The backend's `signInUrl` carries the page the refused request came from
  (`&returnTo=/portal/customers/<slug>`, from the browser's `Referer`), so the sign-in brings the operator back to that
  page. The action is **not** repeated by itself: back on the page, the operator does it again.
- **CSRF:** `apiFetch` sends the `XSRF-TOKEN` cookie's value as `X-XSRF-TOKEN` on every write (T3-1).

## 6. Tests

| Test | Proves |
|---|---|
| `src/lib/portal-customers.test.ts` | The paths; every code's words and field; the slug's format (good and bad, reserved names left to the backend); a customer's address as a link; when to poll; a failed provisioning |
| `src/lib/no-reserved-names.test.ts` | No source file lists the reserved names |
| `src/components/portal/portal-shell.test.tsx` | The frame: the operator (and its `baseDomain`, shared with the pages), sign-out with `_csrf`, the nav, 401 / 403 / unreachable; `usePortalCall` (no-store, CSRF, 401, 403, `RECENT_SIGN_IN_REQUIRED` back to the caller) |
| `src/app/portal/(operator)/customers.test.tsx` | The list (every column, loaded once and on Refresh only) and the form (format only, the preview from `baseDomain` and none without it, 202, each refusal next to its field, `RESERVED_SLUG` from the backend) |
| `src/app/portal/(operator)/customer.test.tsx` | A customer's page and its polling (only while provisioning; stops on ACTIVE, FAILED, leaving, 401, 10 minutes) |
| `src/app/portal/(operator)/customer-actions.test.tsx` | Each action with success and refusal; reason and typed slug; the recent sign-in to `signInUrl` as given (`returnTo` included), not repeated, nor on coming back; the link once, copyable, stored nowhere |
| `src/app/portal/(operator)/audit.test.tsx` | The audit log: columns, paging, refusal |
| `src/middleware.test.ts` | The new pages served at the portal's address, a 404 at a customer's |
| `e2e/portal-customers.spec.ts` | In a real browser, the API mocked with state: a full onboarding (create, ACTIVE, the link once and in no browser storage, suspend, reactivate, archive after a recent sign-in that comes back to the customer's page (the archive's `Referer` is that page) without repeating it, the audit log, CSRF on every write); a failed provisioning and Retry; the list never polled |
| `e2e/portal.spec.ts` | T3-1's checks, the list at `/portal`, the new pages a 404 at a customer's address |
| The stack spec's portal test | Signed out: the new pages go to sign-in, the customer and audit API 401, a create without a session or token refused; the new pages and the API an empty 404 at both customers (`docs/2026-11-25-customer-responses.md`, section 8) |

## 7. The owner's check on the local stack

Signing in needs a person at Microsoft (MFA), so no test does it. With a throwaway customer:

**Before.**
1. The backend repository has T3-2 (customer management and the provisioning worker); its `devstack/stack.env` has
   `PORTAL_ENABLED=true`, the Entra settings (T3-1) and `PROVISIONER_DB_PASSWORD` (a password of its own).
2. This repository is on the branch to check, nothing uncommitted. Run the backend's `.\devstack\scripts\up.ps1`; it
   builds the frontend from this repository and starts the provisioner beside the backend.
3. `.\devstack\scripts\status.ps1`: the portal answers 401 signed out, and the queue and the worker are shown.

**Onboard.**
4. Open `https://admin.pos.localhost`, **Sign in with Microsoft**: the customer list, your name in the header.
5. **New customer.** Address name `www`, the other fields filled: refused, "This name is reserved for the platform's
   own addresses" `(RESERVED_SLUG)` next to the address name. Then address name `chk-<today's date>` (for example
   `chk-20261201`): the preview shows `https://chk-20261201.pos.localhost`. Customer name "Check customer", first
   admin's name your own, first admin's email one you can receive mail for or a made-up one (the link is copied, not
   emailed). **Create customer.**
6. The customer's page: "Being set up: PROVISION …", the stage changing; within about a minute **Active**, the
   checklist "2 of 7 done", the requests and runs listed (`PROVISION_ACTIVATE` SUCCEEDED). If it shows "Provisioning
   failed", read the stage and message, fix the cause, press **Retry**.
7. **First admin's link → Get the link.** The link with **Copy** and the warning. Copy it, then **Done**. Refresh the
   page: the link isn't shown again. The checklist shows "First admin invited".
8. Open the link in a **private window**: set a password ("You're all set") → **Sign in** → `/login` with the email
   filled in → sign in: the customer's dashboard at `https://chk-20261201.pos.localhost`, with its name. Back in the
   portal, **Refresh**: "Invite accepted" (counts can be up to a minute old).

**Suspend, reactivate, archive.**
9. **Suspend**, reason "Owner's check": the status is Suspended. In the private window, reload: "This service is
   currently unavailable for this site."
10. **Reactivate**: Active. The private window, **Try again** (or reload): the customer's screens again.
11. **Archive**, reason "Owner's check", type the slug. If your sign-in is older than 10 minutes, the dialog asks you to
   sign in again: **Sign in again**, Microsoft asks for your account, and you come back to this customer's page;
   archive again (it isn't repeated by itself). The status is Archived, and no actions remain. The
   private window, reload: "This address isn't set up." (within the directory's refresh, 30 s).

**The audit log.**
12. **Audit log**: newest first, with your name: `CUSTOMER_ARCHIVE` SUCCEEDED with "Owner's check" (and a REFUSED one
   with `RECENT_SIGN_IN_REQUIRED` if step 11 asked), `CUSTOMER_REACTIVATE`, `CUSTOMER_SUSPEND` with "Owner's check",
   `FIRST_ADMIN_INVITE`, `CUSTOMER_CREATE` SUCCEEDED and `CUSTOMER_CREATE` REFUSED `RESERVED_SLUG`, and your `SIGN_IN`.

**After.** The archived customer's database, logins and secrets are kept (deleting is not part of T3) and its
address no longer answers; it stays in the list as Archived. Use a new `chk-` name for each check.

## 8. Open items

- **Codes not translated:** request kinds and states, run stages and outcomes, audit actions and results are shown as
  the backend's codes (the portal is for operators).
