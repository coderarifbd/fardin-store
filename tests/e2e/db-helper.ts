import "dotenv/config";
import bcrypt from "bcryptjs";
import { db } from "../../src/lib/db";
import { dayRange, dhakaNow } from "../../src/lib/dates";
import { getProfitAndLoss } from "../../src/lib/services/report";

async function main() {
  const [, , cmd] = process.argv;
  const rawPayload = process.env.E2E_PAYLOAD;
  const payload = rawPayload ? JSON.parse(rawPayload) : {};

  if (cmd === "setup") {
    const {
      ownerPhone,
      ownerPass,
      cashierPhone,
      cashierPass,
      supplierName,
      supplierPhone,
      customerName,
      customerPhone,
      runTag,
    } = payload;

    const [ownerHash, cashierHash] = await Promise.all([
      bcrypt.hash(ownerPass, 10),
      bcrypt.hash(cashierPass, 10),
    ]);

    await db.loginAttempt.deleteMany({
      where: { phone: { in: [ownerPhone, cashierPhone] } },
    });

    const owner = await db.user.upsert({
      where: { phone: ownerPhone },
      update: {
        name: "E2E মালিক",
        passwordHash: ownerHash,
        role: "OWNER",
        isActive: true,
      },
      create: {
        name: "E2E মালিক",
        phone: ownerPhone,
        passwordHash: ownerHash,
        role: "OWNER",
        isActive: true,
      },
    });

    const cashier = await db.user.upsert({
      where: { phone: cashierPhone },
      update: {
        name: "E2E ক্যাশিয়ার",
        passwordHash: cashierHash,
        role: "CASHIER",
        isActive: true,
      },
      create: {
        name: "E2E ক্যাশিয়ার",
        phone: cashierPhone,
        passwordHash: cashierHash,
        role: "CASHIER",
        isActive: true,
      },
    });

    let createdCategoryId: string | null = null;
    const existingCat = await db.category.findFirst({ select: { id: true } });
    if (!existingCat) {
      const cat = await db.category.create({
        data: { name: `ই২ই ক্যাটাগরি ${runTag}` },
      });
      createdCategoryId = cat.id;
    }

    const sup = await db.supplier.create({
      data: {
        name: supplierName,
        phone: supplierPhone,
        openingBalance: "0.00",
        balance: "0.00",
        isActive: true,
      },
    });

    const cust = await db.customer.create({
      data: {
        name: customerName,
        phone: customerPhone,
        openingBalance: "0.00",
        balance: "0.00",
        isWalkIn: false,
        isActive: true,
      },
    });

    const accounts = await db.account.findMany({
      select: { id: true, balance: true },
    });
    const baselineAccounts = Object.fromEntries(
      accounts.map((a) => [a.id, a.balance.toFixed(2)]),
    );

    const skuCounter = await db.counter.findUnique({
      where: { key: "product_sku" },
      select: { value: true },
    });

    const today = dayRange(dhakaNow());
    const baselinePnl = await getProfitAndLoss(today.start, today.end);

    console.log(
      JSON.stringify({
        ownerId: owner.id,
        cashierId: cashier.id,
        supplierId: sup.id,
        customerId: cust.id,
        createdCategoryId,
        baselineAccounts,
        baselineSkuCounter: skuCounter?.value ?? 0,
        baselinePnl,
      }),
    );
    return;
  }

  if (cmd === "inspect") {
    const { sku, barcode, ownerId, customerId, supplierId } = payload;
    const [product, latestSale, customer, supplier] = await Promise.all([
      sku
        ? db.product.findUnique({ where: { sku } })
        : barcode
          ? db.product.findUnique({ where: { barcode } })
          : null,
      ownerId
        ? db.sale.findFirst({
            where: { createdById: ownerId },
            orderBy: { createdAt: "desc" },
          })
        : null,
      customerId
        ? db.customer.findUnique({ where: { id: customerId } })
        : null,
      supplierId
        ? db.supplier.findUnique({ where: { id: supplierId } })
        : null,
    ]);
    const today = dayRange(dhakaNow());
    const pnl = await getProfitAndLoss(today.start, today.end);

    console.log(
      JSON.stringify({
        product: product
          ? {
              id: product.id,
              sku: product.sku,
              stockQty: product.stockQty.toFixed(3),
              avgCost: product.avgCost.toFixed(2),
            }
          : null,
        latestSale: latestSale
          ? {
              id: latestSale.id,
              invoiceNo: latestSale.invoiceNo,
              total: latestSale.total.toFixed(2),
            }
          : null,
        customerBalance: customer ? customer.balance.toFixed(2) : null,
        supplierBalance: supplier ? supplier.balance.toFixed(2) : null,
        pnl,
      }),
    );
    return;
  }

  if (cmd === "cleanup") {
    const {
      sku,
      barcode,
      ownerId,
      cashierId,
      ownerPhone,
      cashierPhone,
      supplierId,
      customerId,
      createdCategoryId,
      employeeName,
      expenseNote,
      baselineAccounts,
      baselineSkuCounter,
    } = payload;

    const e2eProduct = sku
      ? await db.product.findUnique({ where: { sku }, select: { id: true } })
      : barcode
        ? await db.product.findUnique({
            where: { barcode },
            select: { id: true },
          })
        : null;
    const e2eEmployee = employeeName
      ? await db.employee.findFirst({
          where: { name: employeeName },
          select: { id: true },
        })
      : null;

    const e2eSales = await db.sale.findMany({
      where: {
        OR: [
          ...(customerId ? [{ customerId }] : []),
          ...(ownerId ? [{ createdById: ownerId }] : []),
          ...(e2eProduct
            ? [{ items: { some: { productId: e2eProduct.id } } }]
            : []),
        ],
      },
      select: { id: true },
    });
    const saleIds = e2eSales.map((s) => s.id);

    const e2ePurchases = supplierId
      ? await db.purchase.findMany({
          where: { supplierId },
          select: { id: true },
        })
      : [];
    const purchaseIds = e2ePurchases.map((p) => p.id);

    const e2eExpenses = await db.expense.findMany({
      where: {
        OR: [
          ...(expenseNote ? [{ note: expenseNote }] : []),
          ...(ownerId ? [{ createdById: ownerId }] : []),
        ],
      },
      select: { id: true },
    });
    const expenseIds = e2eExpenses.map((e) => e.id);

    const e2eSalaryPayments = e2eEmployee
      ? await db.salaryPayment.findMany({
          where: { employeeId: e2eEmployee.id },
          select: { id: true },
        })
      : [];
    const salaryPaymentIds = e2eSalaryPayments.map((s) => s.id);

    const e2eAdvances = e2eEmployee
      ? await db.employeeAdvance.findMany({
          where: { employeeId: e2eEmployee.id },
          select: { id: true },
        })
      : [];
    const advanceIds = e2eAdvances.map((a) => a.id);

    const e2eSaleReturns = saleIds.length
      ? await db.saleReturn.findMany({
          where: { saleId: { in: saleIds } },
          select: { id: true },
        })
      : [];
    const saleReturnIds = e2eSaleReturns.map((r) => r.id);

    await db.$transaction(async (tx) => {
      if (salaryPaymentIds.length) {
        await tx.salaryAdvanceAdjustment.deleteMany({
          where: { salaryPaymentId: { in: salaryPaymentIds } },
        });
        await tx.salaryPayment.deleteMany({
          where: { id: { in: salaryPaymentIds } },
        });
      }
      if (advanceIds.length) {
        await tx.employeeAdvance.deleteMany({
          where: { id: { in: advanceIds } },
        });
      }
      if (e2eEmployee) {
        await tx.attendance.deleteMany({
          where: { employeeId: e2eEmployee.id },
        });
        await tx.employee.deleteMany({ where: { id: e2eEmployee.id } });
      }

      const actorIds = [ownerId, cashierId].filter(Boolean) as string[];
      const partyIds = [customerId, supplierId].filter(Boolean) as string[];

      const e2eTxns = await tx.transaction.findMany({
        where: {
          OR: [
            ...(actorIds.length ? [{ createdById: { in: actorIds } }] : []),
            ...(partyIds.length ? [{ partyId: { in: partyIds } }] : []),
            ...(saleIds.length ? [{ refId: { in: saleIds } }] : []),
            ...(purchaseIds.length ? [{ refId: { in: purchaseIds } }] : []),
            ...(saleReturnIds.length ? [{ refId: { in: saleReturnIds } }] : []),
            ...(expenseIds.length ? [{ refId: { in: expenseIds } }] : []),
            ...(salaryPaymentIds.length
              ? [{ refId: { in: salaryPaymentIds } }]
              : []),
            ...(advanceIds.length ? [{ refId: { in: advanceIds } }] : []),
          ],
        },
        select: { id: true },
      });
      const txnIds = e2eTxns.map((t) => t.id);
      if (txnIds.length) {
        await tx.paymentAllocation.deleteMany({
          where: { transactionId: { in: txnIds } },
        });
        await tx.transaction.deleteMany({ where: { id: { in: txnIds } } });
      }

      if (expenseIds.length) {
        await tx.expense.deleteMany({ where: { id: { in: expenseIds } } });
      }

      if (saleReturnIds.length) {
        await tx.saleReturnItem.deleteMany({
          where: { saleReturnId: { in: saleReturnIds } },
        });
        await tx.saleReturn.deleteMany({
          where: { id: { in: saleReturnIds } },
        });
      }
      if (saleIds.length) {
        await tx.saleRevision.deleteMany({ where: { saleId: { in: saleIds } } });
        await tx.saleItem.deleteMany({ where: { saleId: { in: saleIds } } });
        await tx.sale.deleteMany({ where: { id: { in: saleIds } } });
      }

      if (purchaseIds.length) {
        const pRets = await tx.purchaseReturn.findMany({
          where: { purchaseId: { in: purchaseIds } },
          select: { id: true },
        });
        if (pRets.length) {
          await tx.purchaseReturnItem.deleteMany({
            where: { purchaseReturnId: { in: pRets.map((r) => r.id) } },
          });
          await tx.purchaseReturn.deleteMany({
            where: { id: { in: pRets.map((r) => r.id) } },
          });
        }
        await tx.purchaseRevision.deleteMany({
          where: { purchaseId: { in: purchaseIds } },
        });
        await tx.purchaseItem.deleteMany({
          where: { purchaseId: { in: purchaseIds } },
        });
        await tx.purchase.deleteMany({ where: { id: { in: purchaseIds } } });
      }

      if (e2eProduct) {
        await tx.stockMovement.deleteMany({
          where: { productId: e2eProduct.id },
        });
        await tx.productUnit.deleteMany({
          where: { productId: e2eProduct.id },
        });
        await tx.product.deleteMany({ where: { id: e2eProduct.id } });
      }

      if (customerId) {
        await tx.customer.deleteMany({ where: { id: customerId } });
      }
      if (supplierId) {
        await tx.supplier.deleteMany({ where: { id: supplierId } });
      }
      if (createdCategoryId) {
        await tx.category.deleteMany({ where: { id: createdCategoryId } });
      }

      if (actorIds.length) {
        await tx.auditLog.deleteMany({ where: { userId: { in: actorIds } } });
      }
      const phones = [ownerPhone, cashierPhone].filter(Boolean) as string[];
      if (phones.length) {
        await tx.loginAttempt.deleteMany({ where: { phone: { in: phones } } });
      }
      if (actorIds.length) {
        await tx.user.deleteMany({ where: { id: { in: actorIds } } });
      }

      if (baselineAccounts && typeof baselineAccounts === "object") {
        for (const [accId, bal] of Object.entries(
          baselineAccounts as Record<string, string>,
        )) {
          await tx.account.update({
            where: { id: accId },
            data: { balance: bal },
          });
        }
      }

      if (typeof baselineSkuCounter === "number") {
        await tx.counter.upsert({
          where: { key: "product_sku" },
          create: { key: "product_sku", value: baselineSkuCounter },
          update: { value: baselineSkuCounter },
        });
      }
    });

    console.log(JSON.stringify({ ok: true }));
    return;
  }

  if (cmd === "setup-mobile") {
    const {
      ownerPhone,
      ownerPass,
      cashierPhone,
      cashierPass,
      runTag,
    } = payload;

    const [ownerHash, cashierHash] = await Promise.all([
      bcrypt.hash(ownerPass, 10),
      bcrypt.hash(cashierPass, 10),
    ]);

    await db.loginAttempt.deleteMany({
      where: { phone: { in: [ownerPhone, cashierPhone] } },
    });

    const owner = await db.user.upsert({
      where: { phone: ownerPhone },
      update: {
        name: "E2E মোবাইল মালিক",
        passwordHash: ownerHash,
        role: "OWNER",
        isActive: true,
      },
      create: {
        name: "E2E মোবাইল মালিক",
        phone: ownerPhone,
        passwordHash: ownerHash,
        role: "OWNER",
        isActive: true,
      },
    });

    const cashier = await db.user.upsert({
      where: { phone: cashierPhone },
      update: {
        name: "E2E মোবাইল ক্যাশিয়ার",
        passwordHash: cashierHash,
        role: "CASHIER",
        isActive: true,
      },
      create: {
        name: "E2E মোবাইল ক্যাশিয়ার",
        phone: cashierPhone,
        passwordHash: cashierHash,
        role: "CASHIER",
        isActive: true,
      },
    });

    const accounts = await db.account.findMany({
      select: { id: true, balance: true },
    });
    const baselineAccounts = Object.fromEntries(
      accounts.map((a) => [a.id, a.balance.toFixed(2)]),
    );

    const pieceUnit = await db.unit.findFirst({ where: { name: "piece" } });
    const boxUnit = await db.unit.findFirst({ where: { name: "box" } });
    if (!pieceUnit || !boxUnit) {
      throw new Error("Required seeded units (piece, box) missing");
    }

    let createdCategoryId: string | null = null;
    let cat = await db.category.findFirst({ select: { id: true } });
    if (!cat) {
      cat = await db.category.create({
        data: { name: `ই২ই লাইট ${runTag}` },
        select: { id: true },
      });
      createdCategoryId = cat.id;
    }

    let createdBrandId: string | null = null;
    let brand = await db.brand.findFirst({
      where: { name: { equals: "Ericson", mode: "insensitive" } },
      select: { id: true },
    });
    if (!brand) {
      brand = await db.brand.create({
        data: { name: "Ericson" },
        select: { id: true },
      });
      createdBrandId = brand.id;
    }

    const sku = `M-${runTag}`;
    const product = await db.product.create({
      data: {
        sku,
        name: `Ericson 12W AC-DC Light ${runTag}`,
        nameBn: `এরিকসন ১২W এসি ডিসি লাইট ${runTag}`,
        categoryId: cat.id,
        brandId: brand.id,
        baseUnitId: pieceUnit.id,
        stockQty: "50.000",
        avgCost: "180.00",
        minStock: "5.000",
        isActive: true,
        productUnits: {
          create: [
            {
              unitId: pieceUnit.id,
              factor: "1",
              salePrice: "250.00",
              purchasePrice: "180.00",
              isDefaultSale: true,
              isDefaultPurchase: false,
            },
            {
              unitId: boxUnit.id,
              factor: "10",
              salePrice: "2400.00",
              purchasePrice: "1750.00",
              isDefaultSale: false,
              isDefaultPurchase: true,
            },
          ],
        },
        stockMovements: {
          create: {
            date: new Date(),
            type: "OPENING",
            qtyBase: "50.000",
            costPerBase: "180.00",
            balanceAfter: "50.000",
            note: "E2E mobile opening",
            createdById: owner.id,
          },
        },
      },
      select: { id: true, sku: true, nameBn: true },
    });

    console.log(
      JSON.stringify({
        ownerId: owner.id,
        cashierId: cashier.id,
        productId: product.id,
        productSku: product.sku,
        productNameBn: product.nameBn,
        createdCategoryId,
        createdBrandId,
        baselineAccounts,
      }),
    );
    return;
  }

  if (cmd === "cleanup-mobile") {
    const {
      ownerId,
      cashierId,
      ownerPhone,
      cashierPhone,
      productId,
      createdCategoryId,
      createdBrandId,
      baselineAccounts,
    } = payload;

    const actorIds = [ownerId, cashierId].filter(Boolean) as string[];

    await db.$transaction(async (tx) => {
      const sales = actorIds.length
        ? await tx.sale.findMany({
            where: { createdById: { in: actorIds } },
            select: { id: true },
          })
        : [];
      const saleIds = sales.map((s) => s.id);

      const txns = await tx.transaction.findMany({
        where: {
          OR: [
            ...(actorIds.length ? [{ createdById: { in: actorIds } }] : []),
            ...(saleIds.length ? [{ refId: { in: saleIds } }] : []),
          ],
        },
        select: { id: true },
      });
      if (txns.length > 0) {
        await tx.paymentAllocation.deleteMany({
          where: { transactionId: { in: txns.map((t) => t.id) } },
        });
        await tx.transaction.deleteMany({
          where: { id: { in: txns.map((t) => t.id) } },
        });
      }

      if (saleIds.length > 0) {
        await tx.saleRevision.deleteMany({ where: { saleId: { in: saleIds } } });
        await tx.saleItem.deleteMany({ where: { saleId: { in: saleIds } } });
        await tx.sale.deleteMany({ where: { id: { in: saleIds } } });
      }

      if (productId) {
        await tx.stockMovement.deleteMany({ where: { productId } });
        await tx.productUnit.deleteMany({ where: { productId } });
        await tx.product.deleteMany({ where: { id: productId } });
      }

      if (createdBrandId) {
        await tx.brand.deleteMany({ where: { id: createdBrandId } });
      }
      if (createdCategoryId) {
        await tx.category.deleteMany({ where: { id: createdCategoryId } });
      }

      if (actorIds.length > 0) {
        await tx.auditLog.deleteMany({ where: { userId: { in: actorIds } } });
      }
      const phones = [ownerPhone, cashierPhone].filter(Boolean) as string[];
      if (phones.length > 0) {
        await tx.loginAttempt.deleteMany({ where: { phone: { in: phones } } });
      }
      if (actorIds.length > 0) {
        await tx.user.deleteMany({ where: { id: { in: actorIds } } });
      }

      if (baselineAccounts && typeof baselineAccounts === "object") {
        for (const [accId, bal] of Object.entries(
          baselineAccounts as Record<string, string>,
        )) {
          await tx.account.update({
            where: { id: accId },
            data: { balance: bal },
          });
        }
      }
    });

    console.log(JSON.stringify({ ok: true }));
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
