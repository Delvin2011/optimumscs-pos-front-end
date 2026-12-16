import { refusalWords } from "@/lib/portal-customers"

/** T3-3: a refusal from the portal API in words, its code beside them (also for codes without words of their own). */
export function RefusalText({ code, id }: { code: string | null; id?: string }) {
  return (
    <p id={id} role="alert" className="text-sm text-destructive">
      {refusalWords(code)}
      {code && <span className="ml-1 font-mono text-xs text-muted-foreground">({code})</span>}
    </p>
  )
}
