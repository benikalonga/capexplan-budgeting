import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { CRITERIA, DECISIONS, paybackMonths, toMinor, type Criterion, type Decision } from '@capexplan/shared';
import { Card, Empty, Field, Meter, PendingTag, Stat, Tabs, Tag } from '../components/ui';
import { db, type Project } from '../db/local';
import { usePlan } from '../hooks/usePlan';
import { queue } from '../sync/queue';

const FILTERS = ['OPEN', 'APPROVED', 'REJECTED'] as const;
const CATEGORIES = ['EQUIPMENT', 'VEHICLES', 'IT', 'BUILDINGS', 'OTHER'] as const;

export function Pipeline() {
  const { code, centres, fiscalYear, fmt, hasRole } = usePlan();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('OPEN');
  const projects = useLiveQuery(() => db.projects.toArray(), [], []);
  const shown = projects
    .filter((p) => (filter === 'OPEN' ? p.status === 'SUBMITTED' || p.status === 'DEFERRED' : p.status === filter))
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  const cc = centres.find((c) => c.id === code);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Capex pipeline · FY{fiscalYear}</h1>
          <p>Requests are ranked by their weighted review score. Approval is checked against the cost-centre envelope.</p>
        </div>
      </div>
      {cc && (
        <div className="stats">
          <Stat label={`${cc.id} envelope`} value={fmt(cc.capexEnvelope)} />
          <Stat label="Approved" value={fmt(cc.capexCommitted)} />
          <Stat label="Headroom" value={fmt(cc.capexEnvelope - cc.capexCommitted)} tone={cc.capexEnvelope - cc.capexCommitted < 0 ? 'danger' : 'ok'} />
        </div>
      )}
      <div className="grid">
        <Card title="Requests" actions={<Tabs value={filter} options={FILTERS} onChange={setFilter} />}>
          {shown.length === 0 ? <Empty>No requests here.</Empty> : (
            <ul className="list">
              {shown.map((p) => <ProjectRow key={p.id} p={p} fmt={fmt} canReview={hasRole('REVIEWER')} canDecide={hasRole('CFO')} />)}
            </ul>
          )}
        </Card>
        <ProposeForm costCentre={code} fiscalYear={fiscalYear} />
      </div>
    </>
  );
}

function ProjectRow({ p, fmt, canReview, canDecide }: { p: Project; fmt: (n: number) => string; canReview: boolean; canDecide: boolean }) {
  const [open, setOpen] = useState(false);
  const payback = paybackMonths(p.cost, p.monthlyBenefit);
  return (
    <li style={{ display: 'block' }}>
      <div className="spread">
        <div className="row">
          <span className="score" title="Weighted score">{p.score ?? '–'}</span>
          <div>
            <strong>{p.code}</strong> <Tag>{p.category.toLowerCase()}</Tag> <PendingTag pending={p._pending} />
            <p className="muted">
              {fmt(p.cost)} · in service {p.inServiceMonth} · {p.lifeMonths} months · payback {payback ? `${payback} mo` : 'n/a'}
            </p>
          </div>
        </div>
        <div className="row">
          <Tag tone={p.status === 'APPROVED' ? 'ok' : p.status === 'REJECTED' ? 'danger' : 'warn'}>{p.status.toLowerCase()}</Tag>
          {(canReview || canDecide) && (p.status === 'SUBMITTED' || p.status === 'DEFERRED') && (
            <button className="small" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Review'}</button>
          )}
        </div>
      </div>
      {p.justification && <p className="muted">{p.justification}</p>}
      {p.decisionNote && <p className="muted">Decision note: {p.decisionNote}</p>}
      {open && (
        <div className="grid" style={{ marginTop: '0.6rem' }}>
          {canReview && <ScoreForm p={p} />}
          {canDecide && <DecideForm p={p} />}
        </div>
      )}
    </li>
  );
}

function ScoreForm({ p }: { p: Project }) {
  const [ratings, setRatings] = useState<Record<Criterion, number>>({ STRATEGIC: 3, FINANCIAL: 3, RISK: 3, URGENCY: 3 });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    await queue('project', 'score', { projectId: p.id, ratings });
  };
  return (
    <form className="form" onSubmit={submit}>
      {CRITERIA.map((c) => (
        <Field key={c} label={`${c.toLowerCase()} (${ratings[c]}/5)`}>
          <input type="range" min={1} max={5} value={ratings[c]} onChange={(e) => setRatings({ ...ratings, [c]: Number(e.target.value) })} />
        </Field>
      ))}
      <button className="primary">Submit scorecard</button>
    </form>
  );
}

function DecideForm({ p }: { p: Project }) {
  const [decision, setDecision] = useState<Decision>('APPROVE');
  const [note, setNote] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    await queue('project', 'decide', { projectId: p.id, decision, note }, { table: 'projects', row: { ...p, status: decision === 'APPROVE' ? 'APPROVED' : decision === 'REJECT' ? 'REJECTED' : 'DEFERRED', decisionNote: note } });
  };
  return (
    <form className="form" onSubmit={submit}>
      <Tabs value={decision} options={DECISIONS} onChange={setDecision} />
      <Field label="Note" hint="Required when rejecting">
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} required={decision === 'REJECT'} />
      </Field>
      <button className="primary">Record decision</button>
    </form>
  );
}

function ProposeForm({ costCentre, fiscalYear }: { costCentre: string; fiscalYear: number }) {
  const blank = { code: '', category: 'EQUIPMENT' as (typeof CATEGORIES)[number], cost: '', salvage: '0', lifeMonths: '60', inServiceMonth: `${fiscalYear}-07`, monthlyBenefit: '0', justification: '' };
  const [f, setF] = useState(blank);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const id = crypto.randomUUID();
      const data = {
        id, code: f.code, costCentre, category: f.category, cost: toMinor(f.cost, 'USD'), salvage: toMinor(f.salvage || '0', 'USD'),
        lifeMonths: Number(f.lifeMonths), inServiceMonth: f.inServiceMonth, monthlyBenefit: toMinor(f.monthlyBenefit || '0', 'USD'), justification: f.justification,
      };
      if (data.salvage > data.cost) throw new Error('Salvage cannot exceed cost');
      await queue('project', 'propose', data, { table: 'projects', row: { ...data, status: 'SUBMITTED', score: null, reviewers: [] } });
      setF(blank);
      setError('');
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const cost = Number(f.cost) || 0;
  return (
    <Card title={`New request for ${costCentre}`}>
      <form className="form" onSubmit={submit}>
        <div className="form-row">
          <Field label="Request code"><input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="CX_2026_001" required pattern="[A-Z0-9][A-Z0-9_\-]{0,31}" /></Field>
          <Field label="Category">
            <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as typeof f.category })}>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
        </div>
        <div className="form-row">
          <Field label="Cost"><input inputMode="decimal" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} required /></Field>
          <Field label="Salvage value"><input inputMode="decimal" value={f.salvage} onChange={(e) => setF({ ...f, salvage: e.target.value })} /></Field>
        </div>
        <div className="form-row">
          <Field label="Useful life (months)"><input type="number" min={1} max={600} value={f.lifeMonths} onChange={(e) => setF({ ...f, lifeMonths: e.target.value })} /></Field>
          <Field label="In service"><input type="month" value={f.inServiceMonth} onChange={(e) => setF({ ...f, inServiceMonth: e.target.value })} required /></Field>
        </div>
        <Field label="Monthly benefit" hint="Savings or extra margin per month, used for payback">
          <input inputMode="decimal" value={f.monthlyBenefit} onChange={(e) => setF({ ...f, monthlyBenefit: e.target.value })} />
        </Field>
        {cost > 0 && <Meter value={Number(f.salvage) || 0} max={cost} />}
        <Field label="Justification"><textarea value={f.justification} maxLength={500} onChange={(e) => setF({ ...f, justification: e.target.value })} /></Field>
        {error && <p className="error">{error}</p>}
        <button className="primary">Submit request</button>
      </form>
    </Card>
  );
}
