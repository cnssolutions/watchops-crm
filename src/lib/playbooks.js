// Training playbooks shown in the Command Center so every Muse account
// works the same way. Queue-only rule: nothing publishes or is scheduled
// on a platform without Connor approval (a different-person approval in
// this CRM, then Connor says go). Cold outreach stays paused.
export const PLAYBOOKS = [
  { id: 'canva', title: 'Canva design + export', lane: 'Photo editing', steps: ['Open the brand kit for the right brand (The Watch Offer vs The Corsa Collection); never mix logos, fonts or colours.', 'Sizes: Instagram/Facebook feed 1080x1350 (4:5), square 1080x1080, story/reel cover 1080x1920 (9:16). Keep text inside the safe margins.', 'One hook per design, readable at phone size. Watch photo is the hero; no stock-looking filler.', 'Export PNG for graphics, JPG (quality high) for photos. Name files brand_YYYY-MM-DD_topic_v1.', 'Upload the export to the asset in Content Studio / Command Center asset library and move the task to Review. Do not post from Canva.'] },
  { id: 'chatgpt-copy', title: 'ChatGPT copy drafting', lane: 'Posting', steps: ['Brief first: brand, audience, hook angle, offer, call to action, platform. Paste the brief into the task so the next account can reuse it.', 'Ask for 3 hook options + 1 caption per platform (Instagram, Facebook, TikTok/Shorts). Keep claims factual: no invented prices, guarantees or scarcity.', 'Check every fact against the CRM/watch record. Flag anything unverified in the task instead of publishing it.', 'Save final copy on the asset/post in the CRM (captions per platform), then move to Review for approval.'] },
  { id: 'meta-scheduling', title: 'Facebook / Instagram scheduling (approval first)', lane: 'Posting', steps: ['Queue the post in Command Center > Posting with platform, caption, asset and proposed date/time. Status starts as Draft.', 'Move to In review. A different person approves in the CRM; only approved posts can move to Scheduled queue.', 'STOP: do not schedule or publish in Meta Business Suite / Instagram until Connor approves. The CRM Scheduled queue is a plan, not a platform schedule.', 'After Connor approves: schedule in Meta Business Suite (Content > Create post/reel > Schedule), double-check account, caption, link/UTM, thumbnail and time zone (America/Chicago).', 'Record the scheduled confirmation in the task notes; after it goes live, record the live URL + post ID in the Publishing Calendar.'] },
  { id: 'photo-editing', title: 'Photo editing', lane: 'Photo editing', steps: ['Work from raw files on the asset; never overwrite originals. Export edits as new versions.', 'Clean background, true-to-life colour (dial/metal must not shift), straighten, crop 4:5 and 1:1 versions.', 'No removing scratches/damage that misrepresents condition. Note any retouching in editing notes.', 'Upload finals to the asset, move task to Review with before/after note.'] },
  { id: 'video-editing', title: 'Video editing', lane: 'Video editing', steps: ['Hook in the first 2 seconds, captions burned in, 9:16 1080x1920 for reels/shorts, safe zones clear of platform UI.', 'Trim dead air, level audio, cover frame chosen deliberately (watch face readable).', 'Export MP4 H.264. Name brand_YYYY-MM-DD_topic_v1.mp4 and upload as an asset final/revision.', 'Move to Review; approval before any platform scheduling, same as posts.'] },
  { id: 'cold-outreach', title: 'Cold outreach (PAUSED)', lane: 'Cold outreach', steps: ['Production cold outreach is PAUSED and the Saleshandy sequence stays paused. Do not send, enrol or unpause anything.', 'Allowed: drafting copy, list hygiene notes and internal test planning in tasks, clearly marked PAUSED.', 'Any restart needs Connor approval plus campaign approval by a different approver in the CRM.'] },
];

// Default lane for each CRM role; assign the named person on each task so
// every Muse account knows its queue. Connor approves publishing.
export const ROLE_LANES = [
  { role: 'Admin', lane: 'Approvals, vault admin, role assignment, final publish go/no-go (Connor).' },
  { role: 'Marketing', lane: 'Posting pipeline, Canva + ChatGPT copy, content calendar, approvals.' },
  { role: 'Email Ops', lane: 'Cold outreach drafts (paused), sender health, campaign approval.' },
  { role: 'Sourcing', lane: 'Photo/video of watches, quotes, seller follow-up tasks.' },
  { role: 'Agent', lane: 'Muse accounts: work assigned queue tasks, draft/edit, move to Review, never publish or send.' },
  { role: 'Read-only Analytics', lane: 'Status, reports, calendar checks. No edits, no approvals.' },
];
export const TASK_CATEGORIES = [
  ['cold_outreach', 'Cold outreach (paused)'],
  ['photo_editing', 'Photo editing'],
  ['video_editing', 'Video editing'],
  ['posting', 'Posting'],
  ['general', 'General'],
];
