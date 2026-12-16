import type { ReactNode } from "react"
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card"
import { PORTAL_NAME } from "@/lib/portal"

// T3-1: the portal's sign-in and not-authorised pages: one card in the middle of the page, as the app's sign-in.
export function PortalPanel({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center p-6 md:p-10">
      <div className="w-full max-w-sm">
        <p className="mb-4 text-center text-sm font-medium text-muted-foreground">{PORTAL_NAME}</p>
        <Card>
          <CardHeader>
            <h1 className="text-2xl font-semibold leading-none tracking-tight">{title}</h1>
            <CardDescription>{description}</CardDescription>
          </CardHeader>
          <CardContent>{children}</CardContent>
        </Card>
      </div>
    </main>
  )
}
