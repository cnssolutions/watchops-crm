import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { uploadCommandFile, commandFileLink, fileLinkSchema } from '@/lib/command-files.server';
import { MAX_COMMAND_FILE } from '@/lib/command-file-validation';
import { museLogin, museRedeemInvite, requireMuse, museLogout, museCommandData, museSaveTask, musePostMessage, museQueuePost, museTransitionPost, museVaultStatus, museVaultSetPin, museVaultUnlock, museVaultList, museVaultReveal, publicAccount } from '@/lib/muse-auth.server';

// Muse-account API. This is the only anonymous surface: login/redeem check
// hashed credentials with lockout, everything else needs a session token
// (Authorization: Bearer …) and vault actions also a separate PIN unlock.
const pin = z.string().regex(/^\d{6,12}$/);
const schemas = {
  login: z.object({ username: z.string().min(1).max(200), password: z.string().min(1).max(200) }),
  redeem: z.object({ username: z.string().min(1).max(200), code: z.string().min(4).max(100), password: z.string().min(10).max(200) }),
  save_task: z.object({ id: z.string().max(64).optional(), title: z.string().trim().min(1).max(200), description: z.string().max(4000).optional(), category: z.enum(['cold_outreach', 'photo_editing', 'video_editing', 'posting', 'general']), status: z.enum(['queue', 'in_progress', 'review', 'approved', 'done', 'blocked']).optional(), priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(), assignee_id: z.string().max(64).optional(), assignee_label: z.string().max(200).optional(), file_url: z.string().max(2000).optional(), due_at: z.string().max(40).optional() }),
  post_message: z.object({ body: z.string().trim().min(1).max(4000), kind: z.enum(['chat', 'note']).optional() }),
  queue_post: z.object({ brand_id: z.string().max(64), title: z.string().trim().min(1).max(160), platform: z.enum(['Instagram', 'TikTok', 'YouTube', 'YouTube Shorts', 'Facebook', 'LinkedIn', 'Other']), caption: z.string().max(2200).optional(), scheduled_at: z.string().max(40).optional(), asset_id: z.string().max(64).optional(), owner_id: z.string().max(64).optional() }),
  transition_post: z.object({ id: z.string().max(64), to: z.enum(['draft', 'in_review', 'approved', 'scheduled']) }),
  vault_set_pin: z.object({ pin, current_pin: pin.optional() }),
  vault_unlock: z.object({ pin }),
  vault_list: z.object({ vault_token: z.string().min(20).max(200) }),
  vault_reveal: z.object({ vault_token: z.string().min(20).max(200), id: z.string().max(64), purpose: z.enum(['view', 'copy']) }),
};

export const Route = createFileRoute('/api/public-routes/muse')({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        try {
          if ((request.headers.get('content-type') ?? '').startsWith('multipart/form-data')) {
            const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
            const account = await requireMuse(context, token);
            if (Number(request.headers.get('content-length')) > MAX_COMMAND_FILE + 65536) return Response.json({ error: 'File too large (25 MB max).' }, { status: 413 });
            const form = await request.formData();
            const actor = { id: 'muse:' + account.id, type: 'agent', label: account.display_name + ' (' + account.username + ')' };
            return Response.json(await uploadCommandFile(context, actor, form));
          }
          const raw = await request.text();
          if (raw.length > 65536) return Response.json({ error: 'Too large.' }, { status: 413 });
          const body = JSON.parse(raw || '{}');
          const action = body.action;
          const parse = (name) => schemas[name].parse(body);
          if (action === 'login') { const d = parse('login'); return Response.json(await museLogin(context, d.username, d.password)); }
          if (action === 'redeem') { const d = parse('redeem'); return Response.json(await museRedeemInvite(context, d.username, d.code, d.password)); }
          const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
          const account = await requireMuse(context, token);
          switch (action) {
            case 'me': return Response.json({ account: publicAccount(account) });
            case 'logout': return Response.json(await museLogout(context, account));
            case 'file_link': return Response.json(await commandFileLink(context, fileLinkSchema.parse(body)));
            case 'command': return Response.json(await museCommandData(context, account));
            case 'save_task': return Response.json(await museSaveTask(context, account, parse('save_task')));
            case 'post_message': return Response.json(await musePostMessage(context, account, parse('post_message')));
            case 'queue_post': return Response.json(await museQueuePost(context, account, parse('queue_post')));
            case 'transition_post': return Response.json(await museTransitionPost(context, account, parse('transition_post')));
            case 'vault_status': return Response.json(museVaultStatus(account));
            case 'vault_set_pin': { const d = parse('vault_set_pin'); return Response.json(await museVaultSetPin(context, account, d.pin, d.current_pin)); }
            case 'vault_unlock': { const d = parse('vault_unlock'); return Response.json(await museVaultUnlock(context, account, d.pin)); }
            case 'vault_list': { const d = parse('vault_list'); return Response.json(await museVaultList(context, account, d.vault_token)); }
            case 'vault_reveal': { const d = parse('vault_reveal'); return Response.json(await museVaultReveal(context, account, d.vault_token, d.id, d.purpose)); }
            default: return Response.json({ error: 'Unknown action.' }, { status: 400 });
          }
        } catch (e) {
          const status = e?.status ?? (e?.name === 'ZodError' ? 400 : 500);
          return Response.json({ error: status === 500 ? 'Something went wrong.' : e.message }, { status });
        }
      },
    },
  },
});
