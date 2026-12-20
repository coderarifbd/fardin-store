# ফারদিন স্টোর — Fardin Store

বাংলাদেশের ইলেকট্রিক্যাল ও ইলেকট্রনিক্স দোকানের জন্য সম্পূর্ণ ম্যানেজমেন্ট ওয়েব অ্যাপ — ইনভেন্টরি (বহু-ইউনিট: গজ, মিটার, ফুট, কয়েল, পিস, বক্স), ক্রয়, বিক্রয় (POS ও ৮০মিমি/A4 মেমো প্রিন্ট), ফেরত, কাস্টমার/সাপ্লায়ার লেজার, খরচ, অ্যাকাউন্ট, কর্মচারী ও বেতন, এবং দৈনিক/মাসিক/বার্ষিক লাভ-ক্ষতি রিপোর্ট।

A full-featured shop management web application built for an electrical/electronics store in Bangladesh using **Next.js (App Router)**, **TypeScript**, **Tailwind CSS + shadcn/ui**, **Prisma ORM**, **Neon PostgreSQL**, and **Auth.js**.

---

## ১. লোকাল সেটআপ (Local Setup)

### প্রয়োজনীয়তা (Prerequisites)
- Node.js 20+ এবং npm
- একটি [Neon PostgreSQL](https://neon.tech) ডেটাবেস (pooled এবং direct connection string)

### ধাপসমূহ (Steps)

```bash
# ১. ডিপেন্ডেন্সি ইনস্টল করুন
npm install

# ২. .env.example কপি করে .env তৈরি করুন এবং মান বসান
cp .env.example .env

# ৩. ডেটাবেস মাইগ্রেশন চালান (DIRECT_URL ব্যবহার করে)
npx prisma migrate dev

# ৪. শুরুর সেটআপ সিড করুন (ইউনিট, অ্যাকাউন্ট, খরচের খাত, সাধারণ ক্রেতা, OWNER ইউজার)
npm run db:seed

# ৫. (ঐচ্ছিক) টেস্টের জন্য ডেমো প্রোডাক্ট/কাস্টমার/সাপ্লায়ার যোগ করুন
npm run db:demo

# ৬. ডেভ সার্ভার চালু করুন
npm run dev
```

ব্রাউজারে `http://localhost:3000` খুলুন এবং `SEED_OWNER_PHONE` ও `SEED_OWNER_PASSWORD` দিয়ে লগইন করুন।

---

## ২. এনভায়রনমেন্ট ভ্যারিয়েবল (Environment Variables)

`.env.example` দেখুন। কখনো `.env` ফাইল গিটে কমিট করবেন না।

| Variable | বিবরণ / Description |
| --- | --- |
| `DATABASE_URL` | Neon **pooled** connection string (`-pooler` যুক্ত, `sslmode=require`) — রানটাইমে ব্যবহৃত |
| `DIRECT_URL` | Neon **direct** (unpooled) connection string — শুধুমাত্র Prisma মাইগ্রেশনের জন্য |
| `AUTH_SECRET` | Auth.js সেশন এনক্রিপশন সিক্রেট (কমপক্ষে ৩২ অক্ষর; `npx auth secret` দিয়ে তৈরি করুন) |
| `AUTH_URL` | প্রোডাকশন ওয়েবসাইট URL (যেমন: `https://fardin-store.vercel.app`) |
| `SEED_OWNER_PHONE` | প্রাথমিক OWNER একাউন্টের ফোন নম্বর (শুধু `npm run db:seed` এর সময় প্রয়োজন) |
| `SEED_OWNER_PASSWORD` | প্রাথমিক OWNER একাউন্টের পাসওয়ার্ড (শুধু `npm run db:seed` এর সময় প্রয়োজন) |

---

## ৩. এনপিএম স্ক্রিপ্ট (Available Scripts)

| Command | কাজ / Purpose |
| --- | --- |
| `npm run dev` | ডেভেলপমেন্ট সার্ভার (`http://localhost:3000`) |
| `npm run build` | `prisma generate && next build` (প্রোডাকশন বিল্ড) |
| `npm run start` | প্রোডাকশন সার্ভার চালু করুন |
| `npm run lint` | ESLint চেক |
| `npm run test` | Vitest ইউনিট টেস্ট (`npx vitest run`) |
| `npm run test:e2e` | Playwright এন্ড-টু-এন্ড টেস্ট (`npx playwright test`) |
| `npm run db:seed` | প্রয়োজনীয় মাস্টার ডেটা ও OWNER ইউজার সিড (idempotent) |
| `npm run db:demo` | ৩টি ডেমো প্রোডাক্ট, ২টি সাপ্লায়ার ও ৩টি কাস্টমার যোগ |
| `npm run db:migrate:deploy` | প্রোডাকশন মাইগ্রেশন প্রয়োগ (`prisma migrate deploy`) |
| `npm run backup` | `./backups/` ফোল্ডারে সম্পূর্ণ ডেটাবেসের `.zip` ব্যাকআপ তৈরি |
| `npm run reset:live` | লাইভ শুরুর আগে সব ডেমো/টেস্ট ডেটা মুছে পরিষ্কার করা (`RESET` কনফার্মেশনসহ) |

---

## ৪. Vercel + Neon ডিপ্লয়মেন্ট গাইড (Deployment Steps)

1. **Neon ডেটাবেস তৈরি করুন**:
   - Neon কনসোলে একটি প্রজেক্ট তৈরি করুন (Region: `ap-southeast-1` Singapore — বাংলাদেশের জন্য সবচেয়ে কম ল্যাটেন্সি)।
   - **Pooled** connection string কপি করুন (`DATABASE_URL`) এবং **Direct** connection string কপি করুন (`DIRECT_URL`)।
2. **প্রথমবার মাইগ্রেশন ও সিড চালান**:
   ```bash
   npx prisma migrate deploy
   npm run db:seed
   ```
   *(যদি আগে ডেমো ডেটা নিয়ে পরীক্ষা করে থাকেন, তবে লাইভে যাওয়ার আগে `npm run reset:live` চালিয়ে সব টেস্ট ডেটা মুছে ফেলুন।)*
3. **Vercel প্রজেক্ট সেটআপ করুন**:
   - GitHub রিপোজিটরি Vercel-এ ইমপোর্ট করুন।
   - **Environment Variables** সেট করুন: `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, `AUTH_URL`।
   - **Build Command**: `npx prisma migrate deploy && npm run build` (অথবা `npm run build` যদি মাইগ্রেশন CI/ম্যানুয়ালি চালান)।
   - **Install Command**: ডিফল্ট `npm install` (`postinstall` স্বয়ংক্রিয়ভাবে `prisma generate` চালায়)।
4. **লোগো ও ফাইল স্টোরেজ**:
   - দোকানের লোগো লোকাল ডিস্কে নয়, অপ্টিমাইজড Data URL (≤ 200 KB) হিসেবে সরাসরি `Setting` টেবিলে সংরক্ষিত হয় — তাই Vercel-এর সার্ভারলেস এনভায়রনমেন্টে কোনো ফাইল হারানোর ঝুঁকি নেই।
5. **টাইমজোন**:
   - Vercel সার্ভার UTC-তে চললেও অ্যাপের সব দৈনিক/মাসিক/বার্ষিক রিপোর্ট ও মেমো তারিখ `Asia/Dhaka` (`UTC+6`) অনুযায়ী হিসাব হয়।

---

## ৫. সাপ্তাহিক ব্যাকআপ রুটিন (Weekly Backup Routine)

Neon স্বয়ংক্রিয়ভাবে পয়েন্ট-ইন-টাইম রিস্টোর ইতিহাস সংরক্ষণ করে, তবুও অতিরিক্ত নিরাপত্তার জন্য:

1. প্রতি সপ্তাহে অন্তত একবার **সেটিংস → ব্যাকআপ ও রিস্টোর** (`/settings/backup`) থেকে **ব্যাকআপ ডাউনলোড (.zip)** ক্লিক করুন — অথবা লোকাল পিসি থেকে `npm run backup` চালান।
2. ডাউনলোড করা `.zip` ফাইলটি আপনার **Google Drive**-এ নির্দিষ্ট ফোল্ডারে (যেমন `Fardin-Store-Backups/`) আপলোড করে রাখুন।
3. নিরাপত্তার কারণে ব্যাকআপে কখনো ইউজারের `passwordHash` থাকে না। জরুরি প্রয়োজনে একটি সম্পূর্ণ খালি ডেটাবেসে `/settings/backup` থেকে `"RESTORE"` টাইপ করে ডেটা পুনরুদ্ধার করা যায়।

---

## ৬. নতুন ইউজার যোগ করার নিয়ম (How to Add a New User)

1. **OWNER** একাউন্ট দিয়ে লগইন করুন।
2. বাম সাইডবার থেকে **ইউজার** (`/users`) পেজে যান।
3. **নতুন ইউজার** বাটনে ক্লিক করে নাম, বাংলাদেশি ফোন নম্বর (`01XXXXXXXXX`), পাসওয়ার্ড এবং রোল নির্বাচন করুন:
   - **OWNER (মালিক)**: সব অনুমতি, সেটিংস, ইউজার ম্যানেজমেন্ট, ব্যাকআপ ও অডিট লগ।
   - **MANAGER (ম্যানেজার)**: ক্রয়, বিক্রয়, স্টক, খরচ, কর্মচারী, রিপোর্ট — কিন্তু সেটিংস/ইউজার পরিবর্তন করতে পারবেন না।
   - **CASHIER (ক্যাশিয়ার)**: POS বিক্রয়, নিজের বিক্রয় তালিকা, কাস্টমার যোগ ও বাকি আদায়, সীমিত দৈনিক নাস্তা/পরিবহন খরচ — কোনো ক্রয়মূল্য বা লাভ দেখতে পারবেন না।
4. প্রয়োজনে একই পেজ থেকে যেকোনো ইউজারের পাসওয়ার্ড রিসেট বা একাউন্ট নিষ্ক্রিয় করা যাবে।
