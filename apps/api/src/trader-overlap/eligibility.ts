export function canEnableTraderOverlapAlert(rule: {
  mode: 'any' | 'all' | 'k_of_n';
  k: number | null;
  traderCount: number;
}): boolean {
  return rule.traderCount >= 2 && rule.mode !== 'any' && !(rule.mode === 'k_of_n' && (rule.k ?? 0) < 2);
}
