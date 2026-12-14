import { createFileRoute } from "@tanstack/react-router";
import { requireSignedIn, AuthGateError } from "@/components/auth/AuthGate";
import AppShell from "@/components/crm/AppShell";

export const Route = createFileRoute("/_authed")({
  ssr: false,
  beforeLoad: requireSignedIn,
  errorComponent: AuthGateError,
  component: AppShell,
});