"use client"

import { type FormEvent, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { usePortalOperator } from "@/components/portal/portal-shell"
import { RefusalText } from "@/components/portal/refusal-text"
import { postJson, usePortalCall } from "@/components/portal/use-portal-call"
import { readApiError } from "@/lib/api-error"
import { PORTAL_HOME, portalCustomerPage } from "@/lib/portal"
import {
  type Accepted,
  CUSTOMERS_API,
  type NewCustomer,
  type NewCustomerField,
  SLUG_MAX,
  customerAddressUrl,
  refusalField,
  slugFormatProblem,
} from "@/lib/portal-customers"

const EMPTY: NewCustomer = { slug: "", name: "", firstAdminName: "", firstAdminEmail: "" }

const FIELDS: { key: NewCustomerField; label: string; type?: string; hint?: string }[] = [
  { key: "slug", label: "Address name", hint: `Lower-case letters, digits and single hyphens, 3-${SLUG_MAX} characters.` },
  { key: "name", label: "Customer name" },
  { key: "firstAdminName", label: "First admin's name" },
  { key: "firstAdminEmail", label: "First admin's email", type: "email" },
]

type Problem = { field: NewCustomerField | null; code: string | null } | { field: "slug"; format: string } | { unreachable: true }

// T3-3: a new customer (POST /portal/customers). The form checks the slug's format only; every other rule (reserved
// and taken names, the name and email) is the backend's, whose refusal is shown in words next to its field. On 202
// the customer's page, where provisioning is followed.
export default function NewCustomerPage() {
  const call = usePortalCall()
  const router = useRouter()
  const [form, setForm] = useState<NewCustomer>(EMPTY)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [busy, setBusy] = useState(false)
  const baseDomain = usePortalOperator()?.baseDomain
  const [where, setWhere] = useState<{ protocol: string; port: string } | null>(null)

  useEffect(() => {
    setWhere({ protocol: window.location.protocol, port: window.location.port })
  }, [])

  // <slug>.<baseDomain> (the backend's), on the scheme and port this page is reached by.
  const slugProblem = form.slug ? slugFormatProblem(form.slug) : null
  const preview = where && baseDomain && form.slug && !slugProblem ? customerAddressUrl(`${form.slug}.${baseDomain}`, where) : null

  const set = (key: NewCustomerField, value: string) => {
    setForm((current) => ({ ...current, [key]: key === "slug" ? value.trim() : value }))
    setProblem(null)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const format = slugFormatProblem(form.slug)
    if (format) return setProblem({ field: "slug", format })
    setBusy(true)
    setProblem(null)
    try {
      const body: NewCustomer = {
        slug: form.slug,
        name: form.name.trim(),
        firstAdminName: form.firstAdminName.trim(),
        firstAdminEmail: form.firstAdminEmail.trim(),
      }
      const res = await call(CUSTOMERS_API, postJson(body))
      if (!res) return
      if (res.status === 202) {
        const accepted = (await res.json()) as Accepted
        return router.push(portalCustomerPage(accepted.slug || body.slug))
      }
      const { code } = await readApiError(res)
      setProblem({ field: refusalField(code), code })
    } catch {
      setProblem({ unreachable: true })
    } finally {
      setBusy(false)
    }
  }

  const problemFor = (field: NewCustomerField | null) => {
    if (!problem || "unreachable" in problem || problem.field !== field) return null
    const id = `${field ?? "form"}-problem`
    return "format" in problem ? (
      <p id={id} role="alert" className="text-sm text-destructive">
        {problem.format}
      </p>
    ) : (
      <RefusalText id={id} code={problem.code} />
    )
  }

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <h1 className="text-2xl font-semibold leading-none tracking-tight">New customer</h1>
        <CardDescription>The customer is set up in the background; its page shows the progress.</CardDescription>
      </CardHeader>
      <CardContent>
        <form noValidate onSubmit={(event) => void submit(event)} className="space-y-4">
          {problem && "unreachable" in problem && (
            <p role="alert" className="text-sm text-destructive">
              Can&apos;t reach the portal right now. Try again.
            </p>
          )}
          {problemFor(null)}
          {FIELDS.map(({ key, label, type, hint }) => {
            const fieldProblem = problemFor(key)
            return (
              <div key={key} className="space-y-1">
                <Label htmlFor={key}>{label}</Label>
                <Input
                  id={key}
                  type={type ?? "text"}
                  value={form[key]}
                  autoComplete="off"
                  aria-invalid={fieldProblem ? true : undefined}
                  aria-describedby={fieldProblem ? `${key}-problem` : undefined}
                  onChange={(event) => set(key, event.target.value)}
                />
                {key === "slug" && (
                  <p className="text-xs text-muted-foreground">
                    {preview ? (
                      <>
                        Address: <span className="font-mono">{preview}</span>
                      </>
                    ) : (
                      (slugProblem ?? hint)
                    )}
                  </p>
                )}
                {fieldProblem}
              </div>
            )
          })}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? "Creating…" : "Create customer"}
            </Button>
            <Button asChild variant="outline">
              <Link href={PORTAL_HOME}>Cancel</Link>
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
