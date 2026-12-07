import { useLiveQuery } from 'dexie-react-hooks';
import { formatMinor } from '@capexplan/shared';
import { db } from '../db/local';
import { useScope } from './useScope';

/** Cost centres this device plans for, with a money formatter in the plan currency. */
export function usePlan() {
  const { code, roles, hasRole } = useScope();
  const centres = useLiveQuery(() => db.centres.toArray(), [], []);
  const locks = useLiveQuery(() => db.locks.toArray(), [], []);
  const fiscalYear = centres[0]?.fiscalYear ?? new Date().getFullYear();
  return {
    code,
    roles,
    hasRole,
    centres,
    fiscalYear,
    lockedThrough: locks.map((l) => l.id).sort().at(-1) ?? null,
    fmt: (n: number) => formatMinor(n, 'USD'),
  };
}
