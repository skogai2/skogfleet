import type { FleetState } from '../types/fleet';

export interface HookEventPayload {
  eventUid: string;
  crewMemberId: string;
  terminalId: string;
  terminalName: string;
  tool: string;
  target: string;
  summary: string;
  outcome: string;
  eventTimestamp: string;
}

export interface JournalEntryPayload {
  entryUid: string;
  crewMemberId: string;
  voyageDay: number;
  title: string;
  content: string;
  entryTimestamp: string;
}

async function authFetch(url: string, token: string, init?: RequestInit) {
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${response.status})`);
  }
  return response.json();
}

export async function fetchSavedFleet(token: string): Promise<FleetState | null> {
  const data = await authFetch('/api/fleet', token, { method: 'GET' });
  return (data.fleet as FleetState | null) ?? null;
}

export async function saveFleetSnapshot(token: string, fleet: FleetState): Promise<void> {
  await authFetch('/api/fleet', token, {
    method: 'PUT',
    body: JSON.stringify({ fleet }),
  });
}

export async function persistHookEvents(
  token: string,
  events: HookEventPayload[]
): Promise<void> {
  if (events.length === 0) return;
  await authFetch('/api/fleet/hook-events', token, {
    method: 'POST',
    body: JSON.stringify({ events }),
  });
}

export async function persistJournalEntry(
  token: string,
  entry: JournalEntryPayload
): Promise<void> {
  await authFetch('/api/fleet/journals', token, {
    method: 'POST',
    body: JSON.stringify(entry),
  });
}

export async function resetSavedFleet(token: string): Promise<void> {
  await authFetch('/api/fleet', token, { method: 'DELETE' });
}
