import { z } from 'zod';
import { allocate, applyBps } from './money';
import { codeSchema, idSchema } from './sync';

/** Months are 'YYYY-MM'; the fiscal year is the calendar year. */
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Expected YYYY-MM');

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

export function monthsOf(fiscalYear: number): string[] {
  return Array.from({ length: 12 }, (_, i) => `${fiscalYear}-${String(i + 1).padStart(2, '0')}`);
}

export interface DepreciationLine {
  month: string;
  charge: number;
  netBookValue: number;
}

/**
 * Straight-line depreciation from the in-service month. Charges always add up
 * to (cost - salvage) exactly: the rounding cents are spread by largest remainder.
 */
export function depreciationSchedule(cost: number, salvage: number, lifeMonths: number, startMonth: string): DepreciationLine[] {
  if (salvage < 0 || salvage > cost) throw new RangeError('salvage must be between 0 and cost');
  if (!Number.isInteger(lifeMonths) || lifeMonths < 1) throw new RangeError('lifeMonths must be a positive integer');
  const charges = allocate(cost - salvage, Array.from({ length: lifeMonths }, () => 1));
  let nbv = cost;
  return charges.map((charge, i) => {
    nbv -= charge;
    return { month: addMonths(startMonth, i), charge, netBookValue: nbv };
  });
}

/** Depreciation that falls inside one fiscal year, month by month (12 values). */
export function depreciationInYear(lines: DepreciationLine[], fiscalYear: number): number[] {
  const byMonth = new Map(lines.map((l) => [l.month, l.charge]));
  return monthsOf(fiscalYear).map((m) => byMonth.get(m) ?? 0);
}

/** Whole months until cumulative benefit covers the cost; null if it never does within 30 years. */
export function paybackMonths(cost: number, monthlyBenefit: number): number | null {
  if (monthlyBenefit <= 0) return null;
  const months = Math.ceil(cost / monthlyBenefit);
  return months <= 360 ? months : null;
}

export const CRITERIA = ['STRATEGIC', 'FINANCIAL', 'RISK', 'URGENCY'] as const;
export type Criterion = (typeof CRITERIA)[number];
/** Criterion weights in percent (sum 100). RISK is scored as "risk reduction": higher is better. */
export const CRITERION_WEIGHTS: Record<Criterion, number> = { STRATEGIC: 35, FINANCIAL: 30, RISK: 20, URGENCY: 15 };

/** Weighted score on 0-100 from 1-5 ratings; several reviewers are averaged per criterion. */
export function weightedScore(reviews: Array<Record<Criterion, number>>): number | null {
  if (!reviews.length) return null;
  let total = 0;
  for (const c of CRITERIA) {
    const avg = reviews.reduce((s, r) => s + r[c], 0) / reviews.length;
    total += ((avg - 1) / 4) * CRITERION_WEIGHTS[c];
  }
  return Math.round(total);
}

/**
 * Monthly cost of a planned position in one fiscal year: salary plus employer
 * on-costs (basis points), from the start month to the optional end month inclusive.
 */
export function positionCost(monthlySalary: number, onCostBps: number, startMonth: string, endMonth: string | null, fiscalYear: number): number[] {
  const loaded = monthlySalary + applyBps(monthlySalary, onCostBps);
  return monthsOf(fiscalYear).map((m) => (m >= startMonth && (!endMonth || m <= endMonth) ? loaded : 0));
}

export interface EnvelopeCheck {
  envelope: number;
  committed: number;
  remaining: number;
  fits: boolean;
}

export function checkEnvelope(envelope: number, committed: number, request: number): EnvelopeCheck {
  const remaining = envelope - committed;
  return { envelope, committed, remaining, fits: request <= remaining };
}

export const DECISIONS = ['APPROVE', 'REJECT', 'DEFER'] as const;
export type Decision = (typeof DECISIONS)[number];
export type CapexStatus = 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'DEFERRED';

const rating = z.number().int().min(1).max(5);

export const proposeSchema = z
  .object({
    id: idSchema,
    code: codeSchema,
    costCentre: codeSchema,
    category: z.enum(['EQUIPMENT', 'VEHICLES', 'IT', 'BUILDINGS', 'OTHER']),
    cost: z.number().int().positive(),
    salvage: z.number().int().min(0),
    lifeMonths: z.number().int().min(1).max(600),
    inServiceMonth: monthSchema,
    monthlyBenefit: z.number().int().min(0),
    justification: z.string().max(500).default(''),
  })
  .refine((v) => v.salvage <= v.cost, { message: 'Salvage cannot exceed cost', path: ['salvage'] });
export const scoreSchema = z.object({ projectId: idSchema, ratings: z.object({ STRATEGIC: rating, FINANCIAL: rating, RISK: rating, URGENCY: rating }) });
export const decideSchema = z.object({ projectId: idSchema, decision: z.enum(DECISIONS), note: z.string().max(300).default('') });
export const planPositionSchema = z
  .object({
    id: idSchema,
    costCentre: codeSchema,
    roleCode: codeSchema,
    grade: z.enum(['G1', 'G2', 'G3', 'G4', 'G5']),
    monthlySalary: z.number().int().positive(),
    startMonth: monthSchema,
    endMonth: monthSchema.nullable().default(null),
  })
  .refine((v) => !v.endMonth || v.endMonth >= v.startMonth, { message: 'End month is before start month', path: ['endMonth'] });
export const cancelPositionSchema = z.object({ positionId: idSchema });
export const lockSchema = z.object({ month: monthSchema });
