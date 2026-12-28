import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { INITIAL_FLEET_STATE } from '../data/nelsonFleetData.ts';
import { buildClaudeLink, buildHcRunCommand } from './hcCommands.ts';
import { updateSavedFleet } from './crewTemplate.ts';

const script = path.resolve('scripts/crew-templates.ts');
const run = (...args: string[]) =>
  spawnSync(process.execPath, ['--import', 'tsx', script, ...args], { encoding: 'utf8' });

const files = fs.readdirSync('crew').filter((f) => !f.startsWith('.')).sort();

test('every crew file has exactly one seat', () => {
  const seats = INITIAL_FLEET_STATE.crew.map((m) => `${m.terminal.templateName}.md`);
  assert.deepEqual(seats.filter((s) => files.includes(s)).sort(), files);
});

test('install writes them all, check notices drift, hand-written ones are kept', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crew-'));
  try {
    assert.equal(run('--check', dir).status, 1);
    assert.equal(run(dir).status, 0);
    assert.deepEqual(fs.readdirSync(dir).sort(), files);
    assert.equal(run('--check', dir).status, 0);

    const recce = path.join(dir, 'recce-marine.md');
    const text = fs.readFileSync(recce, 'utf8');
    assert.match(text, /^command: claude$/m);
    assert.match(text, /^description: Launch with --name rm-recce\. Recce Marine — "Gone/m);
    assert.match(text, /He does not fix what he finds\.[\s\S]*## Task contract/);

    fs.appendFileSync(recce, 'drift');
    assert.equal(run('--check', dir).status, 1);

    fs.writeFileSync(recce, 'mine');
    assert.equal(run(dir).status, 1);
    assert.equal(fs.readFileSync(recce, 'utf8'), 'mine');
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test('a saved fleet gets the new template names and folder, and keeps its own', () => {
  const vaas = INITIAL_FLEET_STATE.crew.find((m) => m.id === 'petra-vaas')!;
  const old = {
    ...INITIAL_FLEET_STATE,
    crew: [
      { ...vaas, terminal: { ...vaas.terminal, templateName: 'reviewer', cwd: '/workspace/nelson-fleet/src' } },
      { ...vaas, id: 'sapper', terminal: { ...vaas.terminal, templateName: 'reviewer', cwd: '/repo' } },
    ],
  };
  assert.deepEqual(
    updateSavedFleet(old).crew.map((m) => [m.terminal.templateName, m.terminal.cwd]),
    [['red-cell-navigator', '~/dev/fleet'], ['reviewer', '/repo']]
  );
});

test('a saved fleet stops reporting to the demo captain, and keeps a captain of its own', () => {
  const [vane, holt] = INITIAL_FLEET_STATE.crew;
  const old = {
    ...INITIAL_FLEET_STATE,
    captainTerminalId: 't0',
    crew: [{ ...vane, terminal: { ...vane.terminal, parentTerminalId: 't0' } }, holt],
  };
  const updated = updateSavedFleet(old);
  assert.equal(updated.captainTerminalId, 'skogai-orchestrator');
  assert.deepEqual(updated.crew.map((m) => m.terminal.parentTerminalId), ['skogai-orchestrator', 't1']);
  assert.equal(updateSavedFleet({ ...old, captainTerminalId: 'mine' }).captainTerminalId, 'mine');
});

test('the launch link carries the whole command, whatever the task says', () => {
  const recce = INITIAL_FLEET_STATE.crew.find((m) => m.id === 'recce-marine')!;
  const command = buildHcRunCommand(recce, 'cap', 'Is 100% & "#5" done?\nIt\'s urgent');
  assert.match(command, /^hc run --bg --name rm-recce --parent cap --cwd \S+\/dev\/fleet recce-marine '/);
  const link = new URL(buildClaudeLink(command, '/home/me/my repo')!);
  assert.equal(link.searchParams.get('cwd'), '/home/me/my repo');
  assert.ok(link.searchParams.get('q')!.endsWith(command));
  assert.equal(buildClaudeLink('x'.repeat(5000), '/'), undefined);
});
