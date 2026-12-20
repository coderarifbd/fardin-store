import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaNeon } from "@prisma/adapter-neon";
import {
  PrismaClient,
  type AccountType,
  type UnitDimension,
} from "../src/generated/prisma/client";

const UNITS: ReadonlyArray<{
  name: string;
  nameBn: string;
  symbol: string;
  dimension: UnitDimension;
  toStandard: string;
  isStandard: boolean;
  allowFraction: boolean;
}> = [
  {
    name: "meter",
    nameBn: "মিটার",
    symbol: "m",
    dimension: "LENGTH",
    toStandard: "1",
    isStandard: true,
    allowFraction: true,
  },
  {
    name: "foot",
    nameBn: "ফুট",
    symbol: "ft",
    dimension: "LENGTH",
    toStandard: "0.3048",
    isStandard: true,
    allowFraction: true,
  },
  {
    name: "yard",
    nameBn: "গজ",
    symbol: "yd",
    dimension: "LENGTH",
    toStandard: "0.9144",
    isStandard: true,
    allowFraction: true,
  },
  {
    name: "inch",
    nameBn: "ইঞ্চি",
    symbol: "in",
    dimension: "LENGTH",
    toStandard: "0.0254",
    isStandard: true,
    allowFraction: true,
  },
  {
    name: "piece",
    nameBn: "পিস",
    symbol: "pcs",
    dimension: "COUNT",
    toStandard: "1",
    isStandard: true,
    allowFraction: false,
  },
  {
    name: "kg",
    nameBn: "কেজি",
    symbol: "kg",
    dimension: "WEIGHT",
    toStandard: "1",
    isStandard: true,
    allowFraction: true,
  },
  {
    name: "coil",
    nameBn: "কয়েল",
    symbol: "coil",
    dimension: "PACK",
    toStandard: "1",
    isStandard: false,
    allowFraction: false,
  },
  {
    name: "box",
    nameBn: "বক্স",
    symbol: "box",
    dimension: "PACK",
    toStandard: "1",
    isStandard: false,
    allowFraction: false,
  },
  {
    name: "roll",
    nameBn: "রোল",
    symbol: "roll",
    dimension: "PACK",
    toStandard: "1",
    isStandard: false,
    allowFraction: false,
  },
  {
    name: "dozen",
    nameBn: "ডজন",
    symbol: "dz",
    dimension: "PACK",
    toStandard: "1",
    isStandard: false,
    allowFraction: false,
  },
  {
    name: "packet",
    nameBn: "প্যাকেট",
    symbol: "pkt",
    dimension: "PACK",
    toStandard: "1",
    isStandard: false,
    allowFraction: false,
  },
];

const ACCOUNTS: ReadonlyArray<{ name: string; type: AccountType }> = [
  { name: "ক্যাশ", type: "CASH" },
  { name: "বিকাশ", type: "MOBILE_BANKING" },
  { name: "নগদ", type: "MOBILE_BANKING" },
  { name: "ব্যাংক", type: "BANK" },
];

const EXPENSE_CATEGORIES = [
  "দোকান ভাড়া",
  "বিদ্যুৎ বিল",
  "নাস্তা ও আপ্যায়ন",
  "পরিবহন",
  "ইন্টারনেট ও মোবাইল",
  "মেরামত",
  "পরিষ্কার-পরিচ্ছন্নতা",
  "ব্যাংক/বিকাশ চার্জ",
  "অন্যান্য",
] as const;

async function main() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const ownerPhone = process.env.SEED_OWNER_PHONE?.trim();
  const ownerPassword = process.env.SEED_OWNER_PASSWORD?.trim();

  if (!databaseUrl) {
    throw new Error("DATABASE_URL is missing in environment variables.");
  }

  const missingOwnerVars: string[] = [];
  if (!ownerPhone) missingOwnerVars.push("SEED_OWNER_PHONE");
  if (!ownerPassword) missingOwnerVars.push("SEED_OWNER_PASSWORD");

  if (missingOwnerVars.length > 0) {
    throw new Error(
      `Missing required seed environment variable(s): ${missingOwnerVars.join(", ")}. Please set them in .env before running seed.`,
    );
  }

  const adapter = new PrismaNeon({ connectionString: databaseUrl });
  const prisma = new PrismaClient({ adapter });

  try {
    // 1. Units (idempotent)
    for (const unit of UNITS) {
      const existing = await prisma.unit.findFirst({
        where: { name: unit.name },
      });
      if (existing) {
        await prisma.unit.update({
          where: { id: existing.id },
          data: unit,
        });
      } else {
        await prisma.unit.create({ data: unit });
      }
    }

    // 2. Owner user (idempotent upsert by unique phone)
    const passwordHash = await bcrypt.hash(ownerPassword!, 12);
    await prisma.user.upsert({
      where: { phone: ownerPhone! },
      update: {
        name: "মালিক",
        passwordHash,
        role: "OWNER",
        isActive: true,
      },
      create: {
        name: "মালিক",
        phone: ownerPhone!,
        passwordHash,
        role: "OWNER",
        isActive: true,
      },
    });

    // 3. Accounts (idempotent, preserves existing balance on re-run)
    for (const account of ACCOUNTS) {
      const existing = await prisma.account.findFirst({
        where: { name: account.name },
      });
      if (existing) {
        await prisma.account.update({
          where: { id: existing.id },
          data: { type: account.type },
        });
      } else {
        await prisma.account.create({
          data: {
            name: account.name,
            type: account.type,
            openingBalance: "0",
            balance: "0",
            isActive: true,
          },
        });
      }
    }

    // 4. Expense categories (idempotent upsert by unique name)
    for (const name of EXPENSE_CATEGORIES) {
      await prisma.expenseCategory.upsert({
        where: { name },
        update: {},
        create: { name },
      });
    }

    // 5. Walk-in customer (idempotent)
    const existingWalkIn = await prisma.customer.findFirst({
      where: { isWalkIn: true },
    });
    if (existingWalkIn) {
      await prisma.customer.update({
        where: { id: existingWalkIn.id },
        data: { name: "সাধারণ ক্রেতা" },
      });
    } else {
      await prisma.customer.create({
        data: {
          name: "সাধারণ ক্রেতা",
          isWalkIn: true,
          openingBalance: "0",
          balance: "0",
        },
      });
    }

    // 6. Default Setting (idempotent)
    const existingSetting = await prisma.setting.findFirst();
    if (!existingSetting) {
      await prisma.setting.create({
        data: {
          shopName: "ফারদিন স্টোর",
          address: "",
          phone: ownerPhone!,
          invoicePrefix: "INV",
          purchasePrefix: "PUR",
          currency: "BDT",
          allowNegativeStock: false,
          fiscalYearStartMonth: 1,
        },
      });
    }

    console.log(
      `Seed completed: ${UNITS.length} units, owner user, ${ACCOUNTS.length} accounts, ${EXPENSE_CATEGORIES.length} expense categories, walk-in customer, and default settings.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(
    "Seed failed:",
    error instanceof Error ? error.message : String(error),
  );
  process.exit(1);
});
