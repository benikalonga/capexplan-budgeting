import type { Table } from 'dexie';
import type { CapexStatus } from '@capexplan/shared';
import { BASE_STORES, BaseDb, type Pending } from './base';

export interface CostCentre { id: string; label?: string; fiscalYear: number; capexEnvelope: number; capexCommitted: number; payrollEnvelope: number; payrollPlanned: number; onCostBps: number }
export interface Project extends Pending {
  id: string; code: string; costCentre: string; category: string; cost: number; salvage: number; lifeMonths: number;
  inServiceMonth: string; monthlyBenefit: number; justification: string; status: CapexStatus; score: number | null; reviewers: string[]; decisionNote?: string | null; createdAt?: string;
}
export interface Position extends Pending { id: string; costCentre: string; roleCode: string; grade: string; monthlySalary: number; startMonth: string; endMonth: string | null; status: 'PLANNED' | 'CANCELLED' }
export interface Lock { id: string; lockedBy: string }

class CapexplanDb extends BaseDb {
  declare centres: Table<CostCentre, string>;
  declare projects: Table<Project, string>;
  declare positions: Table<Position, string>;
  declare locks: Table<Lock, string>;

  constructor() {
    super('capexplan');
    this.version(1).stores({
      ...BASE_STORES,
      centres: 'id',
      projects: 'id, costCentre, status',
      positions: 'id, costCentre, status',
      locks: 'id',
    });
  }
}

export const db = new CapexplanDb();

export const ENTITY_TABLES: Record<string, string> = {
  costCentre: 'centres',
  project: 'projects',
  position: 'positions',
  lock: 'locks',
};
