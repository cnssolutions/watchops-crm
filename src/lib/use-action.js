import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

// Runs a CRM server function, refreshes the listed query keys, and toasts the outcome.
export function useAction(fn, { keys = [], success, onDone } = {}) {
  const run = useServerFn(fn);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data) => run({ data }),
    onSuccess: (res) => {
      keys.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      if (success) toast.success(success);
      onDone?.(res);
    },
    onError: (e) => toast.error(e?.message || "Something went wrong"),
  });
}