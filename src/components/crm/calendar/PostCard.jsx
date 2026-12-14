import { Badge } from "@/components/ui/badge";
import { postLabel } from "@/lib/crm-constants";

const TONE = {
  draft: "bg-secondary text-foreground",
  in_review: "bg-amber-100 text-amber-900",
  approved: "bg-accent text-accent-foreground",
  scheduled: "bg-emerald-100 text-emerald-900",
  published: "bg-primary text-primary-foreground",
};

export default function PostCard({ post, brandName, ownerName, onOpen }) {
  return (
    <button onClick={onOpen} className="w-full rounded-xl border bg-white p-3 text-left shadow-sm hover:border-primary/40">
      <div className="text-sm font-semibold leading-snug">{post.title}</div>
      <div className="mt-1 text-[11px] font-medium text-muted-foreground">{brandName}</div>
      <div className="text-xs">{[post.platform, post.format].filter(Boolean).join(" · ")}</div>
      {post.cta && <div className="text-[11px] text-muted-foreground">CTA: {post.cta}</div>}
      <div className="mt-2 flex items-center justify-between">
        <Badge className={`${TONE[post.status]} hover:${TONE[post.status]}`}>{postLabel(post.status)}</Badge>
        <span className="text-[11px] text-muted-foreground">{ownerName}</span>
      </div>
    </button>
  );
}