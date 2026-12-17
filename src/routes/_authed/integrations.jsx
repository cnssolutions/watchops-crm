import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import PageHeader from "@/components/crm/PageHeader";
import TeamRoles from "@/components/crm/integrations/TeamRoles";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/AuthContext";
import { Button } from "@/components/ui/button";
import { checkSaleshandy, runSaleshandyTest } from "@/lib/fns-saleshandy";
import { getIntegrationStatus } from "@/lib/fns-misc";

export const Route = createFileRoute("/_authed/integrations")({
  head: () => ({ meta: [{ title: "Integrations · Marketing CRM" }] }),
  component: Integrations,
});

const when = (t) => (t ? new Date(t).toLocaleString("en-US") : "Never");

function Card({ title, state, detail, last }) {
  const tone = { connected: "default", ready: "secondary", off: "destructive" }[state];
  const label = { connected: "Connected", ready: "Configured, no activity yet", off: "Not connected" }[state];
  return (
    <div className="rounded-2xl border bg-card p-5">
      <div className="flex items-center justify-between"><h2 className="font-semibold">{title}</h2><Badge variant={tone}>{label}</Badge></div>
      <p className="mt-2 text-sm text-muted-foreground">{detail}</p>
      <p className="mt-2 text-xs">Last sync: <b>{when(last)}</b></p>
    </div>
  );
}

function Integrations() {
  const { user } = useAuth();
  const get = useServerFn(getIntegrationStatus);
  const { data } = useQuery({ queryKey: ["integration-status"], queryFn: () => get(), retry: false });
  const check = useServerFn(checkSaleshandy);
  const run = useServerFn(runSaleshandyTest);
  const connection = useMutation({ mutationFn: () => check() });
  const test = useMutation({ mutationFn: () => run({ data: { confirmOwnedInbox: true } }) });
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const st = (set, last) => (!set ? "off" : last ? "connected" : "ready");
  const endpoints = [
    ["GET", "/api/worker/sends/pending"],
    ["POST", "/api/worker/sends/{id}/result"],
    ["POST", "/api/worker/events"],
    ["POST", "/api/events/seller"],
  ];
  return (
    <div className="space-y-6">
      <PageHeader title="Integrations" subtitle="Connection status only. Secrets are stored outside the app and never shown here." />
      {!data ? <p className="text-sm text-muted-foreground">Checking connections…</p> : (
        <div className="grid gap-4 md:grid-cols-3">
          <Card title="Email worker" state={st(data.secrets.worker_token, data.last_worker_activity)} detail="Reads pending sends and posts results with a bearer token." last={data.last_worker_activity} />
          <Card title="Provider webhook" state={st(data.secrets.provider_webhook_secret, data.last_worker_activity)} detail="Delivery, bounce, complaint, opt-out and reply events, verified by HMAC signature." last={data.last_worker_activity} />
          <Card title="Seller events (The Watch Offer form)" state={st(data.secrets.seller_events_secret, data.last_seller_event)} detail="Quote events with a signature or shared secret." last={data.last_seller_event} />
        </div>
      )}
      <section className="rounded-2xl border bg-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Saleshandy</h2>
          <Badge variant={connection.data?.state === "connected" ? "default" : "secondary"}>
            {connection.data?.state === "connected" ? "API verified" : data?.secrets.saleshandy_key ? "Key configured" : "Not connected"}
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">Direct Base44 connection. Add SALESHANDY_API_KEY in your Base44 app secrets. Connection testing does not send email.</p>
        {user?.role === "admin" && <Button variant="outline" disabled={!data?.secrets.saleshandy_key || connection.isPending} onClick={() => connection.mutate()}>
          {connection.isPending ? "Checking…" : "Test connection"}
        </Button>}
        {connection.data && <p className="text-sm" role="status">{{ connected: "API connection successful.", not_configured: "Add the API key first.", authorization_failed: "Key rejected or API access not enabled.", unavailable: "Connection could not be verified. See diagnostic results below.", rate_limited: "Saleshandy rate limit reached. Wait before retrying.", unexpected_response: "Unexpected API response." }[connection.data.state]}</p>}
        {connection.data?.attempts?.map(a => <p key={a.endpoint} className="text-xs text-muted-foreground">{a.endpoint}: {a.detail}</p>)}
        {connection.isError && <p className="text-sm text-destructive" role="alert">Connection check failed.</p>}
        <p className="text-xs">Webhook: {origin}/api/public-routes/saleshandy/webhook</p>
        <p className="text-xs">Webhook secret: {data?.secrets.saleshandy_webhook ? "Configured" : "Not configured"} · Owned-inbox test: {data?.secrets.saleshandy_test_ready ? "Configured" : "Disabled"}</p>
        {user?.role === "admin" && data?.secrets.saleshandy_test_ready && <Button disabled={test.isPending || test.isSuccess} onClick={() => {
          if (window.confirm("Enroll only the configured, approved test recipient you own?")) test.mutate();
        }}>Enroll owned-inbox test</Button>}
        {test.data && <p className="text-sm" role="status">{test.data.state === "reconcile" ? "Outcome uncertain. Stop and reconcile in Saleshandy; do not retry." : "Test status: " + test.data.state}</p>}
        {test.isError && <p className="text-sm text-destructive" role="alert">Test blocked or failed. Check setup before retrying.</p>}
        <p className="text-xs text-muted-foreground">Production automation is disabled.</p>
      </section>
      <section className="rounded-2xl border bg-card p-5">
        <h2 className="mb-2 font-semibold">Endpoints</h2>
        <ul className="space-y-1 font-mono text-xs">{endpoints.map(([m, p]) => <li key={p}><b>{m}</b> {origin}{p}</li>)}</ul>
      </section>
      {user?.role === "admin" && <TeamRoles />}
    </div>
  );
}