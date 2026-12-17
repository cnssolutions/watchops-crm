import { createFileRoute } from '@tanstack/react-router';
import PageHeader from '@/components/crm/PageHeader';
import VaultPanel from '@/components/crm/command/VaultPanel';

export const Route = createFileRoute('/_authed/vault')({
  head: () => ({ meta: [{ title: 'Vault · Marketing CRM' }] }),
  component: () => (<div><PageHeader title='Vault' subtitle='Internal password vault. Access by signed-in account and vault role, per-entry permissions, audit on every view/copy.' /><VaultPanel /></div>),
});
