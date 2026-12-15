export const QUOTE_STATUSES = [
  { key: "quote_requested", label: "Quote requested" },
  { key: "estimate_shown", label: "Estimate shown" },
  { key: "offer_sent", label: "Offer sent" },
  { key: "offer_accepted", label: "Accepted" },
  { key: "inspection_completed", label: "Inspection" },
  { key: "watch_acquired", label: "Acquired + paid" },
  { key: "declined", label: "Declined" },
  { key: "expired", label: "Expired" },
  { key: "lost", label: "Lost" },
];
export const QUOTE_KEYS = QUOTE_STATUSES.map((s) => s.key);
export const quoteLabel = (k) => QUOTE_STATUSES.find((s) => s.key === k)?.label ?? k;
export const QUOTE_RANK = { quote_requested: 0, estimate_shown: 1, offer_sent: 2, offer_accepted: 3, inspection_completed: 4, watch_acquired: 5 };

export const POST_STATUSES = [
  { key: "draft", label: "Draft" },
  { key: "in_review", label: "In review" },
  { key: "approved", label: "Approved" },
  { key: "scheduled", label: "Scheduled" },
  { key: "published", label: "Published" },
];
export const postLabel = (k) => POST_STATUSES.find((s) => s.key === k)?.label ?? k;

export const CONSENT = ["opted_in", "opted_out", "unknown"];
export const PLATFORMS = ["Instagram", "TikTok", "YouTube Shorts", "Facebook", "YouTube", "LinkedIn", "Other"];
// The four platform versions made from one asset.
export const VERSION_PLATFORMS = ["Instagram", "TikTok", "YouTube Shorts", "Facebook"];
export const CAPTION_KEY = { Instagram: "instagram", TikTok: "tiktok", "YouTube Shorts": "youtube_shorts", Facebook: "facebook" };
export const ASSET_STATUSES = [
  { key: "draft", label: "Brief" },
  { key: "editing", label: "Editing" },
  { key: "in_review", label: "In review" },
  { key: "approved", label: "Approved" },
  { key: "archived", label: "Archived" },
];
export const assetLabel = (k) => ASSET_STATUSES.find((s) => s.key === k)?.label ?? k;
export const COMPANY_TYPES = ["jeweler", "dealer", "estate professional", "seller", "buyer", "other"];
export const SEGMENTS = [
  { key: "private_collector", label: "Private collector" },
  { key: "first_time_buyer", label: "First-time buyer" },
  { key: "gift_buyer", label: "Gift buyer" },
];
export const CRM_ROLES = ["Admin", "Sourcing", "Marketing", "Email Ops", "Read-only Analytics", "Agent"];
export const AGENT_ROLES = ["Manager", "Content Planner", "Email Ops", "Publisher", "Analytics"];
export const humanize = (s) => (s ?? "").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());