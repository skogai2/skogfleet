import type { FleetState } from '../types/fleet.ts';
import type { LiveFleet } from './types.ts';

/**
 * The fleet as shown: saved state with the live terminals on top, matched by name because
 * hc gives a relaunched terminal a new address. The result must never be saved: the live
 * part holds prompts and replies, and a signed-in fleet is stored in the cloud database.
 */
export function overlayLive(fleet: FleetState, live: LiveFleet | null): FleetState {
  if (!live || live.error) return fleet;
  return {
    ...fleet,
    captainTerminalId: live.captainName,
    crew: fleet.crew.map((member) => {
      const terminal = live.crew.find((t) => t.terminalName === member.terminal.terminalName);
      if (!terminal) {
        return { ...member, terminal: { ...member.terminal, terminalState: 'offline' } };
      }
      return {
        ...member,
        terminal: {
          ...member.terminal,
          terminalId: terminal.terminalId,
          parentTerminalId: terminal.parentTerminalId,
          cwd: terminal.cwd,
          terminalState: terminal.state,
          asleep: terminal.asleep,
          lastActivityAt: terminal.events[0]?.timestamp ?? member.terminal.lastActivityAt,
          lastScreenPreview: terminal.journals[0]?.content ?? '',
        },
        hookEvents: terminal.events,
        journals: [
          ...terminal.journals.map((entry) => ({ ...entry, day: fleet.voyageDay })),
          ...member.journals,
        ],
      };
    }),
  };
}
