# skogai-fleet

a remake of a older "nelson" claude code-plugin with focus on making each crew member into an agent with a specialized prompt, tooling, state and personality. 

## routes

- @SKILL.md the old skill for the nelson plugin 
- @PERSONAS.md a example of how personas could work in the new setup
- @personas-index.md a example of how a index could be presented when setting up the squadron

## launching the crew

`npm run crew:install` turns each `crew/<name>.md` plus `crew/.CONTRACT.md` into an hc template in `~/.config/herdr-core/templates`. Edit the crew files, never the templates, then run it again; `npm run crew:check` says if they differ.

```sh
hc run --bg --name rm-recce --cwd <folder> recce-marine "<task, and who to report to>"
```

- in the hub, `skogai herdr crew on` opens a sleeping pane with each crew member's name in the `fleet` space (`crew off` closes them, `up rm-recce` opens one). wake one with enter there, or with `hc send rm-recce "<task>"`; `hc run` with that name is refused. the panes are listed in the hub's `config/commands/herdr/panes.json`.
- keep the terminal name from the template's description: the dashboard finds a crew member by it.
- in the dashboard, a crew member's terminal tab has "Launch from Claude Code" while a captain is live on this machine and they are not up. it is a `claude-cli://` link: press enter in the terminal it opens to start them.
- if that link opens a browser or nothing on linux: outside gnome and kde, `xdg-open` cannot read the quoted program path in claude's `claude-code-url-handler.desktop`. use the copy button instead, or remove the quotes.
- the runtime (claude, codex, pi) is the seat's `agentRuntime` in `src/data/nelsonFleetData.ts`.
- a folder the runtime has not been told to trust stops the launch at a dialog, and the task is not sent. codex does the same for new hooks, but hc still says the task was sent, so read its screen.
- codex crew run with network access, because the sandbox otherwise blocks `hc` and they cannot report. `hc` can start programs outside the sandbox, so do not count on it to contain them; the plan is to run the crew as separate users.
- kronsch has no crew file yet, so no template.

## serving it on a public name

`npm run build`, then `NODE_ENV=production npm start` with `HOST` left on loopback and a cloudflare tunnel in front. the server refuses every hostname except this machine's own and `FLEET_PUBLIC_HOST`.

- `FLEET_PUBLIC_HOST` needs `FLEET_ACCESS_TEAM`, `FLEET_ACCESS_AUD` and `FLEET_ACCESS_ALLOW` (emails, comma-separated), or the server does not start. see `src/middleware/access.ts`.
- the page then shows the live fleet, prompts and replies included, to those people.
- skogix's copy is `skogfleet.service`, documented in `skogai/podman` under `skogfleet/`.

## the old workflow to be replaced and/or updated

1. **sailing orders**: outcome, metric, deadline, constraints, out-of-scope, stop criteria.
2. **the estimate**: weigh options before committing.
3. **battle plan**: split work into tasks with owners, dependencies, file ownership, ship manifests.
4. **form the squadron**: pick mode (`single-session` / `subagents` / `agent-team`), size it (default 1 admiral + 3–6 captains, cap of 10 squadron-level agents), name ships by task weight.
5. **get permission to sail**: approval gate before execution.
6. **quarterdeck rhythm**: checkpoints, blockers, budget.
7. **action stations**: risk-tiered verification before anything is marked complete.
8. **stand down**: captain's log with decisions, artifacts, evidence, follow-ups.

cross-cutting sections: standing orders (17 named situations, e.g. `becalmed-fleet`, `split-keel`, `press-ganged-navigator`), damage control (circuit breakers, rollback, session resumption, scuttle-and-reform), and admiralty doctrine.

