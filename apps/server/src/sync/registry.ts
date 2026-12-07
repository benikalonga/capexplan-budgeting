import { capexCommands } from '../domain/capex';
import type { CommandRegistry } from './engine';

export const registry: CommandRegistry = {
  ...capexCommands,
};
