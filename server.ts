import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { accessConfig, guardHost } from './src/middleware/access.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  getFleetStateByUserId,
  listRecentHookEvents,
  recordHookEvents,
  recordJournalEntry,
  resetUserFleetData,
  upsertFleetState,
} from './src/db/fleetRepository.ts';
import type { FleetState } from './src/types/fleet.ts';
import { isLoopback, liveFleetStream } from './src/live/bridge.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
// This machine only, unless a host says otherwise: the live fleet has prompts and replies.
const HOST = process.env.HOST || '127.0.0.1';
// By name: hc gives a relaunched terminal a new address.
const CAPTAIN = process.env.FLEET_CAPTAIN || 'skogai-orchestrator';

function isValidFleetPayload(body: unknown): body is FleetState {
  if (!body || typeof body !== 'object') return false;
  const candidate = body as FleetState;
  return (
    typeof candidate.missionName === 'string' &&
    typeof candidate.captainTerminalId === 'string' &&
    typeof candidate.workspaceCwd === 'string' &&
    typeof candidate.voyageDay === 'number' &&
    typeof candidate.etaDays === 'number' &&
    Array.isArray(candidate.crew) &&
    candidate.crew.length > 0 &&
    candidate.crew.every(
      (member) =>
        Boolean(member) &&
        typeof member.id === 'string' &&
        Boolean(member.terminal) &&
        typeof member.terminal.terminalId === 'string' &&
        Array.isArray(member.hookEvents)
    )
  );
}

async function startServer() {
  const app = express();
  // A HOST beyond loopback is a choice to serve the network; it never gets the live fleet.
  if (isLoopback(HOST)) app.use(guardHost(accessConfig(process.env)));
  app.use(express.json({ limit: '2mb' }));

  if (isLoopback(HOST)) {
    app.get('/api/live', liveFleetStream(CAPTAIN));
  }

  // Authenticated Fleet State & Event APIs
  app.get('/api/fleet', requireAuth, async (req: AuthRequest, res) => {
    try {
      const fleet = await getFleetStateByUserId(req.dbUserId!);
      res.json({ fleet });
    } catch (error) {
      console.error('GET /api/fleet error:', error);
      res.status(500).json({ error: 'Unable to load fleet state.' });
    }
  });

  app.put('/api/fleet', requireAuth, async (req: AuthRequest, res) => {
    const payload = req.body?.fleet ?? req.body;
    if (!isValidFleetPayload(payload)) {
      res.status(400).json({ error: 'Invalid fleet state payload.' });
      return;
    }

    try {
      const saved = await upsertFleetState(req.dbUserId!, payload);
      res.json({ ok: true, updatedAt: saved?.updatedAt ?? new Date() });
    } catch (error) {
      console.error('PUT /api/fleet error:', error);
      res.status(500).json({ error: 'Unable to save fleet state.' });
    }
  });

  app.get('/api/fleet/hook-events', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rawLimit = Number(req.query.limit);
      const limit = Number.isFinite(rawLimit)
        ? Math.min(Math.max(Math.trunc(rawLimit), 1), 250)
        : 100;
      const events = await listRecentHookEvents(req.dbUserId!, limit);
      res.json({ events });
    } catch (error) {
      console.error('GET /api/fleet/hook-events error:', error);
      res.status(500).json({ error: 'Unable to load hook events.' });
    }
  });

  app.post('/api/fleet/hook-events', requireAuth, async (req: AuthRequest, res) => {
    const rawEvents = Array.isArray(req.body?.events) ? req.body.events : [];
    const validEvents = rawEvents.filter(
      (ev: unknown): ev is {
        eventUid: string;
        crewMemberId: string;
        terminalId: string;
        terminalName: string;
        tool: string;
        target: string;
        summary: string;
        outcome: string;
        eventTimestamp: string;
      } => {
        if (!ev || typeof ev !== 'object') return false;
        const e = ev as Record<string, unknown>;
        return (
          typeof e.eventUid === 'string' &&
          typeof e.crewMemberId === 'string' &&
          typeof e.terminalId === 'string' &&
          typeof e.terminalName === 'string' &&
          typeof e.tool === 'string' &&
          typeof e.target === 'string' &&
          typeof e.summary === 'string' &&
          typeof e.outcome === 'string' &&
          typeof e.eventTimestamp === 'string'
        );
      }
    );

    if (validEvents.length === 0) {
      res.status(400).json({ error: 'At least one valid hook event is required.' });
      return;
    }

    try {
      const inserted = await recordHookEvents(req.dbUserId!, validEvents);
      res.status(201).json({ ok: true, count: inserted.length });
    } catch (error) {
      console.error('POST /api/fleet/hook-events error:', error);
      res.status(500).json({ error: 'Unable to record hook events.' });
    }
  });

  app.post('/api/fleet/journals', requireAuth, async (req: AuthRequest, res) => {
    const body = req.body;
    if (
      !body ||
      typeof body.entryUid !== 'string' ||
      typeof body.crewMemberId !== 'string' ||
      typeof body.voyageDay !== 'number' ||
      typeof body.title !== 'string' ||
      typeof body.content !== 'string' ||
      typeof body.entryTimestamp !== 'string'
    ) {
      res.status(400).json({ error: 'Invalid journal entry payload.' });
      return;
    }

    try {
      const created = await recordJournalEntry(req.dbUserId!, {
        entryUid: body.entryUid,
        crewMemberId: body.crewMemberId,
        voyageDay: body.voyageDay,
        title: body.title,
        content: body.content,
        entryTimestamp: body.entryTimestamp,
      });
      res.status(201).json({ ok: true, id: created?.id });
    } catch (error) {
      console.error('POST /api/fleet/journals error:', error);
      res.status(500).json({ error: 'Unable to save journal entry.' });
    }
  });

  app.delete('/api/fleet', requireAuth, async (req: AuthRequest, res) => {
    try {
      await resetUserFleetData(req.dbUserId!);
      res.json({ ok: true });
    } catch (error) {
      console.error('DELETE /api/fleet error:', error);
      res.status(500).json({ error: 'Unable to reset fleet data.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Nelson Fleet server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
