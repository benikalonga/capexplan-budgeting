import { describe, expect, it } from 'vitest';
import { addMonths, checkEnvelope, depreciationInYear, depreciationSchedule, paybackMonths, positionCost, proposeSchema, weightedScore } from './capex';

describe('capex planning', () => {
  it('rolls months across years', () => {
    expect(addMonths('2026-11', 3)).toBe('2027-02');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
  });

  it('depreciates to salvage exactly', () => {
    const lines = depreciationSchedule(100_000, 10_000, 7, '2026-10');
    expect(lines).toHaveLength(7);
    expect(lines.reduce((s, l) => s + l.charge, 0)).toBe(90_000);
    expect(lines.at(-1)!.netBookValue).toBe(10_000);
    expect(lines.at(-1)!.month).toBe('2027-04');
    expect(depreciationInYear(lines, 2026).filter((c) => c > 0)).toHaveLength(3);
  });

  it('computes payback', () => {
    expect(paybackMonths(12_000, 1_000)).toBe(12);
    expect(paybackMonths(12_001, 1_000)).toBe(13);
    expect(paybackMonths(1, 0)).toBeNull();
  });

  it('scores reviews on 0-100', () => {
    expect(weightedScore([])).toBeNull();
    expect(weightedScore([{ STRATEGIC: 5, FINANCIAL: 5, RISK: 5, URGENCY: 5 }])).toBe(100);
    expect(weightedScore([{ STRATEGIC: 1, FINANCIAL: 1, RISK: 1, URGENCY: 1 }])).toBe(0);
    expect(weightedScore([{ STRATEGIC: 5, FINANCIAL: 1, RISK: 3, URGENCY: 3 }, { STRATEGIC: 3, FINANCIAL: 1, RISK: 3, URGENCY: 3 }])).toBe(44);
  });

  it('costs a position with on-costs inside the year', () => {
    const months = positionCost(400_000, 2_000, '2026-04', '2026-09', 2026);
    expect(months.filter((m) => m > 0)).toHaveLength(6);
    expect(months[3]).toBe(480_000);
  });

  it('checks the envelope', () => {
    expect(checkEnvelope(1_000, 700, 300).fits).toBe(true);
    expect(checkEnvelope(1_000, 700, 301).fits).toBe(false);
  });

  it('rejects salvage above cost', () => {
    const r = proposeSchema.safeParse({ id: crypto.randomUUID(), code: 'CX_1', costCentre: 'CC_100', category: 'IT', cost: 10, salvage: 20, lifeMonths: 12, inServiceMonth: '2026-01', monthlyBenefit: 0 });
    expect(r.success).toBe(false);
  });
});
