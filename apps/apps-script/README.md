# Budget OS — Google Apps Script Backend

Zero-cost REST API & scheduled triggers bound to your Master Google Sheet (11 data tabs + `Config` + `Recurring_History`).

## One-Time Setup (Stage 1)

1. Create a new Google Sheet (e.g., **Budget OS Master**).
2. Open **Extensions → Apps Script**.
3. Copy `Setup.gs`, `Code.gs`, and `Triggers.gs` into the Apps Script editor (or deploy via `clasp push`).
4. In **Project Settings** (gear icon), verify Time Zone is `Europe/Istanbul`.
5. Run `setupBudgetOS()` once (approve permissions). This creates all tabs with frozen headers and default `Config`.
6. Run `generateApiSecret()` and copy the printed secret from the Execution Log (or from **Project Settings → Script Properties → `API_SECRET`**).
7. Click **Deploy → New deployment → Web app**:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
8. Copy the Web App URL (`https://script.google.com/macros/s/.../exec`) and `API_SECRET` into the PWA's **Settings → Google Sheets Sync** card.

## Stage 2 Scheduled Triggers (`Triggers.gs`)

1. Add `Triggers.gs` as a new script file in Apps Script (press **Cmd+S**).
2. Select **`installBudgetOSTriggers`** in the top function dropdown and click **▶ Run** (approve external URL fetch permission for TCMB XML & gold/silver rates).
   - **1st of month @ 00:05 TRT:** `snapshotMonthlyRecurring()` saves active `Recurring` + recurring `Income` rows into `Recurring_History`.
   - **Daily @ 18:00 TRT:** `fetchDailyMarketRates()` fetches USD/TRY & EUR/TRY from TCMB XML + Gold/Silver gram prices and upserts today's row into `Market_Rates`.
3. Optional: Run **`fetchDailyMarketRates`** once right away to populate today's live rates in `Market_Rates`.
4. Note: Adding `Triggers.gs` does **not** require changing your Web App URL.
