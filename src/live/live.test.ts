import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { INITIAL_FLEET_STATE } from '../data/nelsonFleetData.ts';
import { buildHcRunCommand, buildHcSendCommand, parseExternalHcJson } from '../utils/hcCommands.ts';
import { overlayLive } from './overlay.ts';
import { foldRows, parseRows } from './rows.ts';
import { findSquadron, isAsleep, terminalState } from './terminals.ts';
import type { LiveFleet } from './types.ts';

const row = (event: string, input: object, terminal = 't2') =>
  JSON.stringify({ ts: '2026-12-28T18:00:00.000Z', event, terminal, input });

test('a tail with cut lines still parses', () => {
  assert.equal(parseRows(`"cut"}\n${row('Stop', {})}\n{"ts":"20`).length, 1);
});

test('rows fold into one terminal, without commands or tool output', () => {
  const rows = parseRows(
    [
      row('UserPromptSubmit', { prompt_id: 'p', prompt: 'Scout the reef\nquietly' }),
      row('PostToolUse', {
        tool_name: 'Bash',
        tool_input: { command: 'curl -H "Bearer SECRET"', description: 'Fetch the chart' },
        tool_response: 'SECRET',
      }),
      row('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'hc send captain done' } }),
      row('PostToolUseFailure', { tool_name: 'Read', tool_input: { file_path: '/repo/src/a.ts' } }),
      row('PostToolUse', { tool_name: 'Read', tool_input: {} }, 't9'),
      row('Stop', { prompt_id: 'p', agent_id: 'sub', last_assistant_message: 'not the turn' }),
      row('Stop', { prompt_id: 'p', last_assistant_message: 'All clear' }),
    ].join('\n')
  );
  const { events, journals } = foldRows(rows, 't2', '/repo');
  assert.deepEqual(
    events.map((e) => [e.tool, e.target, e.summary, e.outcome]),
    [
      ['Read', 'src/a.ts', '', 'error'],
      ['hc send', '', '', 'ok'],
      ['Bash', '', 'Fetch the chart', 'ok'],
    ]
  );
  assert.deepEqual(journals.map((j) => [j.title, j.content]), [['Scout the reef', 'All clear']]);
  assert.doesNotMatch(JSON.stringify({ events, journals }), /SECRET/);
});

test('the squadron is everything below the captain, found by name', () => {
  const terminals = [
    { address: 't3', name: 'deep', parent: 't2' },
    { address: 't1', name: 'cap' },
    { address: 't2', name: 'xo', parent: 't1' },
    { address: 't4', name: 'stranger' },
  ];
  assert.deepEqual(findSquadron(terminals, 'cap').crew.map((t) => t.name), ['xo', 'deep']);
  assert.deepEqual(
    findSquadron(terminals, 'cap', ['stranger', 'xo']).crew.map((t) => t.name).sort(),
    ['deep', 'stranger', 'xo']
  );
  assert.deepEqual(findSquadron(terminals, 'gone'), { captain: null, crew: [] });
});

test('a live terminal without an agent is offline', () => {
  assert.equal(terminalState({ address: 't1', state: 'live' }), 'offline');
  assert.equal(terminalState({ address: 't1', state: 'live', status: 'done' }), 'done');
  assert.equal(terminalState({ address: 't1', state: 'finished', status: 'done' }), 'offline');
});

test('a sleeping pane is told apart from a bare shell and is woken by a message', () => {
  assert.ok(isAsleep({ address: 't1', state: 'live', agent: 'asleep' }));
  assert.ok(!isAsleep({ address: 't1', state: 'live', agent: 'zsh' }));
  assert.ok(!isAsleep({ address: 't1', state: 'live', agent: 'claude-code', status: 'idle' }));
  const member = INITIAL_FLEET_STATE.crew[0];
  const asleep = { ...member, terminal: { ...member.terminal, asleep: true } };
  assert.match(buildHcRunCommand(asleep, 'cap', 'go'), /^hc send admiral-vane 'go\. Report .* hc send cap /);
  assert.match(buildHcRunCommand(member, 'cap', 'go'), /^hc run /);
});

test('live data shows on top of the fleet and leaves the saved one alone', () => {
  const before = JSON.stringify(INITIAL_FLEET_STATE);
  const live: LiveFleet = {
    captainName: 'cap',
    captain: null,
    crew: [{
      terminalId: 't77', terminalName: 'rm-recce', parentTerminalId: 't1', cwd: '/repo',
      state: 'working', asleep: false, events: [],
      journals: [{ id: 'j', title: 'T', content: 'C', timestamp: '18:00' }],
    }],
  };
  const { crew } = overlayLive(INITIAL_FLEET_STATE, live);
  const recce = crew.find((c) => c.terminal.terminalName === 'rm-recce')!;
  assert.equal(recce.terminal.terminalState, 'working');
  assert.equal(recce.journals[0].title, 'T');
  assert.ok(crew.every((c) => c === recce || c.terminal.terminalState === 'offline'));
  assert.equal(JSON.stringify(INITIAL_FLEET_STATE), before);
  assert.equal(overlayLive(INITIAL_FLEET_STATE, { ...live, error: 'x' }), INITIAL_FLEET_STATE);
});

test('pasted hc json: ls wraps a list, get has a status object', () => {
  const [ls] = parseExternalHcJson('{"terminals":[{"name":"a","status":"done"}]}');
  assert.deepEqual([ls.terminalMatch, ls.terminalState], ['a', 'done']);
  const [get] = parseExternalHcJson('{"name":"a","status":{"state":"blocked"},"screen":"exact"}');
  assert.deepEqual([get.terminalState, get.screenPreview], ['blocked', undefined]);
  assert.equal(parseExternalHcJson('{"name":"a","tool":"mcp__x"}')[0].tool, 'mcp__x');
});

test('a copied hc send reaches the shell as plain text', () => {
  const message = `it's $HOME and \`id\` "quoted" \\n`;
  const command = buildHcSendCommand(INITIAL_FLEET_STATE.crew[0], message);
  const out = execFileSync('sh', ['-c', command.replace('hc send', 'printf %s%s')]);
  assert.equal(out.toString(), INITIAL_FLEET_STATE.crew[0].terminal.terminalName + message);
});
