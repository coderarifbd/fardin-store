# Fardin Store — Project Rules

Management web app for a single electronics/electrical shop in Bangladesh:
inventory, purchase, sales (POS), customers, suppliers, employees, operating expenses,
and daily / monthly / yearly income-expense reports.

## Stack
- Next.js (App Router) + TypeScript (strict), Tailwind CSS, shadcn/ui
- Prisma ORM + PostgreSQL on Neon (serverless)
  - `DATABASE_URL` = Neon pooled connection (host contains `-pooler`) — used by the app
  - `DIRECT_URL` = Neon direct connection — used only for migrations
- Auth.js (credentials: phone + password, bcrypt)
- React Hook Form + Zod, TanStack Table, Recharts, date-fns + date-fns-tz, decimal.js
- Tests: vitest (unit), Playwright (e2e, later)

## Money and quantity
- Money = Prisma `Decimal(14,2)`, quantity = `Decimal(14,3)`.
- Never use JS float math for money or quantity. Use the decimal.js helpers in `src/lib/money.ts`.
- Currency is BDT. Display as `৳ 1,23,456.00` (Indian digit grouping).

## Units (most important rule)
- Every product has ONE base unit (e.g. wire = yard/গজ, switch = piece). This shop sells wire mainly in গজ and buys it in কয়েল. Stock is ALWAYS stored in base units.
- Standard units have fixed conversion: meter = 1, foot (ফুট) = 0.3048, yard (গজ) = 0.9144, inch = 0.0254.
- Pack units (coil/কয়েল, box/বক্স, roll/রোল, dozen) have a per-product factor in `ProductUnit.factor`.
- All conversion goes through `src/lib/units.ts` — never convert inline.
- Every purchase/sale/return line stores a snapshot: `unitId`, `qty`, `factor`, `qtyBase`.
- Units with `allowFraction = false` (piece) must reject decimal quantities.
- Show stock in a readable mix, e.g. "২ কয়েল + ৩৫ মিটার".

## Accounting
- `stock_movements` is the source of truth for stock; `products.stockQty` is only a cache.
- `transactions` is the source of truth for cash (Cash / bKash / Nagad / Bank accounts).
- Cost method: weighted average cost per base unit. Purchase transport cost is spread across lines by value.
- Purchases are NOT expenses. Net Profit = (Net Sales − COGS) − Operating Expenses − Salaries.
- Any write that touches stock or money runs inside `prisma.$transaction`.
- Never hard-delete a posted invoice, purchase, expense or payment: set status CANCELLED and write reverse entries.
- Write an audit log entry for create / cancel / adjust actions.

## Dates
- All day / month / year ranges are computed in the `Asia/Dhaka` timezone (helpers in `src/lib/dates.ts`).
- Default financial year: January–December (configurable later in settings).

## Code structure
- Business logic: `src/lib/services/*` (stock, purchase, sale, ledger, report).
- Server actions: `src/actions/*` — validate with Zod, check role, then call a service.
- Zod schemas: `src/lib/validations/*`.
- UI components: `src/components/{ui,forms,tables,print}`.
- Keep files small and focused. No business logic inside React components.

## Roles
- OWNER: everything.
- MANAGER: everything except users, settings and hard admin actions.
- CASHIER: POS, customers, and their own sales only. Cannot see purchase cost or profit.
- Check roles on the server (`requireRole()`), not only by hiding menu items.

## UI
- Labels in Bangla; English in small text where helpful. Fonts: Noto Sans Bengali + Inter. Never use monospace fonts for numbers; use tabular-nums.
- Must work on mobile (375px wide) and on a laptop at the shop counter.
- Every list: search, filters, pagination, empty state, loading state.
- Errors shown in clear Bangla.
- All print views use PrintDocument; printed output is always pure white background, black text, no browser header/footer.

## Working style
- Work one phase at a time. Do only what the current prompt asks.
- Never put secrets in code or commit `.env`. Never print the contents of `.env`.
- Before finishing a task, run `npm run build` and fix all errors.
- After a phase works, make a git commit with a clear message.
- If something is unclear or a requirement conflicts with these rules, ask before changing the design.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
