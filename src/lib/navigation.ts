import type { Role } from "@/generated/prisma/client";

export type NavIconKey =
  | "dashboard"
  | "pos"
  | "sales"
  | "purchases"
  | "products"
  | "stock"
  | "customers"
  | "suppliers"
  | "expenses"
  | "accounts"
  | "dues"
  | "employees"
  | "reports"
  | "settings"
  | "users";

export interface NavItem {
  href: string;
  label: string;
  icon: NavIconKey;
  roles: readonly Role[];
}

export const ROLE_LABELS_BN: Record<Role, string> = {
  OWNER: "মালিক",
  MANAGER: "ম্যানেজার",
  CASHIER: "ক্যাশিয়ার",
};

export const NAV_ITEMS: readonly NavItem[] = [
  {
    href: "/",
    label: "ড্যাশবোর্ড",
    icon: "dashboard",
    roles: ["OWNER", "MANAGER", "CASHIER"],
  },
  {
    href: "/pos",
    label: "বিক্রয় POS",
    icon: "pos",
    roles: ["OWNER", "MANAGER", "CASHIER"],
  },
  {
    href: "/sales",
    label: "বিক্রয় তালিকা",
    icon: "sales",
    roles: ["OWNER", "MANAGER", "CASHIER"],
  },
  {
    href: "/purchases",
    label: "ক্রয়",
    icon: "purchases",
    roles: ["OWNER", "MANAGER"],
  },
  {
    href: "/products",
    label: "প্রোডাক্ট",
    icon: "products",
    roles: ["OWNER", "MANAGER", "CASHIER"],
  },
  {
    href: "/stock",
    label: "স্টক",
    icon: "stock",
    roles: ["OWNER", "MANAGER"],
  },
  {
    href: "/customers",
    label: "কাস্টমার",
    icon: "customers",
    roles: ["OWNER", "MANAGER", "CASHIER"],
  },
  {
    href: "/suppliers",
    label: "সাপ্লায়ার",
    icon: "suppliers",
    roles: ["OWNER", "MANAGER"],
  },
  {
    href: "/expenses",
    label: "খরচ",
    icon: "expenses",
    roles: ["OWNER", "MANAGER", "CASHIER"],
  },
  {
    href: "/accounts",
    label: "অ্যাকাউন্ট",
    icon: "accounts",
    roles: ["OWNER", "MANAGER"],
  },
  {
    href: "/dues",
    label: "বাকি হিসাব",
    icon: "dues",
    roles: ["OWNER", "MANAGER"],
  },
  {
    href: "/employees",
    label: "কর্মচারী",
    icon: "employees",
    roles: ["OWNER", "MANAGER"],
  },
  {
    href: "/reports",
    label: "রিপোর্ট",
    icon: "reports",
    roles: ["OWNER", "MANAGER"],
  },
  {
    href: "/settings",
    label: "সেটিংস",
    icon: "settings",
    roles: ["OWNER"],
  },
  {
    href: "/users",
    label: "ইউজার",
    icon: "users",
    roles: ["OWNER"],
  },
];

export function getNavItemsForRole(role: Role): readonly NavItem[] {
  return NAV_ITEMS.filter((item) => item.roles.includes(role));
}
