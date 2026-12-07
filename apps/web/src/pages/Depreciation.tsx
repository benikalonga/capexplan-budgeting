import { useEffect, useState } from 'react';
import { Card, Empty } from '../components/ui';
import { usePlan } from '../hooks/usePlan';
import { apiGet } from '../sync/api';

interface Report {
  fy: number;
  months: string[];
  lines: Array<{ code: string; costCentre: string; status: string; months: number[] }>;
  approved: number[];
  pipeline: number[];
}

/** Online report: depreciation the approved projects and the open pipeline will charge this year. */
export function Depreciation() {
  const { fiscalYear, fmt } = usePlan();
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    apiGet<Report>(`/reports/depreciation?fy=${fiscalYear}`).then(setReport, (e: Error) => setError(e.message));
  }, [fiscalYear]);
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Depreciation · FY{fiscalYear}</h1>
          <p>Straight-line from the in-service month. Needs a connection: it is computed on the server for every visible cost centre.</p>
        </div>
        <button onClick={() => window.print()}>Print</button>
      </div>
      {error && <Card><p className="error">{error}</p></Card>}
      {report && (
        <Card title={`Approved ${fmt(sum(report.approved))} · pipeline ${fmt(sum(report.pipeline))}`}>
          {report.lines.length === 0 ? <Empty>No projects yet.</Empty> : (
            <table>
              <thead><tr><th>Project</th><th>Status</th>{report.months.map((m) => <th key={m} className="num">{m.slice(5)}</th>)}<th className="num">Year</th></tr></thead>
              <tbody>
                {report.lines.map((l) => (
                  <tr key={l.code}>
                    <td>{l.code} <span className="muted">{l.costCentre}</span></td>
                    <td>{l.status.toLowerCase()}</td>
                    {l.months.map((c, i) => <td key={i} className="num">{c ? (c / 100).toFixed(0) : ''}</td>)}
                    <td className="num">{fmt(sum(l.months))}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td>Approved</td><td />{report.approved.map((c, i) => <td key={i} className="num">{(c / 100).toFixed(0)}</td>)}<td className="num">{fmt(sum(report.approved))}</td></tr>
              </tfoot>
            </table>
          )}
        </Card>
      )}
    </>
  );
}
