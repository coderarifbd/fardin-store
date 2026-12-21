"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Banknote,
  Boxes,
  CalendarDays,
  Landmark,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Truck,
  User,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import { logoutAction } from "@/actions/auth";
import { ExpenseFormDialog } from "@/components/forms/expense-form-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { Role } from "@/generated/prisma/client";
import {
  getNavItemsForRole,
  ROLE_LABELS_BN,
  type NavIconKey,
} from "@/lib/navigation";
import { cn } from "@/lib/utils";

const ICON_MAP: Record<NavIconKey, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  pos: ShoppingCart,
  sales: Receipt,
  purchases: ShoppingBag,
  products: Package,
  stock: Boxes,
  customers: Users,
  suppliers: Truck,
  expenses: Wallet,
  accounts: Landmark,
  dues: Banknote,
  employees: UserCheck,
  reports: BarChart3,
  settings: Settings,
  users: ShieldCheck,
};

interface DashboardShellProps {
  user: {
    id: string;
    name: string;
    role: Role;
  };
  shopName: string;
  currentDateBn: string;
  children: React.ReactNode;
}

export function DashboardShell({
  user,
  shopName,
  currentDateBn,
  children,
}: DashboardShellProps) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickExpenseOpen, setQuickExpenseOpen] = useState(false);
  const [isLoggingOut, startLogout] = useTransition();

  const navItems = getNavItemsForRole(user.role);

  const isActive = (href: string) => {
    if (href === "/") {
      return pathname === "/";
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const handleLogout = () => {
    startLogout(async () => {
      await logoutAction();
    });
  };

  const renderNavLinks = (isCollapsed: boolean, onNavigate?: () => void) => (
    <nav className="flex-1 space-y-1 overflow-y-auto p-2" aria-label="প্রধান মেনু">
      {navItems.map((item) => {
        const Icon = ICON_MAP[item.icon];
        const active = isActive(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            title={isCollapsed ? item.label : undefined}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
              isCollapsed && "justify-center px-2",
            )}
          >
            <Icon className="size-4 shrink-0" />
            {!isCollapsed && <span className="truncate">{item.label}</span>}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen w-full bg-muted/30 print:block print:min-h-0 print:bg-white">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden shrink-0 flex-col border-r bg-background transition-all duration-200 md:flex print:hidden",
          collapsed ? "w-16" : "w-64",
        )}
      >
        <div
          className={cn(
            "flex h-14 items-center border-b px-3",
            collapsed ? "justify-center" : "gap-2.5",
          )}
        >
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Store className="size-4" />
          </div>
          {!collapsed && (
            <span className="truncate text-base font-bold">{shopName}</span>
          )}
        </div>
        {renderNavLinks(collapsed)}
      </aside>

      {/* Mobile Sidebar Sheet */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetHeader className="border-b px-4 py-3 text-left">
            <SheetTitle className="flex items-center gap-2.5 text-base font-bold">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Store className="size-4" />
              </span>
              <span className="truncate">{shopName}</span>
            </SheetTitle>
          </SheetHeader>
          <div className="flex flex-1 flex-col overflow-hidden">
            {renderNavLinks(false, () => setMobileOpen(false))}
          </div>
        </SheetContent>
      </Sheet>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col print:block">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b bg-background/95 px-3 backdrop-blur md:px-5 print:hidden">
          <div className="flex min-w-0 items-center gap-2">
            {/* Mobile menu button */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 md:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="মেনু খুলুন"
            >
              <Menu className="size-5" />
            </Button>

            {/* Desktop sidebar collapse toggle */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="hidden md:inline-flex"
              onClick={() => setCollapsed((prev) => !prev)}
              aria-label={collapsed ? "সাইডবার বড় করুন" : "সাইডবার ছোট করুন"}
            >
              {collapsed ? (
                <PanelLeftOpen className="size-4" />
              ) : (
                <PanelLeftClose className="size-4" />
              )}
            </Button>

            <span className="truncate text-base font-bold sm:font-semibold">
              {shopName}
            </span>

            <span className="hidden items-center gap-1.5 rounded-md bg-muted px-2.5 py-1 text-xs text-muted-foreground sm:inline-flex">
              <CalendarDays className="size-3.5" />
              {currentDateBn}
            </span>
          </div>

          {/* Mobile right action: compact user menu icon (hamburger + shop name + user icon) */}
          <div className="flex shrink-0 items-center gap-1 sm:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-11"
                    aria-label="ইউজার মেনু"
                  />
                }
              >
                <User className="size-5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <div className="px-2.5 py-2">
                  <p className="truncate text-sm font-semibold">{user.name}</p>
                  <Badge variant="secondary" className="mt-1 text-[11px]">
                    {ROLE_LABELS_BN[user.role]}
                  </Badge>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => setQuickExpenseOpen(true)}
                  className="min-h-10"
                >
                  <Plus className="mr-2 size-4" />
                  দ্রুত খরচ যোগ করুন
                </DropdownMenuItem>
                <DropdownMenuItem
                  render={<Link href="/me" />}
                  className="min-h-10"
                >
                  <UserCheck className="mr-2 size-4" />
                  আমার হাজিরা ও বেতন
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleLogout}
                  disabled={isLoggingOut}
                  className="min-h-10 text-destructive focus:text-destructive"
                >
                  {isLoggingOut ? (
                    <Loader2 className="mr-2 size-4 animate-spin" />
                  ) : (
                    <LogOut className="mr-2 size-4" />
                  )}
                  লগআউট
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* Tablet/Desktop right actions */}
          <div className="hidden shrink-0 items-center gap-2 sm:flex sm:gap-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setQuickExpenseOpen(true)}
              aria-label="দ্রুত খরচ যোগ করুন"
            >
              <Plus className="size-4" />
              <span>খরচ</span>
            </Button>

            <Link
              href="/me"
              title="আমার হাজিরা ও বেতন স্লিপ"
              className="flex items-center gap-1.5 rounded-md px-1.5 py-1 text-right transition-colors hover:bg-muted"
            >
              <span className="max-w-[120px] truncate text-sm font-medium lg:max-w-[180px]">
                {user.name}
              </span>
              <Badge variant="secondary">{ROLE_LABELS_BN[user.role]}</Badge>
            </Link>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleLogout}
              disabled={isLoggingOut}
              aria-label="লগআউট"
            >
              {isLoggingOut ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <LogOut className="size-4" />
              )}
              <span>লগআউট</span>
            </Button>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-4 md:p-6 print:p-0">{children}</main>
      </div>

      <ExpenseFormDialog
        open={quickExpenseOpen}
        onOpenChange={setQuickExpenseOpen}
      />
    </div>
  );
}
