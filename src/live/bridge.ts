import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { open, readFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Request, Response } from 'express';
import { INITIAL_FLEET_STATE } from '../data/nelsonFleetData.ts';
import { foldRows, parseRows, type EventRow } from './rows.ts';
import { findSquadron, isAsleep, terminalState, type HcTerminal } from './terminals.ts';
import type { LiveFleet, LiveTerminal } from './types.ts';

const run = promisify(execFile);
const SEATS = INITIAL_FLEET_STATE.crew.map((member) => member.terminal.terminalName);
const INTERVAL_MS = 2000;
// Cloudflare drops a stream that is silent for 100 seconds.
const KEEPALIVE_MS = 30_000;
const TAIL_BYTES = 4 * 1024 * 1024;

export const isLoopback = (host: string): boolean =>
  ['127.0.0.1', 'localhost', '::1'].includes(host);

/** The git root, where skogai-events keeps the log; the folder itself outside git. */
function logRoot(cwd: string): string {
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, '.git'))) return dir;
    if (dir === path.dirname(dir)) return cwd;
  }
}

/** Where the skogai-events plugin is set to log, relative to the git root or absolute. */
async function logPath(): Promise<string> {
  const config = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  try {
    const settings = JSON.parse(await readFile(path.join(config, 'settings.json'), 'utf8'));
    const set = settings.pluginConfigs?.['skogai-events@skogai']?.options?.log_path;
    if (typeof set === 'string' && set) return set;
  } catch {
    // No settings file: the plugin's default applies.
  }
  return '.skogai/logs/event.jsonl';
}

const tails = new Map<string, { stamp: string; rows: EventRow[] }>();

async function tailRows(file: string): Promise<EventRow[]> {
  try {
    const { size, mtimeMs } = await stat(file);
    const stamp = `${size}-${mtimeMs}`;
    const cached = tails.get(file);
    if (cached?.stamp === stamp) return cached.rows;
    const length = Math.min(size, TAIL_BYTES);
    const handle = await open(file, 'r');
    try {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, size - length);
      const rows = parseRows(buffer.toString('utf8', 0, bytesRead));
      tails.set(file, { stamp, rows });
      return rows;
    } finally {
      await handle.close();
    }
  } catch {
    return []; // No log in this repo, such as for a Codex session.
  }
}

async function describe(terminal: HcTerminal, log: string): Promise<LiveTerminal> {
  const cwd = terminal.cwd ?? '';
  const root = logRoot(cwd || os.homedir());
  const rows = await tailRows(path.resolve(root, log));
  return {
    terminalId: terminal.address,
    terminalName: terminal.name ?? terminal.address,
    parentTerminalId: terminal.parent ?? '',
    cwd,
    state: terminalState(terminal),
    asleep: isAsleep(terminal),
    ...foldRows(rows, terminal.address, root),
  };
}

export async function readFleet(captainName: string): Promise<LiveFleet> {
  try {
    const { stdout } = await run('hc', ['ls', '--json'], { timeout: 5000, maxBuffer: 16 << 20 });
    const { captain, crew } = findSquadron(JSON.parse(stdout).terminals, captainName, SEATS);
    const log = await logPath();
    return {
      captainName,
      captain: captain && (await describe(captain, log)),
      crew: await Promise.all(crew.map((terminal) => describe(terminal, log))),
    };
  } catch {
    return { captainName, captain: null, crew: [], error: 'hc is not answering' };
  }
}

/**
 * Server-sent events: the live fleet now, then again each time it changes. Read-only.
 * It checks nobody: mount it behind `guardHost`.
 */
export function liveFleetStream(captainName: string) {
  const clients = new Set<Response>();
  let last = '';
  let timer: NodeJS.Timeout | undefined;

  const tick = async () => {
    const next = JSON.stringify(await readFleet(captainName));
    if (next !== last) {
      last = next;
      for (const client of clients) client.write(`data: ${next}\n\n`);
    }
    timer = clients.size > 0 ? setTimeout(tick, INTERVAL_MS) : undefined;
  };

  return (req: Request, res: Response) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    res.flushHeaders();
    clients.add(res);
    const keepalive = setInterval(() => res.write(': keepalive\n\n'), KEEPALIVE_MS);
    req.on('close', () => {
      clearInterval(keepalive);
      clients.delete(res);
    });
    if (timer) {
      if (last) res.write(`data: ${last}\n\n`);
    } else {
      last = '';
      timer = setTimeout(tick, 0);
    }
  };
}
