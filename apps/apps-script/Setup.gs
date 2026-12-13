/**
 * Budget OS — One-Click Google Sheet Initializer (Stage 1, V1-V3 ready)
 * Creates all 11 data tabs + Config + Recurring_History upfront so V2/V3 require zero migrations.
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
  ],
  Market_Rates: [
    'date',
    'usd_try',
    'eur_try',
    'gold_gram_try',
    'silver_gram_try',
    'rate_type',
    'updated_at',
  ],
  Inflation: [
    'id',
    'month',
    'source',
    'monthly_pct',
    'source_url',
    'credibility_note',
    'updated_at',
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
  [
    'routine_presets',
    JSON.stringify([
      {
        id: 'go_office',
        label: '🚇 Go to Office',
        unit_price: 80,
        tags: ['commute'],
        is_mandatory: true,
        reason: 'Work',
        payment_method: 'Ziraat Bankkart',
        default_qty: 1,
        quick_qtys: [1, 2],
      },
      {
        id: 'ret_office',
        label: '🚇 Return from Office',
        unit_price: 80,
        tags: ['commute'],
        is_mandatory: true,
        reason: 'Work',
        payment_method: 'Ziraat Bankkart',
        default_qty: 1,
        quick_qtys: [1, 2],
      },
      {
        id: 'water_5l',
        label: '💧 5L Water',
        unit_price: 35,
        tags: ['groceries', 'home'],
        is_mandatory: true,
        reason: 'Essentials',
        payment_method: 'Pluxee',
        default_qty: 1,
        quick_qtys: [1, 2, 6],
      },
    ]),
  ],
  [
    'AI_Visibility',
    JSON.stringify({
      share_salary: false,
      share_investments: 'PERCENT_ONLY',
      share_business: true,
    }),
  ],
];

/**
 * Adds a custom menu in Google Sheets for one-click initialization.
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Budget OS')
    .addItem('Initialize All Tabs & Config', 'setupBudgetOS')
    .addItem('Seed Starter Accounts & Goals (Empty Sheets Only)', 'seedStarterData')
    .addItem('Generate New API_SECRET', 'generateApiSecretFromMenu')
    .addSeparator()
    .addItem('Install Scheduled Triggers (Monthly + Daily 18:00)', 'installBudgetOSTriggers')
    .addItem('Run Daily Market Rates Now', 'fetchDailyMarketRates')
    .addItem('Run Monthly Recurring Snapshot Now', 'snapshotMonthlyRecurring')
    .addToUi();
}

/**
 * Creates all 11 data tabs + Config + Recurring_History with styled, frozen headers.
 * Safe to re-run: never deletes existing user rows.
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
      headerRange
        .setFontWeight('bold')
        .setBackground('#0f172a')
        .setFontColor('#f8fafc');
      sheet.setFrozenRows(1);
      sheet.autoResizeColumns(1, headers.length);
    }
  });

  // Seed default Config keys if missing
  const configSheet = ss.getSheetByName('Config');
  const existingKeys = new Set();
  if (configSheet.getLastRow() > 1) {
    const keyVals = configSheet
      .getRange(2, 1, configSheet.getLastRow() - 1, 1)
      .getValues();
    keyVals.forEach(function (r) {
      if (r[0]) existingKeys.add(String(r[0]));
    });
  }

  DEFAULT_CONFIG_ROWS.forEach(function (pair) {
    if (!existingKeys.has(pair[0])) {
      configSheet.appendRow([pair[0], pair[1], now]);
    }
  });

  // Remove default empty "Sheet1" if other tabs exist and Sheet1 is empty
  const defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() === 0) {
    ss.deleteSheet(defaultSheet);
  }

  Logger.log('Budget OS tabs initialized successfully.');
}

/**
 * Optional helper: inserts starter Ziraat/Pluxee accounts and baseline goals if tabs are empty.
 */
function seedStarterData() {
  setupBudgetOS();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date().toISOString();

  const accountsSheet = ss.getSheetByName('Accounts');
  if (accountsSheet.getLastRow() <= 1) {
    const starterAccounts = [
      ['acc_ziraat_try', 'Ziraat Vadesiz (TRY)', 'Ziraat Bank', 'cash', 'TRY', 25000, true, '', '', false, now],
      ['acc_ziraat_inv', 'Ziraat Altın/Gümüş', 'Ziraat Bank', 'investment', 'TRY', 21000, true, '', '', false, now],
      ['acc_ziraat_card', 'Ziraat Bankkart', 'Ziraat Bank', 'credit_card', 'TRY', -6000, true, 15, 25, false, now],
      ['acc_pluxee', 'Pluxee', 'Pluxee', 'meal_card', 'TRY', 4500, false, '', '', false, now],
    ];
    accountsSheet
      .getRange(2, 1, starterAccounts.length, starterAccounts[0].length)
      .setValues(starterAccounts);
  }

  const goalsSheet = ss.getSheetByName('Goals');
  if (goalsSheet.getLastRow() <= 1) {
    const starterGoals = [
      ['goal_100k', 'wealth_milestone', 'Reach 100k TRY', 100000, '', 'ALL', '2027-06-05', false, now],
      ['goal_unnecessary_cap', 'unnecessary_cap', 'Monthly Unnecessary Cap', 4000, '', 'ALL', '', false, now],
      ['goal_monthly_savings', 'monthly_savings', 'Monthly Savings Target', 15000, '', 'ALL', '', false, now],
    ];
    goalsSheet
      .getRange(2, 1, starterGoals.length, starterGoals[0].length)
      .setValues(starterGoals);
  }

  Logger.log('Starter accounts and goals seeded.');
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
