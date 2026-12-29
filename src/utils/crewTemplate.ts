import type { AgentRuntime, FleetState, TerminalBinding } from '../types/fleet.ts';

/** What each runtime is started with. Codex needs `--no-daemon`, or its commands run outside hc. */
const COMMANDS: Record<AgentRuntime, string> = {
  claude: 'claude',
  // Without network access the sandbox also blocks hc's socket, and the crew cannot report back.
  codex:
    'codex --no-daemon --sandbox workspace-write -c sandbox_workspace_write.network_access=true --ask-for-approval on-request',
  // -ne: with extensions, Trail's starts a new pi for each of its hooks, and those start more.
  pi: 'pi -ne --provider openai-codex --model gpt-6.1-sol --thinking medium',
  custom: '<your command>',
};

/** Marks a template this repo wrote, so the installer never replaces a hand-written one. */
export const GENERATED = 'generated_from: skogfleet';

/** The hc template for one crew member, made from their `crew/<templateName>.md`. */
export function crewTemplate(
  source: string,
  contract: string,
  seat: Pick<TerminalBinding, 'templateName' | 'terminalName' | 'agentRuntime'>
): string {
  const parts = source.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  const quoted = parts?.[1].match(/^description: (".*")$/m)?.[1];
  if (!parts || !quoted) throw new Error(`crew/${seat.templateName}.md: no quoted description`);
  // The dashboard finds a crew member by terminal name, so whoever launches one has to see it.
  // hc prints the line as it stands, so it takes no YAML quotes.
  const description = `Launch with --name ${seat.terminalName}. ${JSON.parse(quoted)}`;

  return `---
type: template
name: ${seat.templateName}
description: ${description}
command: ${COMMANDS[seat.agentRuntime]}
${GENERATED}/crew/${seat.templateName}.md
---

${parts[2].trim()}

${contract.trim()}
`;
}

/** Names the first fleets were saved with; `reviewer` was somebody else's template. */
const RENAMED: Record<string, string> = {
  'petra-vaas/reviewer': 'red-cell-navigator',
  'james-okorie/warfare-officer': 'principal-warfare-officer',
  'patrick-fen/marine-engineer': 'marine-engineering-officer',
  'carys-beynon/weapons-engineer': 'weapons-engineering-officer',
};

/** The demo folder the first fleets were saved with. It never existed, nor did its subfolders. */
const isDemoFolder = (cwd: string) => /^\/workspace\/nelson-fleet(\/|$)/.test(cwd);
const FOLDER = '~/dev/fleet';

/** The captain the first fleets were saved with. No terminal answers to it. */
const DEMO_CAPTAIN = 't0';
const CAPTAIN = 'skogai-orchestrator';
const liveCaptain = (terminal: string) => (terminal === DEMO_CAPTAIN ? CAPTAIN : terminal);

/** A saved fleet with the captain, template names and folders that work today. */
export function updateSavedFleet(fleet: FleetState): FleetState {
  return {
    ...fleet,
    captainTerminalId: liveCaptain(fleet.captainTerminalId),
    workspaceCwd: isDemoFolder(fleet.workspaceCwd) ? FOLDER : fleet.workspaceCwd,
    crew: fleet.crew.map((member) => {
      const { templateName, cwd, parentTerminalId } = member.terminal;
      return {
        ...member,
        terminal: {
          ...member.terminal,
          templateName: RENAMED[`${member.id}/${templateName}`] ?? templateName,
          cwd: isDemoFolder(cwd) ? FOLDER : cwd,
          parentTerminalId: liveCaptain(parentTerminalId),
        },
      };
    }),
  };
}
