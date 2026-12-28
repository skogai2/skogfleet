import type { TerminalState } from '../types/fleet.ts';

export interface HcTerminal {
  address: string;
  name?: string;
  parent?: string;
  /** The program running in it; a sleeping crew pane shows `asleep`. */
  agent?: string;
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

/** Set up by `skogai herdr up` in the hub: a prompt that becomes the agent on its first message. */
export function isAsleep(terminal: HcTerminal): boolean {
  return terminal.state === 'live' && !terminal.status && terminal.agent === 'asleep';
}

/**
 * The terminal named `captainName` and its crew: everything started below it, at any depth, and
 * every terminal with a seat's name, because the crew's standing panes have no parent.
 */
export function findSquadron(
  terminals: HcTerminal[],
  captainName: string,
  seatNames: string[] = []
): { captain: HcTerminal | null; crew: HcTerminal[] } {
  const captain = terminals.find((t) => t.name === captainName) ?? null;
  const crew = terminals.filter((t) => t.name && t !== captain && seatNames.includes(t.name));
  const aboard = new Set(crew.map((t) => t.address));
  if (captain) aboard.add(captain.address);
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
