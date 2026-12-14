import { createFileRoute } from "@tanstack/react-router";
import { jsonError, requireBearer } from "@/lib/worker-api.server";

export const Route = createFileRoute("/api/public-routes/worker/sends/pending")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const denied = requireBearer(request);
        if (denied) return denied;
        const url = new URL(request.url);
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 50 : Number(rawLimit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 200) return jsonError(400, "invalid_limit", "limit must be an integer from 1 to 200.");
        const cursor = url.searchParams.get("cursor") || undefined;
        const s = context.getBase44().asServiceRole;

        // Only approved, verified campaigns of ACTIVE brands.
        const brands = (await s.entities.Brand.filter({ status: "active" }, { limit: 10 })).items;
        const brandSlug = Object.fromEntries(brands.map((b) => [b.id, b.slug]));
        const campaigns = (await s.entities.Campaign.filter({ status: "approved", list_source_verified: true, channel: "email" }, { limit: 500 })).items.filter((c) => brandSlug[c.brand_id]);
        if (!campaigns.length) return Response.json({ data: [], next_cursor: null, has_more: false });
        const byId = Object.fromEntries(campaigns.map((c) => [c.id, c]));
        const ids = Object.keys(byId);

        const page = await s.entities.Send.filter({ status: "queued", campaign_id: { $in: ids } }, { sort: "created_date", limit, cursor });
        const contactIds = [...new Set(page.items.map((x) => x.contact_id))];
        const contacts = contactIds.length ? (await s.entities.Contact.filter({ id: { $in: contactIds } }, { limit: 500 })).items : [];
        const cById = Object.fromEntries(contacts.map((c) => [c.id, c]));
        const seqs = (await s.entities.Sequence.filter({ campaign_id: { $in: ids }, status: "approved" }, { limit: 500 })).items;
        const seqByCampaign = Object.fromEntries(seqs.map((q) => [q.campaign_id, q]));

        const data = [];
        for (const send of page.items) {
          const c = cById[send.contact_id];
          const campaign = byId[send.campaign_id];
          const step = seqByCampaign[send.campaign_id]?.steps?.[send.sequence_step ?? 0];
          const enrolled = c?.brand_relationships?.some((r) => r.brand_id === campaign.brand_id && r.marketing_enrolled);
          if (!c || !step || !enrolled || c.suppression_reason || c.consent_status === "opted_out") continue;
          data.push({
            id: send.id,
            campaign_id: send.campaign_id,
            brand: brandSlug[campaign.brand_id],
            sequence_step: send.sequence_step ?? 0,
            contact: { id: c.id, name: c.name, email: c.email },
            message: { subject: step.subject, body: step.body, cta_url: step.cta_url ?? null },
          });
        }
        return Response.json({ data, next_cursor: page.next_cursor ?? null, has_more: !!page.has_more });
      },
    },
  },
});