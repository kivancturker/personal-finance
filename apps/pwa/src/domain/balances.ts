import type { Account, BusinessEntry, Expense, Income } from '@budget-os/shared';

export interface AccountBalance {
  account: Account;
  calculatedBalance: number;
  deltaFromStart: number;
}

/**
 * Calculates live balances for every account from starting_balance + all ledger entries.
 *
 * Sign conventions:
 * - Credit card accounts have negative starting_balance (e.g. -6000 means ₺6,000 debt).
 * - Expenses subtract `amount` from `payment_method` (making a card more negative or cash lower).
 * - Transfers subtract `amount` from `payment_method` and add `amount` to `target_account`.
 * - Reconciliations subtract `amount` from `payment_method` (if negative delta) or add `amount`
 *   to `target_account` (if positive delta), keeping `amount = Math.abs(delta)` per Spec §5.2.
 */
export function calculateAccountBalances(
  accounts: Account[],
  income: Income[],
  expenses: Expense[],
  business: BusinessEntry[] = []
): AccountBalance[] {
  const balanceMap = new Map<string, number>();

  for (const acc of accounts) {
    balanceMap.set(acc.account_name, acc.starting_balance);
  }

  for (const inc of income) {
    if (balanceMap.has(inc.target_account)) {
      balanceMap.set(
        inc.target_account,
        (balanceMap.get(inc.target_account) ?? 0) + inc.amount
      );
    }
  }

  for (const exp of expenses) {
    if (exp.entry_kind === 'expense') {
      if (exp.payment_method && balanceMap.has(exp.payment_method)) {
        balanceMap.set(
          exp.payment_method,
          (balanceMap.get(exp.payment_method) ?? 0) - exp.amount
        );
      }
    } else if (exp.entry_kind === 'transfer') {
      if (exp.payment_method && balanceMap.has(exp.payment_method)) {
        balanceMap.set(
          exp.payment_method,
          (balanceMap.get(exp.payment_method) ?? 0) - exp.amount
        );
      }
      if (exp.target_account && balanceMap.has(exp.target_account)) {
        balanceMap.set(
          exp.target_account,
          (balanceMap.get(exp.target_account) ?? 0) + exp.amount
        );
      }
    } else if (exp.entry_kind === 'reconciliation') {
      if (exp.payment_method && balanceMap.has(exp.payment_method)) {
        balanceMap.set(
          exp.payment_method,
          (balanceMap.get(exp.payment_method) ?? 0) - exp.amount
        );
      }
      if (exp.target_account && balanceMap.has(exp.target_account)) {
        balanceMap.set(
          exp.target_account,
          (balanceMap.get(exp.target_account) ?? 0) + exp.amount
        );
      }
    }
  }

  for (const biz of business) {
    if (!biz.payment_method || !balanceMap.has(biz.payment_method)) continue;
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
