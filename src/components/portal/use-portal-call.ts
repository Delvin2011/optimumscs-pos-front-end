"use client"

import { useCallback } from "react"
import { useRouter } from "next/navigation"
import { errorCode } from "@/lib/api-error"
import { apiFetch } from "@/lib/api-fetch"
import { PORTAL_NOT_AUTHORISED, PORTAL_SIGN_IN } from "@/lib/portal"
import { RECENT_SIGN_IN_REQUIRED } from "@/lib/portal-customers"

/**
 * T3-3: every call of the portal's signed-in pages. Through apiFetch (X-XSRF-TOKEN on writes, T3-1), never cached.
 * The session ended (401, other than RECENT_SIGN_IN_REQUIRED, which the action's dialog explains): the sign-in page;
 * not an operator (403): the not-authorised page; both answer null. Every other answer goes back to the caller, and a
 * network failure throws.
 */
export function usePortalCall() {
  const router = useRouter()
  return useCallback(
    async (path: string, init?: RequestInit): Promise<Response | null> => {
      const res = await apiFetch(path, { cache: "no-store", ...init })
      if (res.status === 401 && (await errorCode(res)) !== RECENT_SIGN_IN_REQUIRED) {
        router.replace(PORTAL_SIGN_IN)
        return null
      }
      if (res.status === 403) {
        router.replace(PORTAL_NOT_AUTHORISED)
        return null
      }
      return res
    },
    [router],
  )
}

/** A JSON POST (an action or a create). */
export function postJson(body?: unknown): RequestInit {
  return body === undefined
    ? { method: "POST" }
    : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
}
