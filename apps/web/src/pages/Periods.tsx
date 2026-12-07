import { useState, type FormEvent } from 'react';
import { addMonths, monthsOf } from '@capexplan/shared';
import { Card, Tag } from '../components/ui';
import { usePlan } from '../hooks/usePlan';
import { queue } from '../sync/queue';

/** Month locks: once a month is locked no request or position can start in it. CFO only. */
export function Periods() {
  const { fiscalYear, lockedThrough, hasRole } = usePlan();
  const next = lockedThrough ? addMonths(lockedThrough, 1) : `${fiscalYear}-01`;
  const [busy, setBusy] = useState(false);
  const lock = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await queue('period', 'lock', { month: next });
    setBusy(false);
  };
  return (
    <Card title={`Planning periods · FY${fiscalYear}`}>
      <ul className="list">
        {monthsOf(fiscalYear).map((m) => (
          <li key={m}>
            <span className="mono">{m}</span>
            {lockedThrough && m <= lockedThrough ? <Tag tone="danger">locked</Tag> : <Tag tone="ok">open</Tag>}
          </li>
        ))}
      </ul>
      {hasRole('CFO') ? (
        <form onSubmit={lock} className="row" style={{ marginTop: '0.75rem' }}>
          <button className="primary" disabled={busy}>Lock {next}</button>
          <span className="muted">Months lock in order and cannot be reopened from the app.</span>
        </form>
      ) : (
        <p className="muted">Only the CFO role can lock periods.</p>
      )}
    </Card>
  );
}
