/**
 * Writes one hc template per crew member, so `hc run --name rm-recce recce-marine "<task>"` works.
 *
 *   npm run crew:install            write them to ~/.config/herdr-core/templates
 *   npm run crew:check              exit 1 if an installed one is missing or out of date
 *   npm run crew:install -- <dir>   another folder
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { INITIAL_FLEET_STATE } from '../src/data/nelsonFleetData.ts';
import { crewTemplate, GENERATED } from '../src/utils/crewTemplate.ts';

const args = process.argv.slice(2);
const check = args.includes('--check');
const config = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
const dir = args.find((a) => !a.startsWith('--')) ?? path.join(config, 'herdr-core', 'templates');
const crewDir = path.join(import.meta.dirname, '..', 'crew');

const contract = fs.readFileSync(path.join(crewDir, '.CONTRACT.md'), 'utf8');
let bad = 0;
if (!check) fs.mkdirSync(dir, { recursive: true });

for (const { terminal } of INITIAL_FLEET_STATE.crew) {
  const name = `${terminal.templateName}.md`;
  const source = path.join(crewDir, name);
  if (!fs.existsSync(source)) {
    console.error(`no crew/${name}, so ${terminal.terminalName} gets no template`);
    continue;
  }
  const file = path.join(dir, name);
  const wanted = crewTemplate(fs.readFileSync(source, 'utf8'), contract, terminal);
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;

  if (current === wanted) continue;
  if (current !== null && !current.includes(`\n${GENERATED}/`)) {
    console.error(`${file}: not made by this script, left alone`);
    bad++;
  } else if (check) {
    console.error(`${file}: ${current === null ? 'missing' : 'out of date'}`);
    bad++;
  } else {
    fs.writeFileSync(file, wanted);
    console.log(`wrote ${file}`);
  }
}
process.exitCode = bad ? 1 : 0;
