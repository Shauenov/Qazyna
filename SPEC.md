# Finances PWA — Spec

Personal + group-fund money manager. Android PWA, English UI, currency ₸ (KZT).
All data lives on the phone (IndexedDB). Backup = export/import JSON file.
Hosted on GitHub Pages (shell only — no data leaves the phone).

## Money model

**Accounts** — where money physically is: `BCC` (sectors), `Kaspi Gold`, `Cash`, any added.
**Envelopes live inside one budget account** (default BCC, set in Rules), like its sub-accounts. That account shows *free* money = its total − all envelopes (the bank's main card). Assigning moves free money into an envelope; other accounts stay separate until transferred in.
**Envelopes** — what money is for. A BCC→Kaspi transfer is a *move*, not an expense.
An expense = account debit + envelope debit.

### Personal envelopes (income arrives in one or more payments around payday)
| Envelope | Plan / period | Leftover at period end |
|---|---|---|
| 🛡️ Emergency Fund | fixed amount | accumulates |
| 🍜 Food (incl. transport) | fixed amount | user decides on Monthly Wrapped (default → Emergency) |
| 🛍️ Personal | fixed amount | user decides (default → Emergency) |
| 🎁 Gifts | fixed amount | accumulates |
| 🚀 Growth (AI subs etc.) | fixed amount | accumulates |
| 🧩 Buffer | the rest | accumulates |

- **Nothing is hard-coded.** Income sources (name, usual amount, day, account, mine/class, one marked *main*), accounts, envelopes and rules (wishlist cooling-off, check-in day, subscription warning, debt reminder, where leftovers go) are all edited in Settings.
- **Plan per envelope: fixed ₸ or % of income.** Fixed amounts are filled first (topped up across several incomes in one period); percents split what is left of each income; the remainder goes to Buffer. Logic and tests: `app/src/budget.ts`, `npm test`.
- **Budget period = main payday to the next one.** Distributing the main income starts a new period; other incomes top up the current one. Without a main income: calendar month.
- **Distribute** button splits income into envelopes by plan.
- Moving between envelopes allowed; optional **Borrowed** flag → app remembers debt and suggests repaying next period.
- Expense type **Family** (money sent to family) tracked separately.

### Class Fund (monthly group money, arrives early in the month)
- Single common pot, no per-student balances.
- Auto split 50/50 on arrival: **Class: Spend** / **Class: Reserve**.
- Spend leftover carries over in Spend. Reserve accumulates; using it is a deliberate action.
- Kept in a separate BCC sector, but spent via Kaspi mixed with personal money.
- Expense kinds: Activities, Items, Food & Treats, Other.
- **Report**: income, spend by kind, list of expenses, Spend/Reserve balances; on-screen + PDF/image export; optional receipt photo.
- **Class Event**: plan an activity (e.g. Bowling 40 000), fund contribution + student contributions (incoming Kaspi transfers linked to event, not counted as personal income).

## Transaction intake
1. **Kaspi + BCC notifications** (Android, MacroDroid → opens PWA URL with data in `#hash`, never sent to a server) → lands in **Inbox**.
2. **Kaspi Gold PDF statement import** via Android share → parsed, deduped → Inbox.
3. **Manual quick add** (also from icon long-press shortcut).

### Inbox
Cards of unsorted transactions. Swipe left = **Me** (envelope auto-suggested from merchant), swipe right = **Class** (pick kind).
Incoming money options: Income → Buffer, Refund (back to source envelope), Debt repaid, Class contribution.
Merchant → envelope rules learned automatically; confident matches auto-sort.

## Motivation & extras
- Home: **Safe to spend today** until next payday.
- **Streak** for daily Inbox clearing.
- **Monthly Wrapped** — period recap + leftover decisions.
- **Goals** with savings and ETA forecast.
- **Badges**.
- **Subscriptions** — detect recurring payments, warn before charge.
- **Wishlist** with 48h cooling-off.
- **Debts** — who owes me / whom I owe, reminders.
- **Quick Add** app shortcuts.
- **Weekly Check-in** — reconcile balances with bank, clear Inbox, week summary.
- **No-spend calendar** — later.

## Advice
Rule-based now (clear, specific rules: overspend pace, run-out forecast, category spikes vs previous period, untouched Emergency Fund, upcoming subscriptions, borrowed not repaid). Gemini API (AI Studio free tier) "Month review" later.

## Visual
Dark premium base + playful accents: each envelope has its own color and emoji, rich background, smooth animations (swipes, distribution). Light theme toggle later. No PIN.

## Onboarding
Enter current balances (BCC sectors, Kaspi, Cash) + import 2–3 months of Kaspi statements to learn merchants.

## Phases
1. **Core** ✅: data model, onboarding, envelopes, Distribute, manual add, Inbox with swipes, transfers/borrowed, Class Fund + report, Safe-to-spend home, backup, PWA install, design system.
2. **Automation** (built, partly verified): notification intake via MacroDroid (`#/intake?src=kaspi&title=…&text=…`, text last so a raw `&` is safe), Kaspi PDF statement import with de-duplication, merchant rules.
   - Matches the real Kaspi top-up push shape `Пополнение: <amount> ₸ / С карты другого банка / Доступно: <balance> ₸` → recorded as a BCC → Kaspi transfer; the "Доступно" balance is kept to help match accounts.
   - Kaspi does not pop up notifications for Kaspi QR payments, transfers to Kaspi clients, the Payments service and Kaspi Shop orders (Kaspi guide), so the weekly statement import covers them.
   - Purchase/transfer push shape and statement row layout (`dd.mm.yy ± 1 234,00 ₸ Операция Детали`) are assumed until checked on a real statement. Tests: `npm test` in `app/`.
3. **Planning** ✅: Class Events, Goals, Subscriptions (with detection), Wishlist, Debts, Weekly Check-in, Inbox streak. Navigation: Home · Inbox · + · Class · Plan; settings behind the gear on Home.
4. **Fun** ✅: Monthly Wrapped (story slides; offered on Home for a week after payday, current period from Plan), 13 badges with unlock toasts, no-spend calendar in Plan. Gemini month review still open.
