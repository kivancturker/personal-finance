# Technical Specification: Offline-First Personal Budget, Wealth & Side-Business OS

**Target Audience:** AI Coding Agent (Antigravity) / Developer  
**Deployment Model:** Zero-cost ($0/month), no App Store, mobile & web accessible  
**Primary Locale & Currency:** Türkiye (`tr-TR`), Turkish Lira (`TRY` / `₺`) with multi-currency support (`USD`, `EUR`)

---

## 1. Executive Summary & Core Goals

Build a **local-first Progressive Web App (PWA)** backed by a single **Google Sheet** (accessed via a **Google Apps Script** REST API) and fronted for AI agents (primarily Gemini) by a free **Cloudflare Workers Remote MCP Server** acting as a strict privacy firewall.

### Primary User Objectives
1. **Eliminate Unnecessary Spending:** Track *whether* an expense was mandatory or unnecessary and *why* (habit/trigger), surfaced right next to a dynamic daily spending limit.
2. **Payday-Aligned Cashflow Control:** Run budget cycles from the **5th to the 4th** (salary on the 5th, rent on the 15th), separating fixed non-negotiables from negotiable subscriptions.
3. **Restricted Wallet Awareness (Pluxee/Sodexo):** Track meal-card balance separately from liquid cash and net worth, while still auditing unnecessary meal-card purchases and measuring Pluxee efficiency.
4. **Wealth & Debt Clarity (₺40,000 → ₺100,000):** Track net worth from a Day-0 starting baseline (~₺40k), including Ziraat Bank accounts, credit cards, multi-month *taksit*/BNPL, gold/silver/FX investments with bank commissions & buyback spreads, and inflation-adjusted returns (TÜİK / ENAG / İTO).
5. **Isolated Side-Business P&L:** Track side-project costs (e.g., $100 Steam Direct fee) and revenue separately so business investments never trigger personal "unnecessary spending" alerts.
6. **Hard AI Privacy:** Enforce row-level (`is_private`) and category-level (`AI_Visibility`) redaction *in code* before any data reaches an LLM via MCP.

---

## 2. System Architecture & Tech Stack

### 2.1 High-Level Architecture
```text
[Mobile / Desktop Browser (PWA)]
   │  ├── Offline-First Storage: IndexedDB (Dexie.js)
   │  ├── Background Sync Queue (UUID idempotency)
   │  └── Hosted Free on Cloudflare Pages / GitHub Pages
   ▼ (HTTPS + Bearer Secret Token)
[Google Apps Script Web App (doGet / doPost)]
   │  ├── Idempotent CRUD + 1-Tap Balance Reconciliation
   │  ├── Monthly Trigger (1st @ 00:05 TRT): Recurring Snapshot
   │  └── Daily Trigger (18:00 TRT): Market_Rates Snapshot
   ▼
[Master Google Sheet (11 Tabs)]
   ▲
   │ (HTTPS + Secret Token)
[Cloudflare Workers Remote MCP Server (Free Tier)]
   │  ├── Strips `is_private = TRUE` rows & applies `AI_Visibility` rules
   │  └── Exposes Read/Write MCP Tools
   ▼
[Gemini / External AI Agents]
```

### 2.2 Recommended Tech Stack
- **Frontend (PWA):** Vite + React (TypeScript) + Tailwind CSS + `vite-plugin-pwa` (Workbox service worker, `manifest.json`, fullscreen standalone mobile mode).
- **Offline Storage:** IndexedDB via **Dexie.js** (stores local mirror of all tabs + `sync_queue` table).
- **Backend API:** **Google Apps Script** (bound to the Master Google Sheet), deployed as a Web App (`Execute as: Me`, `Who has access: Anyone`, guarded by a personal `API_SECRET` header/parameter stored only in the PWA's `localStorage` settings—never committed to Git).
- **Remote MCP Server:** TypeScript on **Cloudflare Workers (Free Plan)** using `@modelcontextprotocol/sdk` (Streamable HTTP / SSE transport).

### 2.3 Monorepo Folder Structure
```text
budget-os/
├── apps/
│   ├── pwa/                  # Vite + React + TypeScript + Tailwind PWA
│   │   ├── public/           # Icons, manifest assets
│   │   ├── src/
│   │   │   ├── db/           # Dexie IndexedDB schema & sync engine
│   │   │   ├── domain/       # Pure calculation engines (Safe-to-Spend, Taksit, P&L, Wishlist)
│   │   │   ├── components/   # Reusable UI (QuickPresets, SyncBadge, PrivacyToggle)
│   │   │   ├── pages/        # Home, Log, Recurring, Wealth, Business, Wishlist, Settings
│   │   │   └── api/          # Apps Script fetch client
│   │   └── vite.config.ts
│   ├── apps-script/          # Google Apps Script (.gs) files (clasp-compatible)
│   │   ├── Code.gs           # doGet, doPost, auth, UUID deduplication
│   │   ├── Triggers.gs       # Monthly recurring snapshot & daily Market_Rates job
│   │   └── Setup.gs          # One-click script to initialize all 11 tabs & headers
│   └── mcp-worker/           # Cloudflare Workers Remote MCP Server (V3)
│       ├── src/
│       │   ├── index.ts      # Worker entry + OAuth/Bearer auth
│       │   ├── privacy.ts    # is_private & AI_Visibility firewall
│       │   └── tools.ts      # MCP tool definitions & handlers
│       └── wrangler.toml
└── packages/
    └── shared/               # Shared TypeScript interfaces & Zod schemas
```

---

## 3. Google Sheets Data Model (11 Tabs)

> **Security Rule:** Never store bank passwords, PINs, IBANs, or full credit card numbers. Store display labels only (e.g., `Ziraat Vadesiz (TRY)`, `Ziraat Bankkart`).

All mutable tables include:
- `id`: Client-generated UUID v4 (enables idempotent offline retries).
- `is_private`: Boolean (`TRUE`/`FALSE`, default `FALSE`) for MCP redaction.
- `updated_at`: ISO-8601 timestamp.

### Tab 1: `Accounts` (Day-0 Baseline & Wallets)
| Column | Type | Example / Enum | Notes |
| :--- | :--- | :--- | :--- |
| `id` | UUID | `acc_ziraat_try` | Unique key |
| `account_name` | String | `Ziraat Vadesiz (TRY)`, `Ziraat Altın/Gümüş`, `Ziraat Bankkart`, `Pluxee` | Display label |
| `bank_name` | String | `Ziraat Bank`, `Pluxee`, `Cash` | Institution metadata |
| `account_type` | Enum | `cash` \| `investment` \| `credit_card` \| `meal_card` | Separates assets, liabilities, restricted wallets |
| `currency` | Enum | `TRY` \| `USD` \| `EUR` | Native currency |
| `starting_balance` | Number | `25000`, `15000`, `-6000`, `4500` | Day-0 snapshot (credit card debt is negative) |
| `counts_in_net_worth`| Boolean | `TRUE` (`FALSE` for `meal_card`) | Excludes Pluxee from ₺100k goal |
| `statement_day` | Integer | `15` (cards only) | *Hesap kesim günü* |
| `due_day` | Integer | `25` (cards only) | *Son ödeme günü* |
| `is_private` | Boolean | `FALSE` | MCP filter |

### Tab 2: `Income` (Non-Business Employment & Allowance)
| Column | Type | Example / Enum | Notes |
| :--- | :--- | :--- | :--- |
| `id` | UUID | — | Unique key |
| `date` | Date | `2026-12-05` | Actual received date |
| `expected_day` | Integer | `5` (salary), `1` (Pluxee) | Drives Cashflow Calendar |
| `type` | Enum | `salary` \| `overtime` \| `meal_allowance` \| `other_personal` | Only `salary` funds Safe-to-Spend; `overtime` boosts goals |
| `target_account` | String | `Ziraat Vadesiz (TRY)` \| `Pluxee` | Destination wallet |
| `amount` | Number | `65000` | Always in `TRY` |
| `is_recurring` | Boolean | `TRUE` | Used for monthly forecasting |
| `notes` | String | `December salary` | Optional |
| `is_private` | Boolean | `TRUE` (default for `salary`) | MCP filter |

### Tab 3: `Recurring` (Non-Negotiables & Subscriptions)
| Column | Type | Example / Enum | Notes |
| :--- | :--- | :--- | :--- |
| `id` | UUID | — | Unique key |
| `name` | String | `Rent`, `AI Agent Pro`, `Netflix`, `Amazon Prime`, `iCloud+` | Item label |
| `category` | Enum | `non_negotiable` \| `subscription` | Keeps rent separate from negotiable subs |
| `amount` | Number | `20` (USD) or `18000` (TRY) | Original billing amount |
| `currency` | Enum | `TRY` \| `USD` \| `EUR` | Converted using latest `Market_Rates` |
| `billing_cycle` | Enum | `monthly` \| `yearly` | Yearly normalized as `amount / 12` |
| `billing_day` | Integer | `15` (rent), `10` (Netflix) | Powers Upcoming Renewals & Cashflow Calendar |
| `payment_method` | String | `Ziraat Vadesiz (TRY)` \| `Ziraat Bankkart` | Source account |
| `is_mandatory` | Boolean | `TRUE` (rent, iCloud), `FALSE` (Netflix) | `FALSE` subs count toward Unnecessary Spend |
| `status` | Enum | `active` \| `paused` \| `canceled` | Controls active burn rate |
| `is_private` | Boolean | `FALSE` | MCP filter |

### Tab 4: `Expenses` (Variable Daily Spending & Adjustments)
| Column | Type | Example / Enum | Notes |
| :--- | :--- | :--- | :--- |
| `id` | UUID | — | Unique key |
| `date` | Date | `2026-12-12` | Transaction date |
| `amount` | Number | `210` | Total amount (`unit_price * quantity`) in `TRY` |
| `quantity` | Number | `6` (default `1`) | Supports Routine Preset multipliers (e.g., `6 × 5L Water`) |
| `entry_kind` | Enum | `expense` \| `transfer` \| `reconciliation` | `transfer` = card bill pay; `reconciliation` = 1-tap balance sync |
| `payment_method` | String | `Ziraat Bankkart` \| `Pluxee` \| `Ziraat Vadesiz (TRY)` | Source account |
| `target_account` | String | `Ziraat Bankkart` (for `transfer` only) | Prevents double-counting card payments |
| `tags` | String | `groceries, home` | Comma-separated tags |
| `is_mandatory` | Boolean | `TRUE` \| `FALSE` | Core habit-tracking flag |
| `reason` | String | `Essentials`, `Work`, `Impulse`, `Boredom`, `Too tired to cook` | Conditional chip based on `is_mandatory` |
| `notes` | String | `6x 5L water` | Optional |
| `is_private` | Boolean | `FALSE` | MCP filter |

### Tab 5: `Installments` (Credit Card Taksit & BNPL)
| Column | Type | Example / Enum | Notes |
| :--- | :--- | :--- | :--- |
| `id` | UUID | — | Unique key |
| `item_name` | String | `Noise-Canceling Headphones` | Purchase label |
| `provider` | String | `Ziraat Bankkart` \| `Hepsipay` | Linked card or BNPL provider |
| `total_amount` | Number | `12000` | Total price including *vade farkı* |
| `total_months` | Integer | `6` | Number of installments |
| `monthly_amount` | Number | `2000` | `total_amount / total_months` |
| `start_month` | String | `2026-12` (`YYYY-MM`) | First billing cycle; `remaining_months` derived dynamically |
| `is_mandatory` | Boolean | `FALSE` | Surfaces impulse taksit in unnecessary analytics |
| `reason` | String | `Impulse` | Habit trigger |
| `is_private` | Boolean | `FALSE` | MCP filter |

### Tab 6: `Business` (Isolated Side-Business P&L)
| Column | Type | Example / Enum | Notes |
| :--- | :--- | :--- | :--- |
| `id` | UUID | — | Unique key |
| `date` | Date | `2026-12-12` | Transaction date |
| `project` | String | `Steam Game` | Groups P&L per venture |
| `entry_type` | Enum | `income` \| `cost` | Strictly separate from personal spending |
| `category` | String | `Platform Fee`, `Assets`, `Hosting`, `Sales` | Business category |
| `amount` | Number | `100` | Original currency amount |
| `currency` | Enum | `TRY` \| `USD` \| `EUR` | e.g., `USD` for $100 Steam Direct fee |
| `try_amount` | Number | `3510` | Locked `TRY` value at transaction time |
| `payment_method` | String | `Ziraat Bankkart` | Deducts from cash/card balance |
| `notes` | String | `Steam Direct submission fee` | Optional |
| `is_private` | Boolean | `FALSE` | MCP filter |

### Tab 7: `Investments` (Gold, Silver, FX, Funds & Bank Commissions)
| Column | Type | Example / Enum | Notes |
| :--- | :--- | :--- | :--- |
| `id` | UUID | — | Unique key |
| `date` | Date | `2026-12-06` | Exact buy/sell date (used for inflation compounding) |
| `asset` | Enum | `gold_gram` \| `silver_gram` \| `usd` \| `eur` \| `fund` \| `stock` | Asset identifier |
| `action` | Enum | `buy` \| `sell` | Asset transfer (not an expense) |
| `quantity` | Number | `5.0` | Grams or units |
| `unit_price` | Number | `3150` | Entry price per unit in `TRY` |
| `commission_fee` | Number | `45` | Bank commission + BSMV/taxes in `TRY` |
| `total_paid` | Number | `15795` | `(quantity * unit_price) + commission_fee` |
| `bank` | String | `Ziraat Bank` | Institution |
| `is_private` | Boolean | `FALSE` | MCP filter |

### Tab 8: `Goals` (Milestones & Monthly Caps)
| Column | Type | Example / Enum | Notes |
| :--- | :--- | :--- | :--- |
| `id` | UUID | — | Unique key |
| `goal_type` | Enum | `wealth_milestone` \| `unnecessary_cap` \| `monthly_savings` \| `subscription_cap` | Drives dashboard meters |
| `name` | String | `Reach 100k TRY`, `Monthly Unnecessary Cap` | Display label |
| `target_amount` | Number | `100000`, `4000`, `15000` | Target in `TRY` |
| `target_tag` | String | `delivery` (optional) | For tag-specific reduction goals |
| `cycle_month` | String | `2026-12` or `ALL` | Scope |
| `deadline` | Date | `2027-06-05` | Optional |

### Tab 9: `Wishlist` ("Want to Buy" Decision Engine)
| Column | Type | Example / Enum | Notes |
| :--- | :--- | :--- | :--- |
| `id` | UUID | — | Unique key |
| `item_name` | String | `Steam Direct Fee`, `Mechanical Keyboard` | Item name |
| `price` | Number | `100` | Estimated cost |
| `currency` | Enum | `TRY` \| `USD` \| `EUR` | Auto-converted to `TRY` |
| `scope` | Enum | `personal` \| `business` | Business items follow project priority |
| `need_score` | Integer | `1`–`5` | Adjustable slider |
| `want_score` | Integer | `1`–`5` | Adjustable slider |
| `why_reason` | String | `Required to publish game` | Justification |
| `cooldown_until` | Date | `2026-12-14` | Auto-set +48h for personal items with `need_score <= 2` |
| `status` | Enum | `watching` \| `bought` \| `skipped` | `skipped` adds to "Money Saved by Walking Away" counter |

### Tab 10: `Market_Rates` (Daily Treasury Log)
| Column | Type | Example / Enum | Notes |
| :--- | :--- | :--- | :--- |
| `date` | Date | `2026-12-12` | Primary key (1 row/day) |
| `usd_try` | Number | `35.10` | Daily USD/TRY |
| `eur_try` | Number | `37.20` | Daily EUR/TRY |
| `gold_gram_try` | Number | `3120` | Daily gram gold |
| `silver_gram_try` | Number | `36.50` | Daily gram silver |
| `rate_type` | Enum | `ziraat_buy` \| `tcmb` \| `spot` | Indicates whether spread is already applied |

### Tab 11: `Inflation` (Multi-Source Monthly Rates)
| Column | Type | Example / Enum | Notes |
| :--- | :--- | :--- | :--- |
| `month` | String | `2026-11` (`YYYY-MM`) | Reference month |
| `source` | Enum | `TUIK` \| `ENAG` \| `ITO` | Inflation index |
| `monthly_pct` | Number | `2.88` | Monthly % change |
| `source_url` | String | `https://...` | Verified official URL |
| `credibility_note` | String | `Official TÜİK press release` | Logged by Gemini/user |
| `updated_at` | ISO Date | `2026-12-04T10:00:00Z` | Audit timestamp |

### Tab 12 (Config): `Config` (Key-Value & Presets)
Stores JSON or structured columns for:
- `cycle_start_day`: `5`
- `ziraat_spread_pct`: `1.8` (fallback estimate if `Market_Rates.rate_type != 'ziraat_buy'`)
- `tags`: `["groceries", "commute", "coffee", "dining", "health", "home", "tech", "social"]`
- `mandatory_reasons`: `["Essentials", "Work", "Health", "Bills", "Family"]`
- `unnecessary_reasons`: `["Impulse", "Boredom", "Too tired to cook", "Convenience", "Social pressure"]`
- `routine_presets`: JSON array of quick-log buttons:
  - `{"id":"go_office","label":"🚇 Go to Office","unit_price":80,"tags":["commute"],"is_mandatory":true,"reason":"Work","payment_method":"Ziraat Bankkart","default_qty":1,"quick_qtys":[1,2]}`
  - `{"id":"ret_office","label":"🚇 Return from Office","unit_price":80,"tags":["commute"],"is_mandatory":true,"reason":"Work","payment_method":"Ziraat Bankkart","default_qty":1,"quick_qtys":[1,2]}`
  - `{"id":"water_5l","label":"💧 5L Water","unit_price":35,"tags":["groceries","home"],"is_mandatory":true,"reason":"Essentials","payment_method":"Pluxee","default_qty":1,"quick_qtys":[1,2,6]}`
- `AI_Visibility`: `{"share_salary": false, "share_investments": "PERCENT_ONLY", "share_business": true}`

---

## 4. Core Domain Formulas & Business Logic

All calculations MUST live in pure, unit-tested TypeScript functions inside `apps/pwa/src/domain/`.

### 4.1 Payday-Aligned Cycle (5th to 4th)
Given `today` and `cycle_start_day = 5`:
- If `today.day >= 5`: cycle is `[YYYY-MM-05, nextMonth-04]`.
- If `today.day < 5`: cycle is `[prevMonth-05, YYYY-MM-04]`.

### 4.2 Safe-to-Spend & Daily Pacing
- **Monthly Recurring Cost (`TRY`):** Sum of all `active` rows in `Recurring`, converting `USD`/`EUR` using latest `Market_Rates` and dividing `yearly` items by `12`.
- **Active Taksit Monthly Cost:** Sum of `monthly_amount` for all `Installments` where `current_cycle` falls within `[start_month, start_month + total_months - 1]`.
- **Monthly Safe-to-Spend (Cash):**
  $$\text{SafeToSpend} = \text{FixedSalary} - \text{NonNegotiables} - \text{ActiveSubscriptions} - \text{ActiveTaksitMonthly} - \text{MonthlySavingsGoal}$$
  *(Overtime and Pluxee are strictly excluded from `FixedSalary` here.)*
- **Remaining Safe-to-Spend:**
  $$\text{RemainingSafeToSpend} = \text{SafeToSpend} - \text{CycleCashAndCardVariableExpenses}$$
  *(Excludes `entry_kind = 'transfer'`, `entry_kind = 'reconciliation'`, `payment_method = 'Pluxee'`, and `Business` costs.)*
- **Dynamic Daily Limit:**
  $$\text{TodayLimit} = \frac{\text{RemainingSafeToSpend}}{\max(1, \text{DaysLeftInCycle})}$$
- **Daily Savings Target:**
  $$\text{DailySavingsTarget} = \frac{\text{MonthlySavingsGoal}}{\text{TotalDaysInCycle}}$$

### 4.3 Unnecessary Spend & Pluxee Efficiency
- **Total Unnecessary Spend (Cycle):**
  $$\text{UnnecessarySpend} = \sum \text{Expenses}(is\_mandatory=\text{FALSE}) + \sum \text{ActiveSubscriptions}(is\_mandatory=\text{FALSE})$$
  *(Includes Pluxee unnecessary expenses, tagged with a `Pluxee` badge so meal-card habits are visible.)*
- **Pluxee Efficiency Score:**
  $$\text{PluxeeEfficiency} = \frac{\text{Mandatory Pluxee Spend}}{\text{Total Pluxee Spend}} \times 100\%$$

### 4.4 Net Worth & ₺100,000 Milestone
$$\text{NetWorth} = \sum \text{CashBalances} + \text{InvestmentMarketValue} - \text{TotalCardDebt} - \text{RemainingTaksitLiability}$$
- Exclude accounts where `counts_in_net_worth = FALSE` (Pluxee).
- Display two toggleable views on the ₺100k card:
  1. **Contribution View:** Starting Net Worth + Cumulative Cash Saved + Total Investment Principal Entered.
  2. **Market Value View:** Live `NetWorth` + secondary purchasing-power readout in **grams of gold** and **USD**.

### 4.5 Investments: Break-Even, Ziraat Spread & Real Return
- **Effective Buyback Unit Price:** If `Market_Rates.rate_type === 'ziraat_buy'`, use directly; otherwise apply `spot_price * (1 - ziraat_spread_pct / 100)`.
- **Effective Break-Even Price:**
  $$\text{BreakEven} = \frac{\text{TotalPaid (Principal + Commission)}}{\text{Quantity}}$$
- **Nominal Net P&L:**
  $$\text{NominalPnL} = (\text{Quantity} \times \text{EffectiveBuybackPrice}) - \text{TotalPaid}$$
- **Inflation-Adjusted (Real) Return (V3):** Compound monthly rates from `Inflation` for the selected source (`TUIK` / `ENAG` / `ITO`) from `investment.date` to `today`:
  $$\text{InflationFactor} = \prod_{m} \left(1 + \frac{\text{monthly\_pct}_m}{100}\right), \quad \text{RealPnL} = (\text{Quantity} \times \text{EffectiveBuybackPrice}) - (\text{TotalPaid} \times \text{InflationFactor})$$

### 4.6 Want-to-Buy Decision Logic
- If `scope === 'business'` and `need_score >= 4`: Label **Project Priority** (buy once post-rent cash runway covers it).
- If `scope === 'personal'`: $\text{PriorityScore} = (\text{need\_score} \times 2) + \text{want\_score}$ (max 15):
  - `need_score >= 4`: **Buy Now** (if within `RemainingSafeToSpend`) or **Next Payday (5th)**.
  - `need_score` 2–3: **End-of-Cycle** (buy only if under `unnecessary_cap`).
  - `need_score === 1`: **48h Cooldown + Waitlist** (estimate months until affordable from monthly surplus without delaying the ₺100k goal).

---

## 5. Offline-First Sync & Apps Script API Contract

### 5.1 Offline Queue (PWA)
1. Every create/update/delete writes immediately to **IndexedDB** and updates React state optimistically.
2. Each mutation is appended to `sync_queue` with `{ id, tab, action, payload, synced: false, created_at }`.
3. Sync triggers automatically on:
   - App startup (if `navigator.onLine`)
   - `window.addEventListener('online', flushQueue)`
   - Manual **"Sync Now"** tap in the header (shows pending badge count).

### 5.2 Apps Script REST Contract
- **Authentication:** Every request includes `token` (matching Script Property `API_SECRET`). Reject mismatches with `401`.
- **`GET ?token=...&action=bootstrap`**: Returns all tabs' data + `Config` in one payload for fast PWA hydration.
- **`POST ?token=...`**: Accepts a batch array of queued mutations:
  ```json
  {
    "mutations": [
      { "tab": "Expenses", "action": "upsert", "payload": { "id": "uuid-1", "date": "2026-12-12", "amount": 80, ... } }
    ]
  }
  ```
- **Idempotency:** For `upsert`, check if `payload.id` already exists in column A of `tab`. If found, update in place; otherwise append row. Return `{ synced_ids: [...] }`.
- **1-Tap Balance Sync:** Client calculates `delta = actual_bank_balance - app_calculated_balance` and submits a normal `Expenses` upsert with `entry_kind: "reconciliation"`, `amount: Math.abs(delta)`, `notes: "1-Tap Balance Sync"`.

### 5.3 Scheduled Apps Script Triggers
1. **Monthly Recurring Snapshot (`1st of month @ 00:05 TRT`):** Snapshots active `Recurring` rows and recurring `Income` into a locked history log so future rent/subscription price changes never alter historical months.
2. **Daily Treasury Job (`Daily @ 18:00 TRT`):** Fetches daily `USD/TRY`, `EUR/TRY`, `Gold (gram)`, `Silver (gram)` via `GOOGLEFINANCE` / TCMB public XML and appends one row to `Market_Rates`.

---

## 6. Remote MCP Server Specification (Cloudflare Workers — V3)

### 6.1 Privacy Firewall (`privacy.ts`)
Before serializing any tool response to an AI agent:
1. Drop every row where `is_private === true`.
2. Read `Config.AI_Visibility`:
   - If `share_salary === false`: strip all `Income` rows where `type === 'salary'` and omit raw salary totals from summaries (return percentages only).
   - If `share_investments === 'PERCENT_ONLY'`: return allocation % and ROI % without raw `TRY` balances.
   - If `share_business === false`: block `Business` tab reads.

### 6.2 MCP Tools
| Tool Name | Mode | Description |
| :--- | :--- | :--- |
| `get_spending_breakdown(cycle_month)` | Read | Returns totals by tag, mandatory vs. unnecessary split, top unnecessary reasons, and Pluxee efficiency (redacted). |
| `get_goal_progress()` | Read | Returns % progress toward ₺100k milestone, unnecessary cap %, and daily pacing status. |
| `get_subscriptions()` | Read | Lists active subscriptions with annualized `TRY` cost and renewals in the next 7 days. |
| `get_taksit_forecast()` | Read | Lists active installments, monthly burden, and month when payments drop. |
| `log_expense(amount, tags, is_mandatory, reason, payment_method, quantity)` | Write | Logs a new expense directly to the Sheet via Apps Script. |
| `save_market_data(inflation_rows, market_rates_row)` | Write | Allows Gemini to save user-confirmed monthly TÜİK/ENAG/İTO rates (with `source_url` & `credibility_note`) after the monthly prompt around the 4th. |

---

## 7. Phased Implementation Roadmap (Start Small)

Antigravity should implement and verify each stage sequentially before starting the next.

### Stage 1 (V1 — Daily Control MVP)
- **Deliverables:**
  1. `Setup.gs` (creates all 11 tabs + `Config` headers upfront so V2/V3 require zero migrations) + `Code.gs` (`bootstrap` + batch `upsert` with UUID deduplication).
  2. Offline-first PWA (`apps/pwa`) with Dexie IndexedDB + sync queue + Settings screen (Apps Script URL & secret token).
  3. **Home Dashboard:** 5th-to-4th cycle indicator, **Unnecessary Spend Remaining** meter, **Today's Limit vs. Daily Savings Pace**, **Pluxee Balance + Efficiency** pill, and **Cashflow Calendar (Next 14 Days)**.
  4. **Fast Log Screen:** Routine Presets strip with `×1 / ×2 / ×6` multipliers (Go/Return Office ₺80, 5L Water ₺35), Amount input, Mandatory/Unnecessary toggle, Tag chips, Conditional Reason chips, Payment Method chips, and `🔒 Private` toggle.
  5. **Accounts & Recurring Screens:** Ziraat accounts with **1-Tap Balance Sync**, Non-Negotiables (Rent on 15th), and TRY/USD Subscriptions with annualized cost & What-If Cancel toggle.

### Stage 2 (V2 — Wealth, Taksit, Business & Wishlist)
- **Deliverables:**
  1. `Triggers.gs`: 1st-of-month recurring snapshot + daily 18:00 TRT `Market_Rates` job.
  2. **Wealth Screen:** ₺40k → ₺100k Net Worth tracker (Contribution vs. Market Value + Gold/USD readout), Ziraat Bankkart statement forecast, **Taksit/BNPL** tracker with drop-off countdown, and **Investments** ledger (buy date, commissions, Ziraat spread P&L).
  3. **Side-Business Screen:** Project-based P&L (`Business` tab) with multi-currency support ($100 Steam fee).
  4. **Want-to-Buy Screen:** `Wishlist` with adjustable 1–5 Need/Want sliders, timing recommendation, 48h cooldown, and "Skipped" savings counter.

### Stage 3 (V3 — AI Privacy Firewall & Multi-Source Inflation)
- **Deliverables:**
  1. `apps/mcp-worker`: Cloudflare Workers Remote MCP server implementing `privacy.ts` and all 6 MCP tools.
  2. **Inflation Module:** Monthly reminder banner in PWA (active days 4–7 if current month's `Inflation` rows are missing) + TÜİK / ENAG / İTO real-return toggle on the Investments screen.

---

## 8. Non-Functional & UX Requirements
- **3-Second Mobile Logging:** Opening the PWA and logging a routine preset or coffee must take $\le 3$ taps and work with zero network latency.
- **Mobile-First Design:** Bottom navigation bar, thumb-friendly chips, clean dark/light theme, high-contrast status pills (green = ahead of pace, amber = near cap, red = over cap).
- **Zero Secrets in Repo:** `API_SECRET`, Apps Script URL, and MCP OAuth tokens must be configured via environment variables (`wrangler secret`, gitignored `.dev.vars`) or the PWA's local Settings screen.

---

## 9. V2 Expansion Specification (Implemented)

> **Implementation Note:** All Stage 1–3 deliverables and Section 9 V2 expansions (§§9.1–9.11) are implemented across `packages/shared`, `apps/apps-script`, `apps/pwa`, and `apps/mcp-worker`. Existing Google Sheets can be upgraded non-destructively via **Budget OS → Migrate Sheet Headers (V2 Safe Upgrade)** (`migrateBudgetOSHeaders()`).

### 9.1 Remove Demo Data Banner & Auto-Seeding
- Completely remove `is_demo_data` tracking, auto-seeding mock data on first visit, and the *"Viewing starter demo data"* banner from the PWA (`seed.ts`, `useBudgetData.ts`, `HomePage.tsx`).
- Clean empty state launches with a friendly **Start Setup Wizard** or **Pull from Sheet** CTA.

### 9.2 Frontend Privacy Censoring (Eye Toggle)
- **Default Hidden on Load (`•••••• ₺`):**
  - Entire **Accounts** page (top summary strip, every account/wallet/card balance, and every income row including Salary & Meal Allowance).
  - **Salary** and **Meal Allowance** amounts anywhere else they appear (e.g., Home Dashboard cashflow breakdown).
  - **Wealth** page Net Worth & Investment totals (covered by the global toggle).
- **Controls:**
  - Global **Eye Toggle** (*Reveal All / Hide All*) in header / Accounts page.
  - Per-card / per-row **Eye Toggle** so the user can reveal a single account, salary, or meal allowance independently without exposing everything else.

### 9.3 Multi-Bank Accounts, Physical Cash Wallet & Temporary/Closed Credit Cards
- **Multiple Banks:** First-class support for multiple banks (e.g., Ziraat Bank cash/card/investments + DenizBank cash/investments + additional credit cards).
- **Physical Cash Wallet (`physical_cash`):** Add `physical_cash` to `AccountType` (`Cash on Me`) so physical cash payments deduct from pocket cash, ATM withdrawals are `Bank → Cash on Me` transfers, and current pocket cash is always visible.
- **Archivable Credit Cards / Accounts (`status`):** Add `status: 'active' | 'closed'` on `Accounts` so temporary credit cards can be closed/archived later (hidden from Fast Log & active cards while preserving all historical expenses/receipts).
- **Subscriptions Bound to Specific Cards/Accounts:** Keep `payment_method` binding on `Recurring`, add full **Edit** support for existing recurring items, and aggregate per-card subscriptions into each card's Statement Forecast.

### 9.4 Credit Card Unpaid Balance Interest & Taksit Linking
- **Credit Card Interest Fields on `Accounts`:**
  - `monthly_interest_rate_pct` (number, e.g., `4.25` — nominal monthly revolving rate, editable by user or AI).
  - `unpaid_statement_balance` (number, optional unpaid portion carried over from the last statement).
  - Compute and display both nominal monthly interest and **Türkiye effective tax-inclusive interest** (`nominal × 1.30`, accounting for **15% KKDF + 15% BSMV**) on the Card Statement Forecast card.
- **Taksit Accuracy Across Multiple Credit Cards:**
  - Bind each `Installment` strictly to a specific Credit Card account (`provider` selector of credit cards + optional BNPL).
  - Display clearly per card without double-counting: **Current Debt (`Güncel Borç`)**, **This Cycle's Taksit**, and **Remaining Future Taksit Liability**.

### 9.5 Variable Salary Adjustments (Overtime `+` & Vacation/Unpaid Leave Cuts `-`)
- Keep permanent recurring base salary unchanged while allowing cycle-specific variable adjustments on `Income`:
  - Add `salary_deduction` to `IncomeType` (or signed adjustment handling):
    - **Overtime / Bonus (`overtime`):** Add optional `counts_in_safe_to_spend: boolean` (default `false` → boosts Savings/Wealth; `true` → adds to that cycle's Safe-to-Spend).
    - **Vacation / Unpaid Leave / Cut (`salary_deduction`):** Subtracts from that cycle's net salary and Safe-to-Spend (and from target account balance if recorded as net vs gross, clearly labeled).

### 9.6 Full Historical Spending & Discrepancy Detection
- **Account Anchor (`balance_as_of_date`):**
  - Add `balance_as_of_date` (`YYYY-MM-DD`) on `Accounts` (defaults to the date `starting_balance` was set).
  - Add optional `affects_balance: boolean` (default `true`) on `Expenses` (and `Income`).
  - Any expense dated **before** `account.balance_as_of_date` OR with `affects_balance === false` (*"Historical / Already in balance"*) is preserved in full spending history, receipt viewer, and analytics, **without** subtracting again from current account balances or reducing current cycle Safe-to-Spend limits.
- **Smart Discrepancy Detection (Upgraded 1-Tap Balance Check):**
  - When the user enters their actual bank/wallet balance and a non-zero discrepancy is detected, show the exact difference (`₺X unaccounted`) with **2 choices**:
    1. **Log Missing Expense / Receipt** (pre-filled with the discrepancy amount and account), OR
    2. **Quick-Reconcile** (posts a `reconciliation` adjustment).
  - When discrepancy is `₺0`, display an **Exact Match ✓** confirmation.
- **Dedicated Expense History & Receipt Viewer:** Searchable & filterable by month, account, tag, mandatory/unnecessary, and merchant.

### 9.7 End-of-Day (EOD) Operations & Detailed Receipt Structure
- **Receipt Fields on `Expenses`:**
  - `merchant`: Store/vendor name (e.g., `Migros`, `BİM`, `Getir`, `Starbucks`).
  - `receipt_items`: Optional JSON array of line items:
    `{ id, name, qty, unit_price, line_total, is_mandatory, reason, tag }`.
  - **Mixed Receipt Splitting:** When `receipt_items` is present, domain calculations (`calculateSafeToSpend`, `calculateUnnecessaryMetrics`, tag breakdowns) aggregate mandatory vs. unnecessary totals **per line item**, so a single supermarket receipt accurately splits essentials from impulse snacks! Single-item fast logging remains ≤3 taps.
  - Clicking any past expense opens a **Receipt Detail Drawer** displaying merchant, payment method, date, itemized breakdown, and mandatory/unnecessary totals.
- **End-of-Day (EOD) Check-In Flow:**
  - Dedicated EOD mode to batch-enter today's receipts & cash payments, review today's Mandatory vs. Unnecessary totals against Today's Limit, and run a quick **Cash on Me** / card discrepancy check.

### 9.8 EFT / FAST / Havale Transactions & Saved Contacts (No IBANs)
- **Transfer Modes in Fast Log:**
  1. **Between My Own Accounts (`entry_kind: 'transfer'`):** Moves amount from `payment_method` → `target_account` + optional **`transfer_fee`** (₺, e.g., `6.39`) deducted from `payment_method` so balances stay exact.
  2. **Send to Someone Else (Outgoing EFT / FAST / Havale):** Deducts `amount + transfer_fee` from `payment_method`, records `recipient_name` (`merchant`), `recipient_bank`, `transfer_channel` (`FAST` | `EFT` | `Havale`), and Mandatory/Unnecessary + Reason/Tag.
  3. **Receive from Someone Else (Incoming EFT / FAST):** Logs an inflow to `target_account` with sender name & bank without altering fixed monthly salary.
- **Saved Contacts / Recipients (`Config.saved_contacts` — Strictly NO IBANs):**
  - Schema: `{ id, name, bank_name, relation, default_is_mandatory, default_reason, notes }`.
  - 1-tap recipient chips in Fast Log EFT/FAST mode + ability to bind regular transfers (e.g., monthly support to Sister) as `Recurring` items so they appear on the Cashflow Calendar & Safe-to-Spend.

### 9.9 Investments: Buy/Sell Commissions, Interactive Chart & Per-Bank Metal Prices
- **Buy & Sell Commissions + Realized vs. Unrealized P&L:**
  - Apply `commission_fee` accurately on both `buy` (increases cost basis) and `sell` (reduces net proceeds).
  - Compute and display **Realized P&L** (from sales) separately from **Unrealized P&L** (open positions).
- **Interactive Price + Buy/Sell Marker Graph:**
  - Per-asset SVG/interactive chart on the Wealth page plotting historical `Market_Rates` + transaction unit prices over time, overlaid with **▲ Buy** (green) and **▼ Sell** (red/amber) markers showing qty, price, commission, and realized P&L on hover/tap.
- **Per-Bank Precious Metal Prices (e.g., Ziraat Bank vs. DenizBank):**
  - Support bank-specific buy/sell rates (`bank_name`, `gold_buy_try`, `gold_sell_try`, `silver_buy_try`, `silver_sell_try` or `bank_spreads` map in `Config` + optional `bank_name` column on `Market_Rates`).
  - Fall back automatically to TCMB/spot adjusted by per-bank spread % when direct bank quotes aren't logged; allow both User and AI (via MCP) to save exact bank quotes.

### 9.10 Full AI Visibility (When Permitted) & Provenance Audit Trail (`User` vs `AI`)
- **Expanded `AI_Visibility` in Settings:**
  - Add granular toggles: `share_salary`, `share_accounts_and_balances`, `share_credit_cards`, `share_investments` (`NONE` | `PERCENT_ONLY` | `FULL`), `share_business`, `share_receipts`, and `include_private_rows` (default `false` — rows marked `🔒 Private` stay hidden unless explicitly enabled).
  - Include a convenient **"Permit Full AI Planning Access"** preset button in Settings.
- **Expanded MCP Tools (`apps/mcp-worker/`):**
  - Add read tools for accounts/balances, credit cards & interest rates, investments, and receipts (all strictly gated by `AI_Visibility`).
  - Add write tools allowing AI to update bank credit card interest rates and per-bank precious metal prices (always tagged `updated_by: 'ai'` with `source_note`).
- **Provenance / Audit Trail (`created_by` & `updated_by`):**
  - Add `created_by: 'user' | 'ai'` and `updated_by: 'user' | 'ai'` across mutable entities and Google Sheet tabs.
  - Display a subtle **`You` / `AI`** badge in the UI on AI-created or AI-updated records (interest rates, market rates, inflation, expenses); user edits flip `updated_by` back to `'user'`.

### 9.11 Backwards-Compatible Google Sheets Migration (`Setup.gs`)
- Add `migrateBudgetOSHeaders()` to `apps/apps-script/Setup.gs` (and to the `Budget OS` custom sheet menu) that safely appends any newly added V2 columns to existing Google Sheet tabs **without deleting or modifying any existing user data rows**.