import { CrewMember, HookToolName, TerminalState } from '../types/fleet';

/** Single quotes: inside double quotes the shell still runs `$(…)` and backticks. */
function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Left bare when it is safe, so the shell still expands `~`. */
function shellPath(value: string): string {
  return /^[\w~./-]+$/.test(value) ? value : shellQuote(value);
}

/**
 * A `claude-cli://` link: Claude Code opens in a terminal with this command in the prompt box,
 * and runs it once the person presses enter. The crew member itself starts in hc, not there.
 * Undefined when the prompt is longer than a link may carry.
 */
export function buildClaudeLink(command: string, cwd: string): string | undefined {
  const prompt = `Run this command as it stands, once. Then check with hc read that the task arrived, and tell me if it is waiting at a dialog.\n\n${command}`;
  if (prompt.length > 5000) return undefined;
  return `claude-cli://open?cwd=${encodeURIComponent(cwd)}&q=${encodeURIComponent(prompt)}`;
}

/** Starts a crew member with a task: wakes their standing pane if there is one, or makes a terminal. */
export function buildHcRunCommand(
  member: CrewMember,
  captainTerminalId: string,
  taskOverride?: string,
  useTemplate = true
): string {
  const { terminalName, templateName, agentRuntime, cwd } = member.terminal;
  const taskText = (taskOverride || member.currentTask).trim();
  const reportSuffix = `Report findings with hc send ${captainTerminalId} when done or stuck. Stay in scope; do not spawn subagents.`;
  const fullTask = `${taskText}. ${reportSuffix}`;
  // The pane holds the name, so `hc run` with it would be refused.
  if (member.terminal.asleep) return `hc send ${terminalName} ${shellQuote(fullTask)}`;
  const runner = useTemplate ? templateName : agentRuntime;

  return `hc run --bg --name ${terminalName} --parent ${captainTerminalId} --cwd ${shellPath(cwd)} ${runner} ${shellQuote(fullTask)}`;
}

export function buildHcSendCommand(
  member: CrewMember,
  message: string,
  wait = false
): string {
  const target = member.terminal.terminalName || member.terminal.terminalId;
  return `hc send ${wait ? '--wait ' : ''}${target} ${shellQuote(message)}`;
}

export function buildHcReadCommand(member: CrewMember, lines = 100): string {
  const target = member.terminal.terminalName || member.terminal.terminalId;
  return `hc read --lines ${lines} ${target}`;
}

export function buildHcGetCommand(member: CrewMember): string {
  const target = member.terminal.terminalName || member.terminal.terminalId;
  return `hc get ${target}`;
}

export function buildHcInterruptCommand(member: CrewMember): string {
  const target = member.terminal.terminalName || member.terminal.terminalId;
  return `hc interrupt ${target}`;
}

export function getTerminalStateStyle(state: TerminalState): {
  label: string;
  color: string;
  bg: string;
} {
  switch (state) {
    case 'working':
      return { label: 'working', color: 'var(--ready)', bg: 'var(--ready-bg)' };
    case 'idle':
      return { label: 'idle', color: 'var(--brass-ink)', bg: 'var(--parchment-deep)' };
    case 'done':
      return { label: 'done', color: 'var(--ready)', bg: 'var(--parchment-deep)' };
    case 'blocked':
      return { label: 'blocked', color: 'var(--task)', bg: 'var(--task-bg)' };
    case 'error':
      return { label: 'error', color: 'var(--danger)', bg: 'var(--task-bg)' };
    case 'offline':
      return { label: 'offline', color: 'var(--off)', bg: 'var(--off-bg)' };
  }
}

export interface ParsedHookIngest {
  terminalMatch?: string;
  terminalState?: TerminalState;
  cwd?: string;
  screenPreview?: string;
  tool?: HookToolName;
  target?: string;
  summary?: string;
  outcome?: 'ok' | 'blocked' | 'error';
}

export function parseExternalHcJson(rawJson: string): ParsedHookIngest[] {
  const parsed = JSON.parse(rawJson);
  // `hc ls` wraps its list in `terminals`; `hc get` prints one terminal.
  const list = parsed?.terminals ?? parsed;
  const items = Array.isArray(list) ? list : [list];
  const validStates: TerminalState[] = ['working', 'idle', 'done', 'blocked', 'error', 'offline'];

  return items.map((item) => {
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const terminalMatch =
      (typeof obj.name === 'string' && obj.name) ||
      (typeof obj.terminalName === 'string' && obj.terminalName) ||
      (typeof obj.id === 'string' && obj.id) ||
      (typeof obj.terminalId === 'string' && obj.terminalId) ||
      undefined;

    // Text in `hc ls`, an object with `state` in `hc get`.
    const status =
      obj.status && typeof obj.status === 'object' ? (obj.status as { state?: unknown }).state : obj.status;
    const rawState = typeof status === 'string' ? status : obj.terminalState;
    const terminalState = validStates.includes(rawState as TerminalState)
      ? (rawState as TerminalState)
      : undefined;

    const fg = obj.foreground && typeof obj.foreground === 'object'
      ? (obj.foreground as Record<string, unknown>)
      : null;

    const cwd =
      (fg && typeof fg.cwd === 'string' && fg.cwd) ||
      (typeof obj.cwd === 'string' && obj.cwd) ||
      undefined;

    // Not hc's own `screen`: that says how the screen was read, such as "exact".
    const screenPreview =
      (typeof obj.lastScreenPreview === 'string' && obj.lastScreenPreview) || undefined;

    const tool = (typeof obj.tool === 'string' && obj.tool) || undefined;

    const target = typeof obj.target === 'string' ? obj.target : undefined;
    const summary = typeof obj.summary === 'string' ? obj.summary : undefined;
    const rawOutcome = obj.outcome;
    const outcome =
      rawOutcome === 'ok' || rawOutcome === 'blocked' || rawOutcome === 'error'
        ? rawOutcome
        : undefined;

    return {
      terminalMatch,
      terminalState,
      cwd,
      screenPreview,
      tool,
      target,
      summary,
      outcome,
    };
  });
}
