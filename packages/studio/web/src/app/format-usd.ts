const CENT = 0.01;
const DIGITS = 2;

/** Two decimals from one cent up, two significant digits below it, so a $0.0037 cell never reads $0.00. */
export function formatUsd(amount: number): string {
  return amount > 0 && amount < CENT ? `$${Number(amount.toPrecision(DIGITS))}` : `$${amount.toFixed(DIGITS)}`;
}
