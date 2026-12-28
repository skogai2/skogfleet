import type { TerminalBinding } from '../types/fleet';
import { crewTemplate } from '../utils/crewTemplate';
import contract from '../../crew/.CONTRACT.md?raw';

const files = import.meta.glob<string>('../../crew/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** The template as `npm run crew:install` writes it. */
export function crewTemplateFor(terminal: TerminalBinding): string {
  const source = files[`../../crew/${terminal.templateName}.md`];
  return source
    ? crewTemplate(source, contract, terminal)
    : `There is no crew/${terminal.templateName}.md, so this template is not made here.`;
}
