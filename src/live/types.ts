import type { TerminalState, ToolHookEvent } from '../types/fleet.ts';

export interface LiveJournal {
  id: string;
  title: string;
  content: string;
  timestamp: string;
}

export interface LiveTerminal {
  terminalId: string;
  terminalName: string;
  parentTerminalId: string;
  cwd: string;
  state: TerminalState;
  asleep: boolean;
  events: ToolHookEvent[];
  journals: LiveJournal[];
}

/** What the bridge sends: the captain's terminal, every terminal below it and the seats' own. */
export interface LiveFleet {
  captainName: string;
  captain: LiveTerminal | null;
  crew: LiveTerminal[];
  error?: string;
}
