import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { fleetStates, journalEntries, terminalHookEvents } from './schema.ts';
import type { FleetState } from '../types/fleet.ts';

export async function getFleetStateByUserId(userId: number): Promise<FleetState | null> {
  try {
    const rows = await db
      .select({ statePayload: fleetStates.statePayload })
      .from(fleetStates)
      .where(eq(fleetStates.userId, userId))
      .limit(1);

    return rows[0]?.statePayload ?? null;
  } catch (error) {
    console.error('Failed to fetch fleet state:', error);
    throw new Error('Unable to load fleet state.', { cause: error });
  }
}

export async function upsertFleetState(userId: number, state: FleetState) {
  try {
    const rows = await db
      .insert(fleetStates)
      .values({
        userId,
        missionName: state.missionName,
        shipStatus: state.shipStatus,
        captainTerminalId: state.captainTerminalId,
        workspaceCwd: state.workspaceCwd,
        voyageDay: state.voyageDay,
        etaDays: state.etaDays,
        statePayload: state,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: fleetStates.userId,
        set: {
          missionName: state.missionName,
          shipStatus: state.shipStatus,
          captainTerminalId: state.captainTerminalId,
          workspaceCwd: state.workspaceCwd,
          voyageDay: state.voyageDay,
          etaDays: state.etaDays,
          statePayload: state,
          updatedAt: new Date(),
        },
      })
      .returning({ updatedAt: fleetStates.updatedAt });

    return rows[0];
  } catch (error) {
    console.error('Failed to persist fleet state:', error);
    throw new Error('Unable to save fleet state.', { cause: error });
  }
}

export async function recordHookEvents(
  userId: number,
  events: Array<{
    eventUid: string;
    crewMemberId: string;
    terminalId: string;
    terminalName: string;
    tool: string;
    target: string;
    summary: string;
    outcome: string;
    eventTimestamp: string;
  }>
) {
  if (events.length === 0) return [];
  try {
    return await db
      .insert(terminalHookEvents)
      .values(
        events.map((ev) => ({
          userId,
          eventUid: ev.eventUid,
          crewMemberId: ev.crewMemberId,
          terminalId: ev.terminalId,
          terminalName: ev.terminalName,
          tool: ev.tool,
          target: ev.target,
          summary: ev.summary,
          outcome: ev.outcome,
          eventTimestamp: ev.eventTimestamp,
        }))
      )
      .returning();
  } catch (error) {
    console.error('Failed to record terminal hook events:', error);
    throw new Error('Unable to save terminal hook events.', { cause: error });
  }
}

export async function listRecentHookEvents(userId: number, limit = 100) {
  try {
    return await db
      .select()
      .from(terminalHookEvents)
      .where(eq(terminalHookEvents.userId, userId))
      .orderBy(desc(terminalHookEvents.createdAt))
      .limit(limit);
  } catch (error) {
    console.error('Failed to list terminal hook events:', error);
    throw new Error('Unable to load terminal hook events.', { cause: error });
  }
}

export async function recordJournalEntry(
  userId: number,
  entry: {
    entryUid: string;
    crewMemberId: string;
    voyageDay: number;
    title: string;
    content: string;
    entryTimestamp: string;
  }
) {
  try {
    const rows = await db
      .insert(journalEntries)
      .values({
        userId,
        entryUid: entry.entryUid,
        crewMemberId: entry.crewMemberId,
        voyageDay: entry.voyageDay,
        title: entry.title,
        content: entry.content,
        entryTimestamp: entry.entryTimestamp,
      })
      .returning();

    return rows[0];
  } catch (error) {
    console.error('Failed to record journal entry:', error);
    throw new Error('Unable to save journal entry.', { cause: error });
  }
}

export async function resetUserFleetData(userId: number) {
  try {
    await db.delete(terminalHookEvents).where(eq(terminalHookEvents.userId, userId));
    await db.delete(journalEntries).where(eq(journalEntries.userId, userId));
    await db.delete(fleetStates).where(eq(fleetStates.userId, userId));
  } catch (error) {
    console.error('Failed to reset user fleet data:', error);
    throw new Error('Unable to reset fleet data.', { cause: error });
  }
}
