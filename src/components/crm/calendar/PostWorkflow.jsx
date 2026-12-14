import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/AuthContext";
import { postLabel } from "@/lib/crm-constants";
import { can } from "@/lib/permissions";
import { transitionPost } from "@/lib/fns-content";
import { useAction } from "@/lib/use-action";

// Draft → In review → Approved → Scheduled → Published. Approval needs a non-author.
export default function PostWorkflow({ post, onDone }) {
  const { user } = useAuth();
  const [url, setUrl] = useState("");
  const [pid, setPid] = useState("");
  const go = useAction(transitionPost, { keys: ["posts", "overview"], onDone, success: "Status updated" });
  const s = post.status;
  const isAuthor = user?.id === post.author_id;
  const step = (to, label, extra = {}) => <Button size="sm" disabled={go.isPending} onClick={() => go.mutate({ id: post.id, to, ...extra })}>{label}</Button>;
  if (s === "published") return <p className="text-sm text-muted-foreground">Published. This post is locked.</p>;
  return (
    <div className="space-y-2 rounded-xl bg-secondary p-3">
      <div className="text-sm font-medium">Status: {postLabel(s)}</div>
      <div className="flex flex-wrap gap-2">
        {s === "draft" && step("in_review", "Send for review")}
        {s === "in_review" && can(user, "content_approve") && !isAuthor && step("approved", "Approve")}
        {s === "in_review" && isAuthor && <span className="text-xs text-muted-foreground">Waiting for a reviewer other than the author.</span>}
        {s === "in_review" && step("draft", "Return to draft")}
        {s === "approved" && step("scheduled", "Mark scheduled")}
      </div>
      {["approved", "scheduled"].includes(s) && (
        <div className="space-y-2 border-t pt-2">
          <div className="text-xs font-medium">Publish manually: record the live link</div>
          <Input placeholder="Live post URL (https://…)" value={url} onChange={(e) => setUrl(e.target.value)} />
          <Input placeholder="Post ID" value={pid} onChange={(e) => setPid(e.target.value)} />
          <Button size="sm" disabled={!url || !pid || go.isPending} onClick={() => go.mutate({ id: post.id, to: "published", post_url: url, post_id: pid })}>Mark published</Button>
        </div>
      )}
    </div>
  );
}