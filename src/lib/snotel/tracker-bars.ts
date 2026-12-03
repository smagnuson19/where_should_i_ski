/** Position of a percent bar on a 50–150% track centered on 100%. */
export function barGeometry(pct: number) {
  const clamped = Math.max(50, Math.min(150, pct));
  const left = clamped >= 100 ? 50 : ((clamped - 50) / 100) * 100;
  return { left: `${left}%`, width: `${Math.abs(clamped - 100)}%` };
}

export function axisLeft(pct: number): string {
  const clamped = Math.max(50, Math.min(150, pct));
  return `${((clamped - 50) / 100) * 100}%`;
}
