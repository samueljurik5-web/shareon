/** Convert euros (number) to integer cents, rounding half away from zero. */
export const toCents = (euros: number): number => Math.round(euros * 100 + Number.EPSILON * Math.sign(euros));

export const fromCents = (cents: number): number => cents / 100;

/** Round a cent amount that may contain fractions (e.g. after multiplying). */
export const roundCents = (cents: number): number => Math.round(cents + Number.EPSILON);

/** "12,50 €" – Slovak formatting for server-side texts. */
export const formatEurSk = (cents: number): string =>
  `${(cents / 100).toLocaleString('sk-SK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
