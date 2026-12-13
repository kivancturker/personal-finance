/**
 * Budget OS — Scheduled Apps Script Triggers (Stage 2)
 *
 * 1. Monthly Recurring Snapshot (1st of month @ 00:05 TRT):
 *    Snapshots active Recurring items and recurring Income into `Recurring_History`
 *    so future rent/subscription price changes never alter historical months.
 *
 * 2. Daily Treasury Job (Daily @ 18:00 TRT):
 *    Fetches daily USD/TRY, EUR/TRY from TCMB XML + Gold/Silver gram TRY
 *    and upserts one row per day into `Market_Rates`.
 */

/**
 * Installs both time-based triggers (idempotent — clears previous Budget OS triggers first).
 * Run once from the Apps Script editor or via Budget OS menu in Google Sheets.
 */
function installBudgetOSTriggers() {
  removeBudgetOSTriggers();

  // 1st of every month around 00:05 Europe/Istanbul
  ScriptApp.newTrigger('snapshotMonthlyRecurring')
    .timeBased()
    .onMonthDay(1)
    .atHour(0)
    .nearMinute(5)
    .inTimezone('Europe/Istanbul')
    .create();

  // Daily around 18:00 Europe/Istanbul
  ScriptApp.newTrigger('fetchDailyMarketRates')
    .timeBased()
    .everyDays(1)
    .atHour(18)
    .nearMinute(0)
    .inTimezone('Europe/Istanbul')
    .create();

  Logger.log('Installed monthly recurring snapshot & daily 18:00 TRT Market_Rates triggers.');
}

/**
 * Removes existing Budget OS scheduled triggers.
 */
function removeBudgetOSTriggers() {
  const managed = new Set(['snapshotMonthlyRecurring', 'fetchDailyMarketRates']);
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (managed.has(trigger.getHandlerFunction())) {
      ScriptApp.deleteTrigger(trigger);
    }
  });
}

/**
 * Trigger 1: Snapshots active `Recurring` rows and recurring `Income` rows into `Recurring_History`.
 */
function snapshotMonthlyRecurring() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const historySheet = ss.getSheetByName('Recurring_History');
  if (!historySheet) {
    setupBudgetOS();
  }
  const targetSheet = ss.getSheetByName('Recurring_History');
  const now = new Date();
  const cycleMonth = Utilities.formatDate(now, 'Europe/Istanbul', 'yyyy-MM');
  const capturedAt = now.toISOString();

  // Deduplicate existing snapshot_ids
  const existingIds = new Set();
  if (targetSheet.getLastRow() > 1) {
    const vals = targetSheet
      .getRange(2, 1, targetSheet.getLastRow() - 1, 1)
      .getValues();
    vals.forEach(function (r) {
      if (r[0]) existingIds.add(String(r[0]));
    });
  }

  const rowsToAppend = [];

  const recurringRows = readTabRows_(ss, 'Recurring');
  recurringRows.forEach(function (row) {
    if (row.status !== 'active') return;
    const snapId = cycleMonth + '_Recurring_' + row.id;
    if (existingIds.has(snapId)) return;
    rowsToAppend.push([
      snapId,
      cycleMonth,
      'Recurring',
      row.id,
      JSON.stringify(row),
      capturedAt,
    ]);
  });

  const incomeRows = readTabRows_(ss, 'Income');
  incomeRows.forEach(function (row) {
    if (!row.is_recurring) return;
    const snapId = cycleMonth + '_Income_' + row.id;
    if (existingIds.has(snapId)) return;
    rowsToAppend.push([
      snapId,
      cycleMonth,
      'Income',
      row.id,
      JSON.stringify(row),
      capturedAt,
    ]);
  });

  if (rowsToAppend.length > 0) {
    targetSheet
      .getRange(targetSheet.getLastRow() + 1, 1, rowsToAppend.length, 6)
      .setValues(rowsToAppend);
  }

  Logger.log(
    'Monthly snapshot for ' + cycleMonth + ': captured ' + rowsToAppend.length + ' rows.'
  );
}

/**
 * Helper: Fetches USD/TRY and EUR/TRY from official TCMB daily XML.
 */
function fetchTcmbFxRates_() {
  const resp = UrlFetchApp.fetch('https://www.tcmb.gov.tr/kurlar/today.xml', {
    muteHttpExceptions: true,
    followRedirects: true,
  });
  if (resp.getResponseCode() !== 200) {
    throw new Error('TCMB XML HTTP ' + resp.getResponseCode());
  }
  const doc = XmlService.parse(resp.getContentText());
  const root = doc.getRootElement();
  const currencies = root.getChildren('Currency');

  let usdTry = null;
  let eurTry = null;

  currencies.forEach(function (el) {
    const code = el.getAttribute('CurrencyCode')
      ? el.getAttribute('CurrencyCode').getValue()
      : '';
    const buyingEl = el.getChild('ForexBuying');
    const val = buyingEl ? parseFloat(buyingEl.getText()) : NaN;
    if (!isNaN(val) && val > 0) {
      if (code === 'USD') usdTry = val;
      if (code === 'EUR') eurTry = val;
    }
  });

  return { usdTry: usdTry, eurTry: eurTry };
}

/**
 * Helper: Fetches XAU/XAG spot price per gram in TRY (troy oz = 31.1034768g).
 */
function fetchPreciousMetalsTry_(usdTry) {
  const GRAMS_PER_TROY_OZ = 31.1034768;
  try {
    const resp = UrlFetchApp.fetch('https://data-asg.goldprice.org/dbXRates/TRY', {
      muteHttpExceptions: true,
      headers: { 'User-Agent': 'BudgetOS-AppsScript/1.0' },
    });
    if (resp.getResponseCode() === 200) {
      const json = JSON.parse(resp.getContentText());
      const item = json && json.items && json.items[0];
      if (item && item.xauPrice && item.xagPrice) {
        return {
          goldGramTry: Math.round((Number(item.xauPrice) / GRAMS_PER_TROY_OZ) * 100) / 100,
          silverGramTry: Math.round((Number(item.xagPrice) / GRAMS_PER_TROY_OZ) * 100) / 100,
        };
      }
    }
  } catch (err) {
    Logger.log('TRY metals endpoint failed, trying USD fallback: ' + err);
  }

  // Fallback: fetch USD oz prices and multiply by TCMB USD/TRY
  if (usdTry) {
    try {
      const resp = UrlFetchApp.fetch('https://data-asg.goldprice.org/dbXRates/USD', {
        muteHttpExceptions: true,
        headers: { 'User-Agent': 'BudgetOS-AppsScript/1.0' },
      });
      if (resp.getResponseCode() === 200) {
        const json = JSON.parse(resp.getContentText());
        const item = json && json.items && json.items[0];
        if (item && item.xauPrice && item.xagPrice) {
          return {
            goldGramTry:
              Math.round(((Number(item.xauPrice) * usdTry) / GRAMS_PER_TROY_OZ) * 100) / 100,
            silverGramTry:
              Math.round(((Number(item.xagPrice) * usdTry) / GRAMS_PER_TROY_OZ) * 100) / 100,
          };
        }
      }
    } catch (err) {
      Logger.log('USD metals fallback failed: ' + err);
    }
  }

  return { goldGramTry: null, silverGramTry: null };
}

/**
 * Trigger 2: Daily 18:00 TRT treasury job -> upserts today's row into `Market_Rates`.
 */
function fetchDailyMarketRates() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('Market_Rates');
  if (!sheet) {
    setupBudgetOS();
    sheet = ss.getSheetByName('Market_Rates');
  }

  const now = new Date();
  const todayIso = Utilities.formatDate(now, 'Europe/Istanbul', 'yyyy-MM-dd');
  const existingRows = readTabRows_(ss, 'Market_Rates');
  const lastRowData = existingRows.length > 0 ? existingRows[existingRows.length - 1] : null;

  let usdTry = lastRowData ? Number(lastRowData.usd_try) : 35.1;
  let eurTry = lastRowData ? Number(lastRowData.eur_try) : 37.2;
  let rateType = 'tcmb';

  try {
    const fx = fetchTcmbFxRates_();
    if (fx.usdTry) usdTry = Math.round(fx.usdTry * 10000) / 10000;
    if (fx.eurTry) eurTry = Math.round(fx.eurTry * 10000) / 10000;
  } catch (err) {
    Logger.log('TCMB FX fetch failed, retaining previous FX rates: ' + err);
    rateType = 'spot';
  }

  let goldGramTry = lastRowData ? Number(lastRowData.gold_gram_try) : 3120;
  let silverGramTry = lastRowData ? Number(lastRowData.silver_gram_try) : 36.5;

  const metals = fetchPreciousMetalsTry_(usdTry);
  if (metals.goldGramTry) goldGramTry = metals.goldGramTry;
  if (metals.silverGramTry) silverGramTry = metals.silverGramTry;

  const rowValues = [
    todayIso,
    usdTry,
    eurTry,
    goldGramTry,
    silverGramTry,
    rateType,
    now.toISOString(),
  ];

  // Upsert by date (Column A)
  const lastRow = sheet.getLastRow();
  let targetRow = -1;
  if (lastRow > 1) {
    const dates = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < dates.length; i++) {
      const cell = dates[i][0];
      const cellIso =
        cell instanceof Date
          ? Utilities.formatDate(cell, 'Europe/Istanbul', 'yyyy-MM-dd')
          : String(cell || '');
      if (cellIso === todayIso) {
        targetRow = i + 2;
        break;
      }
    }
  }

  if (targetRow > 0) {
    sheet.getRange(targetRow, 1, 1, rowValues.length).setValues([rowValues]);
  } else {
    sheet.appendRow(rowValues);
  }

  Logger.log(
    'Market_Rates saved for ' +
      todayIso +
      ': USD=' +
      usdTry +
      ', EUR=' +
      eurTry +
      ', XAU/g=' +
      goldGramTry +
      ', XAG/g=' +
      silverGramTry
  );
}
