# Budget OS — Personal Finance, Wealth & Side-Business OS

Offline-first Progressive Web App (PWA) backed by a single Google Sheet (via Google Apps Script) and fronted for AI agents by a free Cloudflare Workers Remote MCP Server acting as a strict privacy firewall. Designed for zero-cost ($0/month) personal finance control in Türkiye (`TRY` with `USD`/`EUR` support).

## Monorepo Structure

```text
├── apps/
│   ├── pwa/           # Vite + React + TypeScript + Tailwind + Dexie IndexedDB PWA
│   ├── apps-script/   # Google Apps Script REST API (Setup.gs + Code.gs + Triggers.gs)
│   └── mcp-worker/    # Cloudflare Workers Remote MCP Server + AI Privacy Firewall
└── packages/
    └── shared/        # Shared TypeScript interfaces, Zod schemas & defaults (all 12 tabs)
```

## Quick Start

```bash
# Install dependencies
pnpm install

# Start local PWA dev server (http://localhost:5173)
pnpm dev

# Run all unit tests (PWA domain engines + MCP privacy firewall & tools)
pnpm test

# Typecheck & build production PWA bundle (with service worker)
pnpm typecheck && pnpm build
```

## Included Modules

1. **Google Apps Script Backend (`apps/apps-script/`)**
   - `Setup.gs`: One-click `setupBudgetOS()` creates all 11 data tabs + `Config` + `Recurring_History`, plus a custom `Budget OS` menu in Google Sheets.
   - `Code.gs`: `API_SECRET`-guarded `doGet` (`bootstrap` & `ping`) and `LockService`-protected `doPost` batch `upsert`/`delete` with UUID deduplication.
   - `Triggers.gs`: Monthly 1st @ 00:05 TRT `Recurring_History` snapshot + Daily 18:00 TRT TCMB FX & Gold/Silver `Market_Rates` job.
2. **Offline-First PWA (`apps/pwa/`)**
   - **Start-from-Scratch Setup Wizard**: Guided 4-step onboarding (Payday & Goals → Accounts → Salary & Meal Card → Rent & Bills) to wipe mock data and enter your real numbers cleanly.
   - **Home Dashboard**: Payday-aligned cycle indicator, Today's Dynamic Limit vs. Daily Savings Pace, Unnecessary Spend Remaining meter, Pluxee Balance + Efficiency pill, Next 14 Days Cashflow Calendar, and Monthly Inflation Reminder (days 4–7).
   - **Fast Log (≤3 taps)**: 1-Tap Routine Presets with multipliers + Undo toast, Mandatory/Unnecessary toggle with conditional Reason chips, Tag chips, Payment Method chips, Card Pay / Transfer mode, and `🔒 Private` toggle.
   - **Accounts & Recurring**: 1-Tap Balance Sync reconciliation, Income logging, Non-Negotiables (Rent & bills), and multi-currency Subscriptions with live What-If Cancel simulation.
   - **Wealth, Taksit & Inflation**: Net Worth milestone (Contribution vs. Market Value + Gold/USD purchasing power), Card Statement Forecast, Taksit/BNPL drop-off forecast, Investments ledger with Ziraat buyback spread & commissions, **Nominal vs. Real (`TÜİK` / `ENAG` / `İTO`) P&L toggle**, and Multi-Source Inflation ledger.
   - **Side-Business & Want-to-Buy**: Isolated multi-currency project P&L and Need/Want decision engine with 48h cooldowns & Money Saved counter.
   - **Settings**: Local-only Apps Script URL & `API_SECRET` config, cycle/goal targets, preset editor, `AI_Visibility` controls, dark/light theme, JSON backup export, and Reset & Setup Wizard launcher.
3. **Cloudflare Workers Remote MCP Server (`apps/mcp-worker/`)**
   - Code-enforced **AI Privacy Firewall** (`privacy.ts`) stripping `is_private = true` rows and enforcing `AI_Visibility` (`share_salary`, `share_investments`, `share_business`) before any tool response is serialized.
   - All 6 MCP tools (`get_spending_breakdown`, `get_goal_progress`, `get_subscriptions`, `get_taksit_forecast`, `log_expense`, `save_market_data`) behind Bearer token auth (`MCP_AUTH_TOKEN`).
