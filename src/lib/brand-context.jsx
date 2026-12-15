import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";

const BrandContext = createContext(null);
const KEY = "crm_brand_slug";

export function BrandProvider({ children }) {
  const { data: brands = [], isLoading } = useQuery({
    queryKey: ["brands"],
    // list() takes an options object and returns a page; the positional form returns a bare array.
    queryFn: async () => (await base44.entities.Brand.list({ sort: "name", limit: 20 })).items,
  });
  const [stored, setStored] = useState(null);
  useEffect(() => {
    setStored(localStorage.getItem(KEY));
  }, []);
  const active = brands.find((b) => b.status === "active");
  const brandSlug = stored && (stored === "all" || brands.some((b) => b.slug === stored)) ? stored : active?.slug ?? brands[0]?.slug ?? "all";
  const value = useMemo(
    () => ({
      brands,
      isLoading,
      brandSlug,
      brand: brands.find((b) => b.slug === brandSlug) ?? null,
      brandId: brands.find((b) => b.slug === brandSlug)?.id ?? null,
      isAll: brandSlug === "all",
      setBrandSlug: (s) => {
        localStorage.setItem(KEY, s);
        setStored(s);
      },
    }),
    [brands, isLoading, brandSlug],
  );
  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}

export const useBrand = () => useContext(BrandContext);

// Adds brand_id to a query when a single brand is selected.
export const withBrand = (b, q = {}) => (b.brandId ? { ...q, brand_id: b.brandId } : q);