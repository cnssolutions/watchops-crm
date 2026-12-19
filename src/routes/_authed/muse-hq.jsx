import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { getCommandCenter } from '@/lib/fns-command';
import { COMMAND_POLL_MS } from '@/lib/command-refresh';
import MuseHQ from '@/components/crm/command/MuseHQ';
export const Route = createFileRoute('/_authed/muse-hq')({head:()=>({meta:[{title:'Muse HQ · Marketing CRM'}]}),component: MuseHQPage});
function MuseHQPage(){
  const getFn=useServerFn(getCommandCenter);
  const navigate=useNavigate();
  const q=useQuery({queryKey:['command'],queryFn:()=>getFn(),refetchInterval:COMMAND_POLL_MS,refetchIntervalInBackground:false,refetchOnWindowFocus:'always'});
  if(q.isError&&!q.data)return <div className='rounded-xl border bg-white p-5'><p role='alert' className='text-sm'>Could not load HQ. Check your CRM access or retry.</p><button className='mt-3 underline' onClick={()=>q.refetch()}>Retry</button></div>;
  return <MuseHQ data={q.data} isStale={q.isError} lastUpdated={q.dataUpdatedAt} onOpenQueue={(id)=>navigate({to:'/command',search:{tab:'queue',assignee:id}})} onOpenChat={()=>navigate({to:'/command',search:{tab:'chat'}})}/>;
}
