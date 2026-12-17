import { createFileRoute } from '@tanstack/react-router';
import MusePortal from '@/components/crm/command/MusePortal';

export const Route = createFileRoute('/muse-login')({ ssr: false, head: () => ({ meta: [{ title: 'Muse login · Command Center' }] }), component: MusePortal });
