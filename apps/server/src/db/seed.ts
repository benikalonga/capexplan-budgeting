import { emit } from '../sync/engine';
import { pool, withTx } from './pool';

/** Three cost centres with envelopes for the current fiscal year. Labels are placeholders. */
const FY = new Date().getFullYear();
const CENTRES = [
  { code: 'CC_100', label: 'COST_CENTRE_LABEL_100', capex: 250_000_00, payroll: 900_000_00 },
  { code: 'CC_200', label: 'COST_CENTRE_LABEL_200', capex: 120_000_00, payroll: 600_000_00 },
  { code: 'CC_300', label: 'COST_CENTRE_LABEL_300', capex: 400_000_00, payroll: 1_200_000_00 },
];

async function main(): Promise<void> {
  await withTx(async (conn) => {
    for (const c of CENTRES) {
      await conn.query(
        'INSERT IGNORE INTO cost_centres (code, label, fiscal_year, capex_envelope, payroll_envelope) VALUES (?, ?, ?, ?, ?)',
        [c.code, c.label, FY, c.capex, c.payroll],
      );
      await emit(conn, [
        {
          entity: 'costCentre', id: c.code, scope: c.code,
          data: { id: c.code, label: c.label, fiscalYear: FY, capexEnvelope: c.capex, capexCommitted: 0, payrollEnvelope: c.payroll, payrollPlanned: 0, onCostBps: 2000 },
        },
      ]);
    }
  });
  console.log('Seed complete.');
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
