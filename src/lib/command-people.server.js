import { svc, httpError } from '@/lib/crm-core.server';
import { commandPeople } from './command-people';
const items = (r) => Array.isArray(r) ? r : r.items ?? [];
export async function listCommandPeople(ctx) {
  const s = svc(ctx);
  const [users, accounts] = await Promise.all([s.entities.User.list('full_name', 200), s.entities.MuseAccount.list('display_name', 200)]);
  return commandPeople(items(users), items(accounts));
}
export async function resolveCommandPerson(ctx, id) {
  if (!id) return null;
  const person = (await listCommandPeople(ctx)).find((p) => p.id === id);
  if (!person) throw httpError(422, 'ASSIGNEE', 'Choose an active team member.');
  return person;
}
