import type { Account, BusinessEntry, Expense, Income } from '@budget-os/shared';

export interface AccountBalance {
  account: Account;
  calculatedBalance: number;
  deltaFromStart: number;
}

/**
 * Checks whether a ledger entry dated `entryDate` should affect the target account's live balance
 * based on `affects_balance` and the account's `balance_as_of_date` anchor (Spec §9.6).
 */
export function doesEntryAffectAccountBalance(
  account: Account | undefined,
  entryDate: string,
  affectsBalance?: boolean
): boolean {
  if (!account) return false;
  if (affectsBalance === false) return false;
  const anchor = account.balance_as_of_date?.slice(0, 10);
  if (anchor && entryDate && entryDate.slice(0, 10) < anchor) {
    return false;
  }
  return true;
}

/**
 * Calculates live balances for every account from starting_balance + active ledger entries.
 *
 * Sign conventions:
 * - Credit card accounts have negative starting_balance (e.g. -6000 means ₺6,000 debt).
 * - Expenses subtract `amount + (transfer_fee ?? 0)` from `payment_method`.
 * - Transfers subtract `amount + (transfer_fee ?? 0)` from `payment_method` and add `amount` to `target_account`.
 * - Reconciliations subtract `amount` from `payment_method` (negative delta) or add `amount` to `target_account` (positive delta).
 * - `salary_deduction` income rows subtract `amount` from `target_account` when `affects_balance !== false`.
 * - Historical entries (`affects_balance === false` or dated before `account.balance_as_of_date`) are preserved
 *   in history/analytics without double-subtracting from current balances.
 */
export function calculateAccountBalances(
  accounts: Account[],
  income: Income[],
  expenses: Expense[],
  business: BusinessEntry[] = []
): AccountBalance[] {
  const balanceMap = new Map<string, number>();
  const accountByName = new Map<string, Account>();

  for (const acc of accounts) {
    balanceMap.set(acc.account_name, acc.starting_balance);
    accountByName.set(acc.account_name, acc);
  }

  for (const inc of income) {
    const acc = accountByName.get(inc.target_account);
    if (!doesEntryAffectAccountBalance(acc, inc.date, inc.affects_balance)) continue;
    const current = balanceMap.get(inc.target_account) ?? 0;
    if (inc.type === 'salary_deduction') {
      balanceMap.set(inc.target_account, current - inc.amount);
    } else {
      balanceMap.set(inc.target_account, current + inc.amount);
    }
  }

  for (const exp of expenses) {
    const fee = Number(exp.transfer_fee) || 0;
    if (exp.entry_kind === 'expense') {
      const srcAcc = accountByName.get(exp.payment_method);
      if (doesEntryAffectAccountBalance(srcAcc, exp.date, exp.affects_balance)) {
        balanceMap.set(
          exp.payment_method,
          (balanceMap.get(exp.payment_method) ?? 0) - (exp.amount + fee)
        );
      }
    } else if (exp.entry_kind === 'transfer') {
      const srcAcc = accountByName.get(exp.payment_method);
      if (doesEntryAffectAccountBalance(srcAcc, exp.date, exp.affects_balance)) {
        balanceMap.set(
          exp.payment_method,
          (balanceMap.get(exp.payment_method) ?? 0) - (exp.amount + fee)
        );
      }
      const dstAcc = accountByName.get(exp.target_account);
      if (doesEntryAffectAccountBalance(dstAcc, exp.date, exp.affects_balance)) {
        balanceMap.set(
          exp.target_account,
          (balanceMap.get(exp.target_account) ?? 0) + exp.amount
        );
      }
    } else if (exp.entry_kind === 'reconciliation') {
      const srcAcc = accountByName.get(exp.payment_method);
      if (doesEntryAffectAccountBalance(srcAcc, exp.date, exp.affects_balance)) {
        balanceMap.set(
          exp.payment_method,
          (balanceMap.get(exp.payment_method) ?? 0) - exp.amount
        );
      }
      const dstAcc = accountByName.get(exp.target_account);
      if (doesEntryAffectAccountBalance(dstAcc, exp.date, exp.affects_balance)) {
        balanceMap.set(
          exp.target_account,
          (balanceMap.get(exp.target_account) ?? 0) + exp.amount
        );
      }
    }
  }

  for (const biz of business) {
    const acc = accountByName.get(biz.payment_method);
    if (!doesEntryAffectAccountBalance(acc, biz.date, true)) continue;
    const current = balanceMap.get(biz.payment_method) ?? 0;
    if (biz.entry_type === 'cost') {
      balanceMap.set(biz.payment_method, current - biz.try_amount);
    } else {
      balanceMap.set(biz.payment_method, current + biz.try_amount);
    }
  }

  return accounts.map((account) => {
    const calculatedBalance =
      Math.round((balanceMap.get(account.account_name) ?? account.starting_balance) * 100) /
      100;
    return {
      account,
      calculatedBalance,
      deltaFromStart: Math.round((calculatedBalance - account.starting_balance) * 100) / 100,
    };
  });
}

export function getMealCardAccountNames(accounts: Account[]): Set<string> {
  return new Set(
    accounts
      .filter((a) => a.account_type === 'meal_card')
      .map((a) => a.account_name)
  );
}

export function isAccountActive(account: Account): boolean {
  return account.status !== 'closed';
}
