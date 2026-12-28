import path from 'node:path';
import type { ToolHookEvent } from '../types/fleet.ts';
import type { LiveJournal } from './types.ts';

const MAX_EVENTS = 40;
const MAX_JOURNALS = 10;
const MAX_TEXT = 2000;

/** A row of the skogai-events log. `terminal` needs skogai 0.19.0 and a session inside hc. */
export interface EventRow {
  ts: string;
  event: string;
  terminal?: string;
  input: Record<string, unknown>;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const clip = (value: string, max: number): string =>
  value.length > max ? `${value.slice(0, max)}…` : value;

function clock(ts: string): string {
  const date = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function parseRows(jsonl: string): EventRow[] {
  const rows: EventRow[] = [];
  for (const line of jsonl.split('\n')) {
    try {
      const row = JSON.parse(line);
      if (row && typeof row.event === 'string' && typeof row.ts === 'string' && row.input) {
        rows.push(row);
      }
    } catch {
      // The first line of a tail is usually cut, and the last may still be being written.
    }
  }
  return rows;
}

const OUTCOMES: Record<string, ToolHookEvent['outcome']> = {
  PostToolUse: 'ok',
  PostToolUseFailure: 'error',
  PermissionRequest: 'blocked',
  PermissionDenied: 'blocked',
};

/**
 * One tool row as the browser may see it. Commands, tool output and file contents stay
 * behind: they can hold secrets. A Bash call shows its description instead.
 */
function toolEvent(row: EventRow, index: number, root: string): ToolHookEvent | null {
  const outcome = OUTCOMES[row.event];
  const name = text(row.input.tool_name);
  if (!outcome || !name) return null;
  const input = (row.input.tool_input ?? {}) as Record<string, unknown>;
  const hc = name === 'Bash' && /^\s*hc (send|read|wait|run)\b/.exec(text(input.command));
  const file = text(input.file_path) || text(input.path);
  return {
    id: `${row.ts}-${index}`,
    timestamp: clock(row.ts),
    tool: hc ? `hc ${hc[1]}` : name,
    target: file.startsWith(`${root}/`) ? path.relative(root, file) : file,
    summary: clip(text(input.description), 200),
    outcome,
  };
}

/** The newest tool events and turns of one terminal, newest first. */
export function foldRows(
  rows: EventRow[],
  terminal: string,
  root: string
): { events: ToolHookEvent[]; journals: LiveJournal[] } {
  const events: ToolHookEvent[] = [];
  const journals: LiveJournal[] = [];
  const prompts = new Map<string, string>();
  rows.forEach((row, index) => {
    if (row.terminal !== terminal) return;
    const event = toolEvent(row, index, root);
    if (event) events.push(event);
    if (row.input.agent_id) return;
    const turn = text(row.input.prompt_id);
    if (row.event === 'UserPromptSubmit') prompts.set(turn, text(row.input.prompt));
    if (row.event === 'Stop') {
      const prompt = prompts.get(turn) ?? '';
      journals.push({
        id: `live-${turn}-${index}`,
        title: clip(prompt.trim().split('\n')[0], 80) || 'Turn',
        content: clip(text(row.input.last_assistant_message), MAX_TEXT),
        timestamp: clock(row.ts),
      });
    }
  });
  return {
    events: events.slice(-MAX_EVENTS).reverse(),
    journals: journals.slice(-MAX_JOURNALS).reverse(),
  };
}
