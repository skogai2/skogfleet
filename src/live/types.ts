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
  events: ToolHookEvent[];
  journals: LiveJournal[];
}

/** What the bridge sends: the captain's terminal and every terminal below it. */
export interface LiveFleet {
  captainName: string;
  captain: LiveTerminal | null;
  crew: LiveTerminal[];
  error?: string;
}
