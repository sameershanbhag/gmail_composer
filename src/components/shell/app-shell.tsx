"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Inbox,
  ListChecks,
  LogOut,
  Mail,
  ScanText,
  Settings,
  SlidersHorizontal,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "./theme-toggle";

const NAV = [
  { href: "/", label: "Scan", icon: Mail },
  { href: "/review", label: "Review", icon: ListChecks },
  { href: "/rules", label: "Rules", icon: SlidersHorizontal },
  { href: "/extract", label: "Extract", icon: ScanText },
  { href: "/settings", label: "Settings", icon: Settings },
];

function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

export function AppShell({
  children,
  user,
}: {
  children: React.ReactNode;
  user?: { email: string } | null;
}) {
  const pathname = usePathname();
  const router = useRouter();

  async function signOut() {
    await fetch("/api/auth/signout", { method: "POST" });
    router.push("/sign-in");
    router.refresh();
  }
  return (
    <div className="flex min-h-dvh w-full">
      <aside className="hidden w-60 shrink-0 flex-col border-r bg-card/40 p-4 sm:flex">
        <div className="mb-6 flex items-center gap-2 px-1">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Inbox aria-hidden="true" className="h-4 w-4" />
          </span>
          <span className="font-display text-base font-semibold tracking-tight">
            Mailroom
          </span>
        </div>
        <nav aria-label="Primary" className="flex flex-col gap-1">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors",
                  active
                    ? "bg-primary/10 font-medium text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon aria-hidden="true" className="h-4 w-4" />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto space-y-2 pt-4">
          {user && (
            <div className="flex items-center justify-between gap-2 rounded-lg border px-2 py-1.5">
              <span className="truncate text-xs text-muted-foreground">
                {user.email}
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 shrink-0"
                onClick={signOut}
                aria-label="Sign out"
              >
                <LogOut aria-hidden="true" className="h-4 w-4" />
              </Button>
            </div>
          )}
          <div className="flex items-center justify-between px-1">
            <span className="text-xs text-muted-foreground">v0.1</span>
            <ThemeToggle />
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b px-4 py-3 sm:hidden">
          <span className="flex items-center gap-2 font-display font-semibold tracking-tight">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Inbox aria-hidden="true" className="h-3.5 w-3.5" />
            </span>
            Mailroom
          </span>
          <ThemeToggle />
        </header>
        <main className="flex-1 overflow-y-auto pb-4 sm:pb-0">{children}</main>
        <nav
          aria-label="Primary mobile"
          className="flex items-center justify-around border-t py-2 sm:hidden"
        >
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-1 flex-col items-center gap-0.5 py-1.5 text-xs transition-colors",
                  active ? "text-primary" : "text-muted-foreground",
                )}
              >
                <Icon aria-hidden="true" className="h-4 w-4" />
                {label}
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
