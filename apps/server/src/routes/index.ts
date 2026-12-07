import { Router } from 'express';
import { z } from 'zod';
import { depreciationInYear, depreciationSchedule, monthsOf, positionCost } from '@capexplan/shared';
import { pool } from '../db/pool';
import { ah, ctxOf } from '../http/context';

export const domainRouter = Router();

const fyQuery = z.object({ fy: z.coerce.number().int().min(2000).max(2100) });

function visibleCentres(scopes: string[], roles: string[]): { sql: string; params: unknown[] } {
  if (roles.includes('CFO')) return { sql: '1 = 1', params: [] };
  return scopes.length ? { sql: 'cost_centre IN (?)', params: [scopes] } : { sql: '1 = 0', params: [] };
}

/** Depreciation charge by month for approved projects (plus the submitted pipeline, shown separately). */
domainRouter.get(
  '/reports/depreciation',
  ah(async (req, res) => {
    const { fy } = fyQuery.parse(req.query);
    const ctx = ctxOf(res);
    const where = visibleCentres(ctx.scopes, ctx.roles);
    const rows = await pool.query(
      `SELECT code, cost_centre, status, cost, salvage, life_months, in_service_month FROM capex_projects
       WHERE ${where.sql} AND status IN ('APPROVED', 'SUBMITTED', 'DEFERRED') ORDER BY code`,
      where.params,
    );
    const lines = rows.map((r: Record<string, unknown>) => ({
      code: r.code,
      costCentre: r.cost_centre,
      status: r.status,
      months: depreciationInYear(depreciationSchedule(Number(r.cost), Number(r.salvage), Number(r.life_months), String(r.in_service_month)), fy),
    }));
    const total = (status: string[]) =>
      monthsOf(fy).map((_, i) => lines.filter((l: { status: string }) => status.includes(l.status)).reduce((s: number, l: { months: number[] }) => s + (l.months[i] ?? 0), 0));
    res.json({ fy, months: monthsOf(fy), lines, approved: total(['APPROVED']), pipeline: total(['SUBMITTED', 'DEFERRED']) });
  }),
);

/** Loaded payroll cost by month and cost centre for planned positions. */
domainRouter.get(
  '/reports/headcount',
  ah(async (req, res) => {
    const { fy } = fyQuery.parse(req.query);
    const ctx = ctxOf(res);
    const where = visibleCentres(ctx.scopes, ctx.roles);
    const rows = await pool.query(
      `SELECT p.cost_centre, p.monthly_salary, p.start_month, p.end_month, c.on_cost_bps FROM positions p
       JOIN cost_centres c ON c.code = p.cost_centre WHERE ${where.sql.replace('cost_centre', 'p.cost_centre')} AND p.status = 'PLANNED'`,
      where.params,
    );
    const byCentre: Record<string, { fte: number[]; cost: number[] }> = {};
    for (const r of rows) {
      const row = (byCentre[r.cost_centre] ??= { fte: Array(12).fill(0), cost: Array(12).fill(0) });
      positionCost(Number(r.monthly_salary), r.on_cost_bps, r.start_month, r.end_month, fy).forEach((c, i) => {
        if (c > 0) {
          row.fte[i]! += 1;
          row.cost[i]! += c;
        }
      });
    }
    res.json({ fy, months: monthsOf(fy), centres: byCentre });
  }),
);
