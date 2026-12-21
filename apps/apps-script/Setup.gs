/**
 * Budget OS — One-Click Google Sheet Initializer & V2 Non-Destructive Migrator
 * Creates all 11 data tabs + Config + Recurring_History upfront, and safely migrates
 * existing sheets by appending missing V2 header columns without modifying user rows.
 */

const TAB_SCHEMA = {
  Accounts: [
    'id',
    'account_name',
    'bank_name',
    'account_type',
    'currency',
    'starting_balance',
    'counts_in_net_worth',
    'statement_day',
    'due_day',
    'is_private',
    'updated_at',
    'status',
    'balance_as_of_date',
    'monthly_interest_rate_pct',
    'unpaid_statement_balance',
    'source_note',
    'created_by',
    'updated_by',
  ],
  Income: [
    'id',
    'date',
    'expected_day',
    'type',
    'target_account',
    'amount',
    'is_recurring',
    'notes',
    'is_private',
    'updated_at',
    'counts_in_safe_to_spend',
    'affects_balance',
    'sender_name',
    'sender_bank',
    'created_by',
    'updated_by',
  ],
  Recurring: [
    'id',
    'name',
    'category',
    'amount',
    'currency',
    'billing_cycle',
    'billing_day',
    'payment_method',
    'is_mandatory',
    'status',
    'is_private',
    'updated_at',
    'created_by',
    'updated_by',
  ],
  Expenses: [
    'id',
    'date',
    'amount',
    'quantity',
    'entry_kind',
    'payment_method',
    'target_account',
    'tags',
    'is_mandatory',
    'reason',
    'notes',
    'is_private',
    'updated_at',
    'merchant',
    'recipient_bank',
    'transfer_channel',
    'transfer_fee',
    'affects_balance',
    'receipt_items',
    'created_by',
    'updated_by',
  ],
  Installments: [
    'id',
    'item_name',
    'provider',
    'total_amount',
    'total_months',
    'monthly_amount',
    'start_month',
    'is_mandatory',
    'reason',
    'is_private',
    'updated_at',
    'created_by',
    'updated_by',
  ],
  Business: [
    'id',
    'date',
    'project',
    'entry_type',
    'category',
    'amount',
    'currency',
    'try_amount',
    'payment_method',
    'notes',
    'is_private',
    'updated_at',
    'created_by',
    'updated_by',
  ],
  Investments: [
    'id',
    'date',
    'asset',
    'action',
    'quantity',
    'unit_price',
    'commission_fee',
    'total_paid',
    'bank',
    'is_private',
    'updated_at',
    'created_by',
    'updated_by',
    'account_name',
    'asset_label',
    'asset_category',
    'notes',
  ],
  Goals: [
    'id',
    'goal_type',
    'name',
    'target_amount',
    'target_tag',
    'cycle_month',
    'deadline',
    'is_private',
    'updated_at',
    'created_by',
    'updated_by',
  ],
  Wishlist: [
    'id',
    'item_name',
    'price',
    'currency',
    'scope',
    'need_score',
    'want_score',
    'why_reason',
    'cooldown_until',
    'status',
    'is_private',
    'updated_at',
    'created_by',
    'updated_by',
  ],
  Market_Rates: [
    'date',
    'usd_try',
    'eur_try',
    'gold_gram_try',
    'silver_gram_try',
    'rate_type',
    'updated_at',
    'bank_name',
    'gold_buy_try',
    'gold_sell_try',
    'silver_buy_try',
    'silver_sell_try',
    'source_note',
    'created_by',
    'updated_by',
  ],
  Inflation: [
    'id',
    'month',
    'source',
    'monthly_pct',
    'source_url',
    'credibility_note',
    'updated_at',
    'created_by',
    'updated_by',
  ],
  Config: ['key', 'value', 'updated_at'],
  Recurring_History: [
    'snapshot_id',
    'cycle_month',
    'source_tab',
    'record_id',
    'payload_json',
    'captured_at',
  ],
};

const DEFAULT_CONFIG_ROWS = [
  ['cycle_start_day', '5'],
  ['ziraat_spread_pct', '1.8'],
  [
    'tags',
    JSON.stringify([
      'groceries',
      'commute',
      'coffee',
      'dining',
      'delivery',
      'health',
      'home',
      'tech',
      'social',
      'transfer',
    ]),
  ],
  [
    'mandatory_reasons',
    JSON.stringify(['Essentials', 'Work', 'Health', 'Bills', 'Family']),
  ],
  [
    'unnecessary_reasons',
    JSON.stringify([
      'Impulse',
      'Boredom',
      'Too tired to cook',
      'Convenience',
      'Social pressure',
    ]),
  ],
  ['routine_presets', JSON.stringify([])],
  [
    'AI_Visibility',
    JSON.stringify({
      share_salary: false,
      share_accounts_and_balances: false,
      share_credit_cards: false,
      share_investments: 'PERCENT_ONLY',
      share_business: true,
      share_receipts: false,
      include_private_rows: false,
    }),
  ],
  ['saved_contacts', JSON.stringify([])],
  ['bank_spreads', JSON.stringify({ 'Ziraat Bank': 1.8, DenizBank: 2.0 })],
  ['bank_metal_quotes', JSON.stringify({})],
  ['custom_investment_assets', JSON.stringify([])],
  ['asset_prices', JSON.stringify({})],
];

/**
 * Adds a custom menu in Google Sheets for one-click initialization and safe V2 migration.
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Budget OS')
    .addItem('Initialize All Tabs & Config', 'setupBudgetOS')
    .addItem('Migrate Sheet Headers (V2 Safe Upgrade)', 'migrateBudgetOSHeaders')
    .addItem('Generate New API_SECRET', 'generateApiSecretFromMenu')
    .addSeparator()
    .addItem('Install Scheduled Triggers (Monthly + Daily 18:00)', 'installBudgetOSTriggers')
    .addItem('Run Daily Market Rates Now', 'fetchDailyMarketRates')
    .addItem('Run Monthly Recurring Snapshot Now', 'snapshotMonthlyRecurring')
    .addToUi();
}

/**
 * Helper to style header cells consistently.
 */
function styleHeaderRange_(range) {
  range
    .setFontWeight('bold')
    .setBackground('#0f172a')
    .setFontColor('#f8fafc');
}

/**
 * Creates all 11 data tabs + Config + Recurring_History with styled, frozen headers.
 * Safe to re-run: never deletes existing user rows; appends any missing V2 columns.
 */
function setupBudgetOS() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date().toISOString();

  Object.keys(TAB_SCHEMA).forEach(function (tabName) {
    const headers = TAB_SCHEMA[tabName];
    let sheet = ss.getSheetByName(tabName);
    if (!sheet) {
      sheet = ss.insertSheet(tabName);
    }

    const existingLastCol = sheet.getLastColumn();
    const existingHeaders =
      existingLastCol > 0
        ? sheet.getRange(1, 1, 1, existingLastCol).getValues()[0]
        : [];

    if (existingHeaders.length === 0 || existingHeaders[0] === '') {
      const headerRange = sheet.getRange(1, 1, 1, headers.length);
      headerRange.setValues([headers]);
      styleHeaderRange_(headerRange);
      sheet.setFrozenRows(1);
      sheet.autoResizeColumns(1, headers.length);
    }
  });

  migrateBudgetOSHeaders();

  // Remove default empty "Sheet1" if other tabs exist and Sheet1 is empty
  const defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() === 0) {
    ss.deleteSheet(defaultSheet);
  }

  Logger.log('Budget OS tabs initialized successfully.');
}

/**
 * Non-destructive V2 header migration (Spec §9.11).
 * Safely appends any missing V2 columns to existing tabs and missing Config keys
 * without deleting or modifying any existing user data rows.
 */
function migrateBudgetOSHeaders() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date().toISOString();
  let addedColumnsCount = 0;
  let addedConfigCount = 0;

  Object.keys(TAB_SCHEMA).forEach(function (tabName) {
    const expectedHeaders = TAB_SCHEMA[tabName];
    let sheet = ss.getSheetByName(tabName);
    if (!sheet) {
      sheet = ss.insertSheet(tabName);
    }

    const existingLastCol = sheet.getLastColumn();
    if (existingLastCol === 0) {
      const headerRange = sheet.getRange(1, 1, 1, expectedHeaders.length);
      headerRange.setValues([expectedHeaders]);
      styleHeaderRange_(headerRange);
      sheet.setFrozenRows(1);
      addedColumnsCount += expectedHeaders.length;
      return;
    }

    const existingHeaders = sheet
      .getRange(1, 1, 1, existingLastCol)
      .getValues()[0]
      .map(function (h) {
        return String(h || '').trim();
      });

    const existingSet = new Set(existingHeaders.filter(Boolean));
    const missing = expectedHeaders.filter(function (col) {
      return !existingSet.has(col);
    });

    if (missing.length > 0) {
      const startCol = existingLastCol + 1;
      const appendRange = sheet.getRange(1, startCol, 1, missing.length);
      appendRange.setValues([missing]);
      styleHeaderRange_(appendRange);
      addedColumnsCount += missing.length;
    }
  });

  // Seed missing default Config keys without overwriting existing user config
  const configSheet = ss.getSheetByName('Config');
  if (configSheet) {
    const existingKeys = new Set();
    if (configSheet.getLastRow() > 1) {
      const keyVals = configSheet
        .getRange(2, 1, configSheet.getLastRow() - 1, 1)
        .getValues();
      keyVals.forEach(function (r) {
        if (r[0]) existingKeys.add(String(r[0]).trim());
      });
    }

    DEFAULT_CONFIG_ROWS.forEach(function (pair) {
      if (!existingKeys.has(pair[0])) {
        configSheet.appendRow([pair[0], pair[1], now]);
        addedConfigCount += 1;
      }
    });
  }

  Logger.log(
    'Budget OS V2 migration complete. Appended ' +
      addedColumnsCount +
      ' header columns and ' +
      addedConfigCount +
      ' config keys.'
  );
  return { addedColumnsCount: addedColumnsCount, addedConfigCount: addedConfigCount };
}

/**
 * Generates a cryptographically strong random API_SECRET and stores it in Script Properties.
 * Safe to run directly from the Apps Script editor (logs to Execution Log without blocking).
 */
function generateApiSecret() {
  const secret = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('API_SECRET', secret);
  Logger.log('API_SECRET set: ' + secret);
  return secret;
}

/**
 * Menu wrapper that displays the generated secret inside a Google Sheets dialog.
 */
function generateApiSecretFromMenu() {
  const secret = generateApiSecret();
  SpreadsheetApp.getUi().alert(
    'New API_SECRET generated and saved to Script Properties:\n\n' +
      secret +
      '\n\nCopy this into your Budget OS PWA Settings screen. Never commit it to Git.'
  );
}
