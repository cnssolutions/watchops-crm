import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listStaff } from "@/lib/fns-misc";
import { useAuth } from "@/lib/AuthContext";

export function useStaff() {
  const fn = useServerFn(listStaff);
  const { user } = useAuth();
  const { data: staff = [] } = useQuery({ queryKey: ["staff"], queryFn: () => fn(), staleTime: 300_000, retry: false });
  const nameOf = (id) => (!id ? "Unassigned" : id === user?.id ? "You" : staff.find((s) => s.id === id)?.name ?? "Teammate");
  return { staff, nameOf };
}