import type { AccountType, TxnCategory } from "@/generated/prisma/client";

export const ACCOUNT_TYPE_LABELS_BN: Record<AccountType, string> = {
  CASH: "ক্যাশ",
  MOBILE_BANKING: "মোবাইল ব্যাংকিং",
  BANK: "ব্যাংক",
};

export const TXN_CATEGORY_LABELS_BN: Record<TxnCategory, string> = {
  SALE: "বিক্রয়",
  PURCHASE: "ক্রয়",
  CUSTOMER_PAYMENT: "কাস্টমার বাকি আদায়",
  SUPPLIER_PAYMENT: "সাপ্লায়ার পরিশোধ",
  EXPENSE: "খরচ",
  SALARY: "বেতন",
  ADVANCE: "অগ্রিম বেতন",
  TRANSFER: "অ্যাকাউন্ট স্থানান্তর",
  OWNER_INVEST: "মালিকের বিনিয়োগ",
  OWNER_WITHDRAW: "মালিকের উত্তোলন",
  REFUND: "রিফান্ড / বাতিল",
};
