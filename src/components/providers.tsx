"use client";

import { type ReactNode, useEffect } from "react";
import { usePathname } from "next/navigation";
import { AuthProvider } from "@/contexts/auth-context";
import { Toaster } from "@/components/ui/toaster";
import { CustomerStatusGate } from "@/components/customer/customer-status-gate";
import { useCustomerBranding } from "@/hooks/use-customer-branding";
import { loadCustomerBranding } from "@/lib/customer-branding";
import { subscribeCustomerStatus } from "@/lib/customer-status";
import { isPortalPath } from "@/lib/portal";

export function Providers({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { name } = useCustomerBranding();
  // T3-1: the vendor portal's pages (shown only at the portal's address, src/middleware.ts) belong to no customer: no
  // customer branding or name in the tab, no customer status screens, no staff sign-in.
  const isPortal = isPortalPath(pathname);
  // T1-8: the customer's name, fetched until one call succeeds: on load, then again when the browser is back online
  // or the customer's status changes (a suspension or an outage ends). The tab shows it on every customer route.
  useEffect(() => {
    if (isPortal) return;
    const load = () => void loadCustomerBranding();
    load();
    window.addEventListener("online", load);
    const unsubscribe = subscribeCustomerStatus(load);
    return () => {
      window.removeEventListener("online", load);
      unsubscribe();
    };
  }, [isPortal]);
  useEffect(() => {
    if (!isPortal) document.title = name;
  }, [isPortal, name, pathname]);

  if (isPortal) return <>{children}</>;
  // Public pages outside the app's auth: the order board, and the invite page (T0-6b: no auth client, no bearer
  // token and no refresh may run where an invite token is handled).
  const isPublicRoute = pathname === "/board" || pathname === "/invite";

  // T1-3: every screen, public ones included, shows a suspended customer, an unknown address and (away from the POS)
  // an unavailable one.
  if (isPublicRoute) {
    return <CustomerStatusGate>{children}</CustomerStatusGate>;
  }

  return (
    <CustomerStatusGate>
      <AuthProvider>
        {children}
        <Toaster />
      </AuthProvider>
    </CustomerStatusGate>
  );
}
