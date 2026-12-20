import "dotenv/config";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient } from "../src/generated/prisma/client";
import { createProduct } from "../src/lib/services/product";

async function ensureCategory(
  prisma: PrismaClient,
  name: string,
  parentId: string | null = null,
) {
  const existing = await prisma.category.findFirst({
    where: { name, parentId },
  });
  if (existing) return existing;
  return prisma.category.create({ data: { name, parentId } });
}

async function ensureBrand(prisma: PrismaClient, name: string) {
  const existing = await prisma.brand.findFirst({ where: { name } });
  if (existing) return existing;
  return prisma.brand.create({ data: { name } });
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is missing in environment variables.");
  }

  const adapter = new PrismaNeon({ connectionString: databaseUrl });
  const prisma = new PrismaClient({ adapter });

  try {
    const owner = await prisma.user.findFirst({
      where: { role: "OWNER", isActive: true },
      select: { id: true },
    });
    if (!owner) {
      throw new Error(
        "No OWNER user found. Run `npx prisma db seed` before running `prisma/demo.ts`.",
      );
    }

    const units = await prisma.unit.findMany();
    const unitByName = new Map(units.map((u) => [u.name, u]));

    const meter = unitByName.get("meter");
    const foot = unitByName.get("foot");
    const yard = unitByName.get("yard");
    const coil = unitByName.get("coil");
    const piece = unitByName.get("piece");
    const box = unitByName.get("box");

    if (!meter || !foot || !yard || !coil || !piece || !box) {
      throw new Error(
        "Required base/pack units missing. Run `npx prisma db seed` first.",
      );
    }

    // Categories (including 1-level parent -> child example)
    const wireParent = await ensureCategory(prisma, "তার", null);
    const houseWiring = await ensureCategory(
      prisma,
      "হাউস ওয়্যারিং",
      wireParent.id,
    );
    const switchCat = await ensureCategory(prisma, "সুইচ ও সকেট", null);
    const lightingCat = await ensureCategory(prisma, "লাইটিং", null);

    // Brands
    const brb = await ensureBrand(prisma, "BRB");
    const walton = await ensureBrand(prisma, "Walton");
    const superstar = await ensureBrand(prisma, "Superstar");

    // 1. "১.৫ আরএম তার" — base গজ, units: মিটার (auto), ফুট (auto), কয়েল factor 100
    // (purchase price ১৮০০, sale price ২০৫০, default purchase); গজ sale price ২২ (default sale);
    // opening stock 3 কয়েল at ১৮০০ per coil (= 300 গজ, avgCost 18/গজ).
    const existingWire = await prisma.product.findUnique({
      where: { sku: "P-0001" },
      include: {
        _count: { select: { saleItems: true, purchaseItems: true } },
      },
    });

    if (
      existingWire &&
      existingWire.baseUnitId !== yard.id &&
      existingWire._count.saleItems === 0 &&
      existingWire._count.purchaseItems === 0
    ) {
      await prisma.$transaction(async (tx) => {
        await tx.stockMovement.deleteMany({
          where: { productId: existingWire.id },
        });
        await tx.productUnit.deleteMany({
          where: { productId: existingWire.id },
        });
        await tx.product.delete({ where: { id: existingWire.id } });
      });
      console.log("Replaced previous meter-based demo P-0001 with yard-based demo.");
    }

    if (!(await prisma.product.findUnique({ where: { sku: "P-0001" } }))) {
      await createProduct(
        {
          name: "1.5 RM Wire",
          nameBn: "১.৫ আরএম তার",
          sku: "P-0001",
          barcode: "",
          categoryId: houseWiring.id,
          brandId: brb.id,
          baseUnitId: yard.id,
          minStock: "50",
          units: [
            {
              unitId: yard.id,
              factor: "1",
              salePrice: "22",
              purchasePrice: "18",
              isDefaultSale: true,
              isDefaultPurchase: false,
            },
            {
              unitId: meter.id,
              factor: "1.093613",
              salePrice: "",
              purchasePrice: "",
              isDefaultSale: false,
              isDefaultPurchase: false,
            },
            {
              unitId: foot.id,
              factor: "0.333333",
              salePrice: "",
              purchasePrice: "",
              isDefaultSale: false,
              isDefaultPurchase: false,
            },
            {
              unitId: coil.id,
              factor: "100",
              salePrice: "2050",
              purchasePrice: "1800",
              isDefaultSale: false,
              isDefaultPurchase: true,
            },
          ],
          hasOpeningStock: true,
          openingStock: {
            qty: "3",
            unitId: coil.id,
            costPerUnit: "1800",
          },
        },
        owner.id,
        prisma,
      );
      console.log(
        "Created demo product: ১.৫ আরএম তার (P-0001, base গজ, 3 কয়েল = 300 গজ, avgCost 18/গজ)",
      );
    } else {
      console.log("Skipped existing demo product: P-0001");
    }

    // 2. "সুইচ (ওয়ান-ওয়ে)" — base পিস, unit বক্স factor 20; opening 3 বক্স
    if (!(await prisma.product.findUnique({ where: { sku: "P-0002" } }))) {
      await createProduct(
        {
          name: "One-Way Switch",
          nameBn: "সুইচ (ওয়ান-ওয়ে)",
          sku: "P-0002",
          barcode: "",
          categoryId: switchCat.id,
          brandId: walton.id,
          baseUnitId: piece.id,
          minStock: "20",
          units: [
            {
              unitId: piece.id,
              factor: "1",
              salePrice: "60",
              purchasePrice: "45",
              isDefaultSale: true,
              isDefaultPurchase: false,
            },
            {
              unitId: box.id,
              factor: "20",
              salePrice: "1150",
              purchasePrice: "900",
              isDefaultSale: false,
              isDefaultPurchase: true,
            },
          ],
          hasOpeningStock: true,
          openingStock: {
            qty: "3",
            unitId: box.id,
            costPerUnit: "900",
          },
        },
        owner.id,
        prisma,
      );
      console.log("Created demo product: সুইচ (ওয়ান-ওয়ে) (P-0002)");
    } else {
      console.log("Skipped existing demo product: P-0002");
    }

    // 3. "এলইডি বাল্ব ১২W" — base পিস; opening 50 পিস
    if (!(await prisma.product.findUnique({ where: { sku: "P-0003" } }))) {
      await createProduct(
        {
          name: "LED Bulb 12W",
          nameBn: "এলইডি বাল্ব ১২W",
          sku: "P-0003",
          barcode: "",
          categoryId: lightingCat.id,
          brandId: superstar.id,
          baseUnitId: piece.id,
          minStock: "10",
          units: [
            {
              unitId: piece.id,
              factor: "1",
              salePrice: "160",
              purchasePrice: "120",
              isDefaultSale: true,
              isDefaultPurchase: true,
            },
          ],
          hasOpeningStock: true,
          openingStock: {
            qty: "50",
            unitId: piece.id,
            costPerUnit: "120",
          },
        },
        owner.id,
        prisma,
      );
      console.log("Created demo product: এলইডি বাল্ব ১২W (P-0003)");
    } else {
      console.log("Skipped existing demo product: P-0003");
    }

    console.log("Demo products script completed.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(
    "Demo seed failed:",
    error instanceof Error ? error.message : String(error),
  );
  process.exit(1);
});
