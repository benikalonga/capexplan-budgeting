import {
  CRITERIA,
  cancelPositionSchema,
  checkEnvelope,
  decideSchema,
  lockSchema,
  planPositionSchema,
  positionCost,
  proposeSchema,
  scoreSchema,
  weightedScore,
  type Criterion,
} from '@capexplan/shared';
import type { Conn } from '../db/pool';
import { parseJson } from '../db/pool';
import { DomainError, NotFoundError, invariant } from '../errors';
import type { RequestContext } from '../http/context';
import type { Change, CommandRegistry } from '../sync/engine';

function requireRole(ctx: RequestContext, ...roles: string[]): void {
  if (!roles.some((r) => ctx.roles.includes(r))) throw new DomainError(`Requires role ${roles.join(' or ')}`, 'FORBIDDEN');
}

function requireScope(ctx: RequestContext, costCentre: string): void {
  if (!ctx.roles.includes('CFO') && !ctx.scopes.includes(costCentre)) throw new DomainError(`Device is not scoped to ${costCentre}`, 'FORBIDDEN');
}

async function costCentre(conn: Conn, code: string) {
  const [cc] = await conn.query('SELECT * FROM cost_centres WHERE code = ? FOR UPDATE', [code]);
  if (!cc) throw new NotFoundError(`Cost centre ${code}`);
  return cc as { code: string; fiscal_year: number; capex_envelope: number; payroll_envelope: number; on_cost_bps: number };
}

async function assertOpen(conn: Conn, month: string): Promise<void> {
  const [lock] = await conn.query('SELECT month FROM period_locks WHERE month = ?', [month]);
  if (lock) throw new DomainError(`Period ${month} is locked`, 'PERIOD_LOCKED');
}

async function projectRow(conn: Conn, id: string): Promise<Change> {
  const [p] = await conn.query('SELECT * FROM capex_projects WHERE id = ?', [id]);
  if (!p) throw new NotFoundError('Capex project');
  const reviews = await conn.query('SELECT reviewer FROM capex_reviews WHERE project_id = ?', [id]);
  return {
    entity: 'project',
    id,
    scope: p.cost_centre,
    data: {
      id, code: p.code, costCentre: p.cost_centre, category: p.category, cost: Number(p.cost), salvage: Number(p.salvage),
      lifeMonths: p.life_months, inServiceMonth: p.in_service_month, monthlyBenefit: Number(p.monthly_benefit),
      justification: p.justification, status: p.status, score: p.score, reviewers: reviews.map((r: { reviewer: string }) => r.reviewer),
      decisionNote: p.decision_note, createdAt: p.created_at,
    },
  };
}

async function envelopeChange(conn: Conn, code: string): Promise<Change> {
  const cc = await costCentre(conn, code);
  const [capex] = await conn.query("SELECT COALESCE(SUM(cost), 0) AS total FROM capex_projects WHERE cost_centre = ? AND status = 'APPROVED'", [code]);
  const positions = await conn.query("SELECT monthly_salary, start_month, end_month FROM positions WHERE cost_centre = ? AND status = 'PLANNED'", [code]);
  const payroll = positions.reduce(
    (s: number, p: { monthly_salary: number; start_month: string; end_month: string | null }) =>
      s + positionCost(Number(p.monthly_salary), cc.on_cost_bps, p.start_month, p.end_month, cc.fiscal_year).reduce((a, b) => a + b, 0),
    0,
  );
  return {
    entity: 'costCentre',
    id: code,
    scope: code,
    data: { id: code, fiscalYear: cc.fiscal_year, capexEnvelope: Number(cc.capex_envelope), capexCommitted: Number(capex.total), payrollEnvelope: Number(cc.payroll_envelope), payrollPlanned: payroll, onCostBps: cc.on_cost_bps },
  };
}

export const capexCommands: CommandRegistry = {
  'project.propose': async (conn, raw, ctx) => {
    const d = proposeSchema.parse(raw);
    requireScope(ctx, d.costCentre);
    const cc = await costCentre(conn, d.costCentre);
    invariant(d.inServiceMonth.startsWith(String(cc.fiscal_year)), `In-service month must fall in fiscal year ${cc.fiscal_year}`);
    await assertOpen(conn, d.inServiceMonth);
    await conn.query(
      `INSERT INTO capex_projects (id, code, cost_centre, category, cost, salvage, life_months, in_service_month, monthly_benefit, justification, proposed_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [d.id, d.code, d.costCentre, d.category, d.cost, d.salvage, d.lifeMonths, d.inServiceMonth, d.monthlyBenefit, d.justification, ctx.actorId],
    );
    return [await projectRow(conn, d.id)];
  },

  'project.score': async (conn, raw, ctx) => {
    const d = scoreSchema.parse(raw);
    requireRole(ctx, 'REVIEWER');
    const [p] = await conn.query('SELECT status, proposed_by FROM capex_projects WHERE id = ? FOR UPDATE', [d.projectId]);
    if (!p) throw new NotFoundError('Capex project');
    invariant(p.status === 'SUBMITTED' || p.status === 'DEFERRED', 'Only open projects can be scored');
    invariant(p.proposed_by !== ctx.actorId, 'You cannot score your own proposal');
    await conn.query(
      'INSERT INTO capex_reviews (project_id, reviewer, ratings) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE ratings = VALUES(ratings)',
      [d.projectId, ctx.actorId, JSON.stringify(d.ratings)],
    );
    const reviews = (await conn.query('SELECT ratings FROM capex_reviews WHERE project_id = ?', [d.projectId])).map((r: { ratings: unknown }) =>
      parseJson<Record<Criterion, number>>(r.ratings),
    );
    await conn.query('UPDATE capex_projects SET score = ? WHERE id = ?', [weightedScore(reviews), d.projectId]);
    return [await projectRow(conn, d.projectId)];
  },

  'project.decide': async (conn, raw, ctx) => {
    const d = decideSchema.parse(raw);
    requireRole(ctx, 'CFO');
    const [p] = await conn.query('SELECT * FROM capex_projects WHERE id = ? FOR UPDATE', [d.projectId]);
    if (!p) throw new NotFoundError('Capex project');
    invariant(p.status === 'SUBMITTED' || p.status === 'DEFERRED', `Project is already ${p.status.toLowerCase()}`);
    if (d.decision === 'APPROVE') {
      invariant(p.score !== null, 'Score the project before approving it');
      const cc = await costCentre(conn, p.cost_centre);
      const [used] = await conn.query("SELECT COALESCE(SUM(cost), 0) AS total FROM capex_projects WHERE cost_centre = ? AND status = 'APPROVED'", [p.cost_centre]);
      const check = checkEnvelope(Number(cc.capex_envelope), Number(used.total), Number(p.cost));
      invariant(check.fits, `Exceeds the capex envelope: ${check.remaining} left`);
    }
    if (d.decision === 'REJECT') invariant(d.note.trim().length > 0, 'Give a reason when rejecting');
    const status = { APPROVE: 'APPROVED', REJECT: 'REJECTED', DEFER: 'DEFERRED' }[d.decision];
    await conn.query('UPDATE capex_projects SET status = ?, decided_by = ?, decision_note = ? WHERE id = ?', [status, ctx.actorId, d.note, d.projectId]);
    return [await projectRow(conn, d.projectId), await envelopeChange(conn, p.cost_centre)];
  },

  'position.plan': async (conn, raw, ctx) => {
    const d = planPositionSchema.parse(raw);
    requireScope(ctx, d.costCentre);
    const cc = await costCentre(conn, d.costCentre);
    await assertOpen(conn, d.startMonth);
    const added = positionCost(d.monthlySalary, cc.on_cost_bps, d.startMonth, d.endMonth, cc.fiscal_year).reduce((a, b) => a + b, 0);
    invariant(added > 0, `Position does not fall in fiscal year ${cc.fiscal_year}`);
    const before = (await envelopeChange(conn, d.costCentre)).data as { payrollPlanned: number };
    const check = checkEnvelope(Number(cc.payroll_envelope), before.payrollPlanned, added);
    invariant(check.fits, `Exceeds the payroll envelope: ${check.remaining} left`);
    await conn.query(
      'INSERT INTO positions (id, cost_centre, role_code, grade, monthly_salary, start_month, end_month) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [d.id, d.costCentre, d.roleCode, d.grade, d.monthlySalary, d.startMonth, d.endMonth],
    );
    return [
      { entity: 'position', id: d.id, scope: d.costCentre, data: { ...d, status: 'PLANNED' } },
      await envelopeChange(conn, d.costCentre),
    ];
  },

  'position.cancel': async (conn, raw, ctx) => {
    const d = cancelPositionSchema.parse(raw);
    const [p] = await conn.query('SELECT * FROM positions WHERE id = ? FOR UPDATE', [d.positionId]);
    if (!p) throw new NotFoundError('Position');
    requireScope(ctx, p.cost_centre);
    invariant(p.status === 'PLANNED', 'Position is already cancelled');
    await assertOpen(conn, p.start_month);
    await conn.query("UPDATE positions SET status = 'CANCELLED' WHERE id = ?", [d.positionId]);
    return [
      {
        entity: 'position', id: p.id, scope: p.cost_centre,
        data: { id: p.id, costCentre: p.cost_centre, roleCode: p.role_code, grade: p.grade, monthlySalary: Number(p.monthly_salary), startMonth: p.start_month, endMonth: p.end_month, status: 'CANCELLED' },
      },
      await envelopeChange(conn, p.cost_centre),
    ];
  },

  'period.lock': async (conn, raw, ctx) => {
    const d = lockSchema.parse(raw);
    requireRole(ctx, 'CFO');
    const [prev] = await conn.query('SELECT MAX(month) AS last FROM period_locks');
    invariant(!prev?.last || d.month > prev.last, `Months are locked in order; ${prev?.last} is already locked`);
    await conn.query('INSERT INTO period_locks (month, locked_by) VALUES (?, ?)', [d.month, ctx.actorId]);
    return [{ entity: 'lock', id: d.month, scope: null, data: { id: d.month, lockedBy: ctx.actorId } }];
  },
};

export { CRITERIA };
