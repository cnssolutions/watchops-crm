import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import BrandSwitcher from "@/components/crm/BrandSwitcher";
import { NAV_ITEMS } from "@/lib/crm-nav";
import { useAuth } from "@/lib/AuthContext";
import { BrandProvider } from "@/lib/brand-context";
import { cn } from "@/lib/utils";

export default function AppShell() {
  const { user, logout } = useAuth();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const items = NAV_ITEMS.filter((i) => !i.adminOnly || user?.role === "admin");
  return (
    <BrandProvider>
      <div className="flex min-h-screen">
        <aside className="hidden w-64 shrink-0 flex-col bg-sidebar p-5 text-sidebar-foreground md:flex">
          <div className="text-lg font-semibold text-white">Marketing CRM</div>
          <div className="mt-1 text-xs text-sidebar-foreground/70">The Watch Offer + The Corsa Collection</div>
          <nav className="mt-8 flex flex-1 flex-col gap-1">
            {items.map((i) => {
              const active = i.to === "/" ? path === "/" : path.startsWith(i.to);
              return (
                <Link
                  key={i.to}
                  to={i.to}
                  className={cn(
                    "rounded-lg px-3 py-2 text-sm transition-colors",
                    active ? "bg-sidebar-primary font-medium text-sidebar-primary-foreground" : "hover:bg-sidebar-accent",
                  )}
                >
                  {i.label}
                </Link>
              );
            })}
          </nav>
          <p className="text-xs text-sidebar-foreground/60">Switch brand in the header, or choose All brands for a rollup.</p>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-white/70 px-4 py-3 backdrop-blur md:px-8">
            <BrandSwitcher />
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <span className="hidden sm:inline">{user?.email}</span>
              <button onClick={() => logout()} className="flex items-center gap-1 hover:text-foreground">
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            </div>
          </header>
          <nav className="flex gap-1 overflow-x-auto border-b bg-white px-3 py-2 md:hidden">
            {items.map((i) => (
              <Link key={i.to} to={i.to} className={cn("whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs", path === i.to ? "bg-primary text-white" : "text-muted-foreground")}>
                {i.label}
              </Link>
            ))}
          </nav>
          <main className="flex-1 p-4 md:p-8">
            <Outlet />
          </main>
        </div>
      </div>
    </BrandProvider>
  );
}