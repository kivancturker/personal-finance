/**
 * Budget OS — Google Apps Script REST API (Stage 1)
 *
 * Security:
 * - Every request requires `token` matching Script Property `API_SECRET`.
 * - Deploy as Web App: Execute as "Me", Who has access: "Anyone".
 * - PWA sends POST with Content-Type: text/plain;charset=utf-8 to avoid CORS preflight.
 */

const BOOTSTRAP_TABS = [
  'Accounts',
  'Income',
  'Recurring',
  'Expenses',
  'Installments',
  'Business',
  'Investments',
  'Goals',
  'Wishlist',
  'Market_Rates',
  'Inflation',
];

const NUMBER_COLUMNS = new Set([
  'starting_balance',
  'statement_day',
  'due_day',
  'expected_day',
  'amount',
  'billing_day',
  'quantity',
  'total_amount',
  'total_months',
  'monthly_amount',
  'try_amount',
  'unit_price',
  'commission_fee',
  'total_paid',
  'target_amount',
  'price',
  'need_score',
  'want_score',
  'usd_try',
  'eur_try',
  'gold_gram_try',
  'silver_gram_try',
  'monthly_pct',
]);

const BOOLEAN_COLUMNS = new Set([
  'counts_in_net_worth',
  'is_private',
  'is_recurring',
  'is_mandatory',
]);

const DATE_ONLY_COLUMNS = new Set(['date', 'deadline', 'cooldown_until']);

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function getApiSecret_() {
  return PropertiesService.getScriptProperties().getProperty('API_SECRET');
}

function isAuthorized_(token) {
  const secret = getApiSecret_();
  if (!secret || !token) return false;
  return String(token) === String(secret);
}

function formatCellValue_(colName, rawVal) {
  if (rawVal === '' || rawVal === null || rawVal === undefined) {
    if (colName === 'statement_day' || colName === 'due_day') return null;
    if (BOOLEAN_COLUMNS.has(colName)) return false;
    if (NUMBER_COLUMNS.has(colName)) return 0;
    return '';
  }

  if (rawVal instanceof Date) {
    if (DATE_ONLY_COLUMNS.has(colName)) {
      return Utilities.formatDate(rawVal, 'Europe/Istanbul', 'yyyy-MM-dd');
    }
    return rawVal.toISOString();
  }

  if (BOOLEAN_COLUMNS.has(colName)) {
    if (typeof rawVal === 'boolean') return rawVal;
    const upper = String(rawVal).trim().toUpperCase();
    return upper === 'TRUE' || upper === '1' || upper === 'YES';
  }

  if (NUMBER_COLUMNS.has(colName)) {
    const num = Number(rawVal);
    return isNaN(num) ? 0 : num;
  }

  return String(rawVal);
}

function readTabRows_(ss, tabName) {
  const sheet = ss.getSheetByName(tabName);
  if (!sheet || sheet.getLastRow() <= 1) return [];

  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(function (h) {
    return String(h).trim();
  });
  const rows = [];

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row[0] === '' || row[0] === null || row[0] === undefined) continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      const col = headers[c];
      if (!col) continue;
      obj[col] = formatCellValue_(col, row[c]);
    }
    rows.push(obj);
  }
  return rows;
}

function readConfigMap_(ss) {
  const sheet = ss.getSheetByName('Config');
  if (!sheet || sheet.getLastRow() <= 1) return {};

  const values = sheet.getDataRange().getValues();
  const config = {};

  for (let i = 1; i < values.length; i++) {
    const key = String(values[i][0] || '').trim();
    const rawVal = values[i][1];
    if (!key) continue;

    if (typeof rawVal === 'string') {
      const trimmed = rawVal.trim();
      if (
        trimmed.startsWith('{') ||
        trimmed.startsWith('[') ||
        trimmed === 'true' ||
        trimmed === 'false'
      ) {
        try {
          config[key] = JSON.parse(trimmed);
          continue;
        } catch (err) {
          // fallback to string
        }
      }
      if (key === 'cycle_start_day' || key === 'ziraat_spread_pct') {
        const num = Number(trimmed);
        if (!isNaN(num)) {
          config[key] = num;
          continue;
        }
      }
    }
    config[key] = rawVal;
  }
  return config;
}

/**
 * GET ?token=...&action=bootstrap | ping
 */
function doGet(e) {
  const params = (e && e.parameter) || {};
  if (!isAuthorized_(params.token)) {
    return jsonResponse_({ ok: false, status: 401, error: 'Unauthorized' });
  }

  const action = params.action || 'bootstrap';
  if (action === 'ping') {
    return jsonResponse_({
      ok: true,
      status: 200,
      server_time: new Date().toISOString(),
    });
  }

  if (action === 'bootstrap') {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const data = {};
    BOOTSTRAP_TABS.forEach(function (tab) {
      data[tab] = readTabRows_(ss, tab);
    });
    data.Config = readConfigMap_(ss);
    data.server_time = new Date().toISOString();
    return jsonResponse_({ ok: true, status: 200, data: data });
  }

  return jsonResponse_({ ok: false, status: 400, error: 'Unknown action: ' + action });
}

function serializeCell_(colName, val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') return JSON.stringify(val);
  return val;
}

function getPrimaryKeyForTab_(tabName, payload) {
  if (tabName === 'Market_Rates') return String(payload.date || '');
  if (tabName === 'Config') return String(payload.key || '');
  return String(payload.id || '');
}

/**
 * POST ?token=...
 * Body: { mutations: [{ mutation_id, tab, action: 'upsert' | 'delete', payload }] }
 */
function doPost(e) {
  const params = (e && e.parameter) || {};
  let body = {};
  try {
    const raw = (e && e.postData && e.postData.contents) || '{}';
    body = JSON.parse(raw);
  } catch (err) {
    return jsonResponse_({ ok: false, status: 400, error: 'Invalid JSON body' });
  }

  const token = params.token || body.token;
  if (!isAuthorized_(token)) {
    return jsonResponse_({ ok: false, status: 401, error: 'Unauthorized' });
  }

  const mutations = Array.isArray(body.mutations) ? body.mutations : [];
  if (mutations.length === 0) {
    return jsonResponse_({
      ok: true,
      status: 200,
      synced_ids: [],
      errors: [],
      server_time: new Date().toISOString(),
    });
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(25000);

  const syncedIds = [];
  const errors = [];

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const now = new Date().toISOString();

    // Group mutations by tab to minimize Sheets API calls
    const byTab = {};
    mutations.forEach(function (m) {
      if (!m || !m.tab || !TAB_SCHEMA[m.tab]) {
        errors.push({
          mutation_id: (m && m.mutation_id) || 'unknown',
          error: 'Invalid tab: ' + (m && m.tab),
        });
        return;
      }
      if (!byTab[m.tab]) byTab[m.tab] = [];
      byTab[m.tab].push(m);
    });

    Object.keys(byTab).forEach(function (tabName) {
      const sheet = ss.getSheetByName(tabName);
      if (!sheet) {
        byTab[tabName].forEach(function (m) {
          errors.push({
            mutation_id: m.mutation_id || 'unknown',
            error: 'Tab not initialized: ' + tabName,
          });
        });
        return;
      }

      const headers = TAB_SCHEMA[tabName];
      const lastRow = sheet.getLastRow();
      const idToRow = {};

      if (lastRow > 1) {
        const keyCells = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
        for (let i = 0; i < keyCells.length; i++) {
          const rawKey = keyCells[i][0];
          const keyStr =
            rawKey instanceof Date
              ? Utilities.formatDate(rawKey, 'Europe/Istanbul', 'yyyy-MM-dd')
              : String(rawKey || '');
          if (keyStr) idToRow[keyStr] = i + 2;
        }
      }

      // Process mutations sequentially for this tab
      byTab[tabName].forEach(function (m) {
        const mutationId = m.mutation_id || getPrimaryKeyForTab_(tabName, m.payload || {});
        const payload = m.payload || {};
        const pk = getPrimaryKeyForTab_(tabName, payload);

        if (!pk) {
          errors.push({ mutation_id: mutationId, error: 'Missing primary key' });
          return;
        }

        try {
          if (m.action === 'delete') {
            const rowIndex = idToRow[pk];
            if (rowIndex) {
              sheet.deleteRow(rowIndex);
              delete idToRow[pk];
              // Shift cached row indices below deleted row
              Object.keys(idToRow).forEach(function (k) {
                if (idToRow[k] > rowIndex) idToRow[k] -= 1;
              });
            }
            syncedIds.push(mutationId);
            return;
          }

          // Default: idempotent upsert
          const rowValues = headers.map(function (col) {
            if (col === 'updated_at') {
              return payload.updated_at || now;
            }
            return serializeCell_(col, payload[col]);
          });

          const existingRow = idToRow[pk];
          if (existingRow) {
            sheet.getRange(existingRow, 1, 1, headers.length).setValues([rowValues]);
          } else {
            const newRowIndex = sheet.getLastRow() + 1;
            sheet.getRange(newRowIndex, 1, 1, headers.length).setValues([rowValues]);
            idToRow[pk] = newRowIndex;
          }
          syncedIds.push(mutationId);
        } catch (err) {
          errors.push({
            mutation_id: mutationId,
            error: String(err && err.message ? err.message : err),
          });
        }
      });
    });

    return jsonResponse_({
      ok: true,
      status: 200,
      synced_ids: syncedIds,
      errors: errors,
      server_time: new Date().toISOString(),
    });
  } finally {
    lock.releaseLock();
  }
}
