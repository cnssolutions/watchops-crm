import { createFileRoute } from '@tanstack/react-router';
import MusePortal from '@/components/crm/command/MusePortal';

export const Route = createFileRoute('/muse')({ ssr: false, head: () => ({ meta: [{ title: 'Muse Command Center' }] }), component: MusePortal });
