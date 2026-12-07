import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { monthsOf, positionCost, toMinor } from '@capexplan/shared';
import { Card, Empty, Field, Meter, PendingTag, Stat } from '../components/ui';
import { db } from '../db/local';
import { usePlan } from '../hooks/usePlan';
import { queue } from '../sync/queue';

const GRADES = ['G1', 'G2', 'G3', 'G4', 'G5'] as const;

export function Headcount() {
  const { code, centres, fiscalYear, fmt } = usePlan();
  const cc = centres.find((c) => c.id === code);
  const onCost = cc?.onCostBps ?? 2000;
  const positions = useLiveQuery(() => db.positions.where('costCentre').equals(code).toArray(), [code], []);
  const active = positions.filter((p) => p.status === 'PLANNED');
  const months = monthsOf(fiscalYear);
  const grid = active.map((p) => ({ p, cost: positionCost(p.monthlySalary, onCost, p.startMonth, p.endMonth, fiscalYear) }));
  const totals = months.map((_, i) => grid.reduce((s, g) => s + (g.cost[i] ?? 0), 0));
  const fte = months.map((_, i) => grid.filter((g) => (g.cost[i] ?? 0) > 0).length);
  const yearTotal = totals.reduce((a, b) => a + b, 0);

  const [f, setF] = useState({ roleCode: '', grade: 'G2' as (typeof GRADES)[number], salary: '', start: `${fiscalYear}-01`, end: '' });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const data = { id: crypto.randomUUID(), costCentre: code, roleCode: f.roleCode, grade: f.grade, monthlySalary: toMinor(f.salary, 'USD'), startMonth: f.start, endMonth: f.end || null };
    await queue('position', 'plan', data, { table: 'positions', row: { ...data, status: 'PLANNED' } });
    setF({ ...f, roleCode: '', salary: '' });
  };
  const cancel = (id: string) => {
    const p = positions.find((x) => x.id === id)!;
    void queue('position', 'cancel', { positionId: id }, { table: 'positions', row: { ...p, status: 'CANCELLED' } });
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Headcount plan · {code}</h1>
          <p>Loaded cost includes {(onCost / 100).toFixed(1)} % employer on-costs. Positions are prorated by start and end month.</p>
        </div>
      </div>
      <div className="stats">
        <Stat label="Payroll envelope" value={fmt(cc?.payrollEnvelope ?? 0)} />
        <Stat label="Planned (this device)" value={fmt(yearTotal)} tone={cc && yearTotal > cc.payrollEnvelope ? 'danger' : undefined} />
        <Stat label="Peak FTE" value={Math.max(0, ...fte)} />
      </div>
      {cc && <Meter value={yearTotal} max={cc.payrollEnvelope} tone={yearTotal > cc.payrollEnvelope * 0.9 ? 'warn' : 'ok'} />}
      <Card title="Monthly loaded cost">
        {active.length === 0 ? <Empty>No planned positions yet.</Empty> : (
          <table className="heat">
            <thead>
              <tr><th>Role</th><th>Grade</th>{months.map((m) => <th key={m} className="num">{m.slice(5)}</th>)}<th /></tr>
            </thead>
            <tbody>
              {grid.map(({ p, cost }) => (
                <tr key={p.id}>
                  <td>{p.roleCode} <PendingTag pending={p._pending} /></td>
                  <td>{p.grade}</td>
                  {cost.map((c, i) => <td key={i} className={`num ${c > 0 ? 'hot' : ''}`}>{c > 0 ? Math.round(c / 100_000) / 10 + 'k' : ''}</td>)}
                  <td><button className="small danger" onClick={() => cancel(p.id)}>Cancel</button></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td>FTE</td><td />{fte.map((n, i) => <td key={i} className="num">{n}</td>)}<td /></tr>
            </tfoot>
          </table>
        )}
      </Card>
      <Card title="Plan a position">
        <form className="form" onSubmit={submit}>
          <div className="form-row">
            <Field label="Role code"><input value={f.roleCode} onChange={(e) => setF({ ...f, roleCode: e.target.value.toUpperCase() })} placeholder="ROLE_ANALYST" required /></Field>
            <Field label="Grade"><select value={f.grade} onChange={(e) => setF({ ...f, grade: e.target.value as typeof f.grade })}>{GRADES.map((g) => <option key={g}>{g}</option>)}</select></Field>
            <Field label="Monthly salary"><input inputMode="decimal" value={f.salary} onChange={(e) => setF({ ...f, salary: e.target.value })} required /></Field>
          </div>
          <div className="form-row">
            <Field label="Start month"><input type="month" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} required /></Field>
            <Field label="End month" hint="Leave empty for a permanent position"><input type="month" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
          </div>
          <button className="primary">Add to plan</button>
        </form>
      </Card>
    </>
  );
}
