import { Link } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TableCell, TableRow } from "@/components/ui/table";
import ConfirmDelete from "@/components/crm/ConfirmDelete";
import { humanize } from "@/lib/crm-constants";
import { can } from "@/lib/permissions";
import { saveCampaign, transitionCampaign } from "@/lib/fns-email";
import { useAction } from "@/lib/use-action";

export default function CampaignRow({ c, user, ownerName, counts }) {
  const keys = ["campaigns"];
  const move = useAction(transitionCampaign, { keys, success: "Campaign updated" });
  const verify = useAction(saveCampaign, { keys, success: "List source updated" });
  const approver = can(user, "campaign_approve");
  const selfCreated = user?.id === c.author_id;
  const approvalText =
    c.status === "approved" ? `Approved ${c.approval_at ? new Date(c.approval_at).toLocaleDateString("en-US") : ""}` :
    c.status === "pending_approval" ? (!c.list_source_verified ? "Blocked: list not verified" : selfCreated ? "Needs a different approver" : "Ready to approve") :
    "Not submitted";
  const m = (to, label, variant = "outline") => <Button size="sm" variant={variant} disabled={move.isPending} onClick={() => move.mutate({ id: c.id, to })}>{label}</Button>;
  return (
    <TableRow>
      <TableCell className="font-medium"><Link to="/campaign/$id" params={{ id: c.id }} className="underline-offset-2 hover:underline">{c.name}</Link></TableCell>
      <TableCell className="max-w-48 text-sm">
        <div className="truncate">{c.list_source || "—"}</div>
        <Badge variant={c.list_source_verified ? "default" : "secondary"} className="mt-1">{c.list_source_verified ? "Verified" : "Not verified"}</Badge>
      </TableCell>
      <TableCell className="text-sm">{ownerName}</TableCell>
      <TableCell><Badge variant="secondary">{humanize(c.status)}</Badge></TableCell>
      <TableCell className="text-sm">{approvalText}</TableCell>
      <TableCell className="text-sm tabular-nums">{counts.queued} / {counts.delivered} / {counts.replied}</TableCell>
      <TableCell>
        <div className="flex flex-wrap gap-1">
          {approver && c.status !== "archived" && <Button size="sm" variant="outline" onClick={() => verify.mutate({ id: c.id, brand_id: c.brand_id, name: c.name, channel: c.channel, list_source: c.list_source, list_source_verified: !c.list_source_verified })}>{c.list_source_verified ? "Unverify" : "Verify list"}</Button>}
          {c.status === "draft" && m("pending_approval", "Submit")}
          {["pending_approval", "paused"].includes(c.status) && approver && m("approved", c.status === "paused" ? "Resume" : "Approve", "default")}
          {c.status === "approved" && m("paused", "Pause")}
          {c.status !== "archived" && c.status !== "approved" && m("archived", "Archive", "ghost")}
          {can(user, "campaigns") && c.status !== "approved" && <ConfirmDelete entity="Campaign" id={c.id} label={c.name} keys={keys} />}
        </div>
      </TableCell>
    </TableRow>
  );
}