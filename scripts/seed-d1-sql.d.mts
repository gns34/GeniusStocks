export function sqlStr(value: unknown): string;
export function buildPriceBarStatements(
  sym: string,
  bars: Array<{ date?: string | null }>,
  updatedAt: string,
  maxStmtBytes?: number
): string[];
