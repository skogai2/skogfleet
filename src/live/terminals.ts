import type { TerminalState } from '../types/fleet.ts';

export interface HcTerminal {
  address: string;
  name?: string;
  parent?: string;
  cwd?: string;
  state?: string;
  status?: string | null;
}

const STATES: TerminalState[] = ['working', 'idle', 'done', 'blocked', 'error'];

/** A live terminal with no status is a bare shell: no agent is listening there. */
export function terminalState(terminal: HcTerminal): TerminalState {
  const status = terminal.status as TerminalState;
  return terminal.state === 'live' && STATES.includes(status) ? status : 'offline';
}

/** The terminal named `captainName` and everything started below it, at any depth. */
export function findSquadron(
  terminals: HcTerminal[],
  captainName: string
): { captain: HcTerminal | null; crew: HcTerminal[] } {
  const captain = terminals.find((t) => t.name === captainName) ?? null;
  if (!captain) return { captain: null, crew: [] };
  const aboard = new Set([captain.address]);
  const crew: HcTerminal[] = [];
  let found = true;
  while (found) {
    const next = terminals.filter((t) => t.parent && aboard.has(t.parent) && !aboard.has(t.address));
    found = next.length > 0;
    for (const terminal of next) {
      aboard.add(terminal.address);
      crew.push(terminal);
    }
  }
  return { captain, crew };
}
