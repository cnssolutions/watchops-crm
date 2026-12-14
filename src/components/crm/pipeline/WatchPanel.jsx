import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getWatch, saveWatch } from "@/lib/fns-pipeline";
import { useAction } from "@/lib/use-action";

// Restricted: serial number, private photos and payout details (Admin and Sourcing only).
export default function WatchPanel({ quote }) {
  const get = useServerFn(getWatch);
  const { data: watch } = useQuery({ queryKey: ["watch", quote.quote_id], queryFn: () => get({ data: { quote_id: quote.quote_id } }) });
  const [f, setF] = useState({ serial_number: "", paid_amount: "", inventory_id: "" });
  useEffect(() => {
    setF({ serial_number: watch?.serial_number ?? "", paid_amount: watch?.paid_amount ?? "", inventory_id: watch?.inventory_id ?? "" });
  }, [watch]);
  const save = useAction(saveWatch, { keys: ["watch"], success: "Restricted details saved" });
  const submit = () =>
    save.mutate({
      quote_id: quote.quote_id,
      acquisition_status: watch?.acquisition_status ?? "pending_intake",
      serial_number: f.serial_number || undefined,
      paid_amount: f.paid_amount === "" ? undefined : Number(f.paid_amount),
      paid_at: f.paid_amount !== "" ? new Date().toISOString() : undefined,
      inventory_id: f.inventory_id || undefined,
    });
  return (
    <section className="rounded-xl border border-dashed p-3">
      <h3 className="mb-2 text-sm font-semibold">Restricted details</h3>
      <div className="space-y-2">
        <Input placeholder="Serial number" value={f.serial_number} onChange={(e) => setF({ ...f, serial_number: e.target.value })} maxLength={80} />
        <Input type="number" min="0" placeholder="Paid amount (payout)" value={f.paid_amount} onChange={(e) => setF({ ...f, paid_amount: e.target.value })} />
        <Input placeholder="Corsa inventory ID (staff transfer)" value={f.inventory_id} onChange={(e) => setF({ ...f, inventory_id: e.target.value })} maxLength={80} />
        <Button size="sm" onClick={submit} disabled={save.isPending}>Save restricted details</Button>
      </div>
    </section>
  );
}