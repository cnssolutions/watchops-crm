import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBrand } from "@/lib/brand-context";

export default function BrandSwitcher() {
  const { brands, brandSlug, setBrandSlug } = useBrand();
  return (
    <Select value={brandSlug} onValueChange={setBrandSlug}>
      <SelectTrigger className="h-9 w-[220px] bg-white">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {brands.map((b) => (
          <SelectItem key={b.id} value={b.slug}>
            {b.name}
            {b.status !== "active" ? " (inactive)" : ""}
          </SelectItem>
        ))}
        <SelectItem value="all">All brands (analytics rollup)</SelectItem>
      </SelectContent>
    </Select>
  );
}