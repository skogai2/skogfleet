import React, { useEffect, useMemo, useRef, useState } from 'react';
import { INITIAL_FLEET_STATE } from './data/nelsonFleetData';
import {
  CrewStatus,
  FleetState,
  FleetTool,
  HookToolName,
  InspectorTab,
  MissionObjective,
  NavSection,
  TerminalBinding,
} from './types/fleet';
import { parseExternalHcJson } from './utils/hcCommands';
import { updateSavedFleet } from './utils/crewTemplate';
import { useAuth } from './context/AuthContext';
import { overlayLive } from './live/overlay';
import { useLiveFleet } from './live/useLiveFleet';
import {
  fetchSavedFleet,
  persistHookEvents,
  persistJournalEntry,
  resetSavedFleet,
  saveFleetSnapshot,
  type HookEventPayload,
} from './lib/fleetApi';
import { TopMasthead } from './components/TopMasthead';
import { SidebarNav } from './components/SidebarNav';
import { CrewQuartersView } from './components/CrewQuartersView';
import { OfficerInspector } from './components/OfficerInspector';
import { MissionDeckView } from './components/MissionDeckView';
import { LogsJournalsView } from './components/LogsJournalsView';
import { ToolsGearView } from './components/ToolsGearView';
import { PromptsLibraryView } from './components/PromptsLibraryView';
import { ReportsView } from './components/ReportsView';
import { ShipSystemsView } from './components/ShipSystemsView';
import { MapChartsView } from './components/MapChartsView';
import { SettingsView } from './components/SettingsView';

const STORAGE_KEY = 'nelson.fleet.state.v2';
const THEME_KEY = 'nelson.fleet.dark.v1';

function isValidFleetState(candidate: unknown): candidate is FleetState {
  if (!candidate || typeof candidate !== 'object') return false;
  const parsed = candidate as FleetState;
  return (
    typeof parsed.captainTerminalId === 'string' &&
    typeof parsed.workspaceCwd === 'string' &&
    Array.isArray(parsed.crew) &&
    parsed.crew.length === INITIAL_FLEET_STATE.crew.length &&
    parsed.crew.every(
      (c) =>
        Boolean(c.terminal) &&
        typeof c.terminal.terminalId === 'string' &&
        Array.isArray(c.hookEvents) &&
        typeof c.rankTitle === 'string'
    )
  );
}

function loadInitialFleetState(): FleetState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (isValidFleetState(parsed)) {
        return updateSavedFleet(parsed);
      }
    }
  } catch {
    // Ignore invalid storage payload
  }
  return INITIAL_FLEET_STATE;
}

export const App: React.FC = () => {
  const { user, loading: authLoading, authError, signInWithGoogle, signOut, getIdToken } = useAuth();
  const [fleet, setFleet] = useState<FleetState>(loadInitialFleetState);
  const [activeSection, setActiveSection] = useState<NavSection>('crew-quarters');
  const [selectedCrewId, setSelectedCrewId] = useState<string>('sophie-marlowe');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === '1';
    } catch {
      return false;
    }
  });

  // Track hydration so we never overwrite saved server state with stale local defaults on sign-in
  const hydratedUidRef = useRef<string | null>(null);
  const fleetRef = useRef<FleetState>(fleet);
  fleetRef.current = fleet;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(fleet));
    } catch {
      // Ignore quota errors
    }
  }, [fleet]);

  // Hydrate fleet state when an officer signs in
  useEffect(() => {
    if (!user) {
      hydratedUidRef.current = null;
      return;
    }
    if (hydratedUidRef.current === user.uid) return;

    let cancelled = false;
    const syncOnSignIn = async () => {
      const token = await getIdToken();
      if (!token || cancelled) return;
      try {
        const remote = await fetchSavedFleet(token);
        if (cancelled) return;
        if (remote && isValidFleetState(remote)) {
          setFleet(updateSavedFleet(remote));
        } else {
          await saveFleetSnapshot(token, fleetRef.current);
        }
        hydratedUidRef.current = user.uid;
      } catch (error) {
        console.error('Failed to hydrate fleet session:', error);
      }
    };

    void syncOnSignIn();
    return () => {
      cancelled = true;
    };
  }, [user, getIdToken]);

  // Debounced persistence to authenticated backend when signed in
  useEffect(() => {
    if (!user || hydratedUidRef.current !== user.uid) return;

    const timer = window.setTimeout(async () => {
      const token = await getIdToken();
      if (!token) return;
      try {
        await saveFleetSnapshot(token, fleet);
      } catch (error) {
        console.error('Failed to persist fleet snapshot:', error);
      }
    }, 600);

    return () => window.clearTimeout(timer);
  }, [fleet, user, getIdToken]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(THEME_KEY, darkMode ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, [darkMode]);

  // Only for showing: `fleet` is what gets saved, and it never has live data in it.
  const live = useLiveFleet();
  const shown = useMemo(() => overlayLive(fleet, live), [fleet, live]);
  const aboard = shown.crew.filter((c) => live?.crew.some((t) => t.terminalName === c.terminal.terminalName));
  const liveStatus = !live
    ? { text: 'Demo data', title: 'No live hc bridge here' }
    : live.error
      ? { text: 'hc not answering', title: 'Showing demo data' }
      : !live.captain
        ? { text: 'No captain', title: `No terminal named ${live.captainName}` }
        : {
            text: `Live · captain ${live.captain.state} · ${aboard.length} aboard`,
            title: `${live.captainName} is ${live.captain.terminalId}, with ${live.crew.length} terminals under it`,
          };

  const selectedMember = useMemo(() => {
    return shown.crew.find((c) => c.id === selectedCrewId) || shown.crew[0];
  }, [shown.crew, selectedCrewId]);

  const totalJournals = useMemo(
    () => shown.crew.reduce((acc, c) => acc + c.journals.length, 0),
    [shown.crew]
  );

  const openObjectivesCount = useMemo(
    () => fleet.objectives.filter((o) => !o.completed).length,
    [fleet.objectives]
  );

  const handleSelectCrew = (id: string, tab: InspectorTab = 'overview') => {
    setSelectedCrewId(id);
    setInspectorTab(tab);
    setMobileInspectorOpen(true);
  };

  const handleJumpToOfficer = (id: string, tab: InspectorTab = 'overview') => {
    setSelectedCrewId(id);
    setInspectorTab(tab);
    setActiveSection('crew-quarters');
    setMobileInspectorOpen(true);
  };

  const handleUpdateStatus = (memberId: string, status: CrewStatus) => {
    setFleet((prev) => ({
      ...prev,
      crew: prev.crew.map((m) => (m.id === memberId ? { ...m, status } : m)),
    }));
  };

  const handleUpdateTask = (memberId: string, currentTask: string) => {
    setFleet((prev) => ({
      ...prev,
      crew: prev.crew.map((m) => (m.id === memberId ? { ...m, currentTask } : m)),
    }));
  };

  const handleUpdateTerminal = (memberId: string, patch: Partial<TerminalBinding>) => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    setFleet((prev) => ({
      ...prev,
      crew: prev.crew.map((m) =>
        m.id === memberId
          ? {
              ...m,
              terminal: {
                ...m.terminal,
                ...patch,
                lastActivityAt: `${hh}:${mm}`,
              },
            }
          : m
      ),
    }));
  };

  const handleAddHookEvent = (
    memberId: string,
    tool: HookToolName,
    target: string,
    summary: string,
    outcome: 'ok' | 'blocked' | 'error'
  ) => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ts = `${hh}:${mm}`;
    const eventUid = `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const member = fleetRef.current.crew.find((m) => m.id === memberId);

    setFleet((prev) => ({
      ...prev,
      crew: prev.crew.map((m) =>
        m.id === memberId
          ? {
              ...m,
              terminal: {
                ...m.terminal,
                lastActivityAt: ts,
              },
              hookEvents: [
                {
                  id: eventUid,
                  timestamp: ts,
                  tool,
                  target,
                  summary,
                  outcome,
                },
                ...m.hookEvents,
              ],
            }
          : m
      ),
    }));

    if (user && member) {
      void getIdToken().then((token) => {
        if (!token) return;
        return persistHookEvents(token, [
          {
            eventUid,
            crewMemberId: member.id,
            terminalId: member.terminal.terminalId,
            terminalName: member.terminal.terminalName,
            tool,
            target,
            summary,
            outcome,
            eventTimestamp: ts,
          },
        ]).catch((err) => console.error('Failed to save hook event:', err));
      });
    }
  };

  const handleUpdateCaptainConfig = (captainTerminalId: string, workspaceCwd: string) => {
    setFleet((prev) => ({
      ...prev,
      captainTerminalId,
      workspaceCwd,
    }));
  };

  const handleIngestHcJson = (rawJson: string): { updatedTerminals: number; appendedEvents: number } => {
    const records = parseExternalHcJson(rawJson);
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ts = `${hh}:${mm}`;

    let updatedTerminals = 0;
    let appendedEvents = 0;
    const eventsToPersist: HookEventPayload[] = [];

    const nextCrew = fleetRef.current.crew.map((member) => {
      const matches = records.filter(
        (r) =>
          r.terminalMatch &&
          (r.terminalMatch === member.terminal.terminalId ||
            r.terminalMatch === member.terminal.terminalName ||
            r.terminalMatch === member.id)
      );
      if (matches.length === 0) return member;

      updatedTerminals += 1;
      const nextTerminal = { ...member.terminal, lastActivityAt: ts };
      const newEvents = [...member.hookEvents];

      for (const rec of matches) {
        if (rec.terminalState) nextTerminal.terminalState = rec.terminalState;
        if (rec.cwd) nextTerminal.cwd = rec.cwd;
        if (rec.screenPreview) nextTerminal.lastScreenPreview = rec.screenPreview;

        if (rec.tool || rec.summary) {
          appendedEvents += 1;
          const eventUid = `ev-ing-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const tool = rec.tool || 'hc read';
          const target = rec.target || nextTerminal.cwd;
          const summary = rec.summary || 'Synced via hc JSON ingest';
          const outcome = rec.outcome || 'ok';

          newEvents.unshift({
            id: eventUid,
            timestamp: ts,
            tool,
            target,
            summary,
            outcome,
          });

          eventsToPersist.push({
            eventUid,
            crewMemberId: member.id,
            terminalId: nextTerminal.terminalId,
            terminalName: nextTerminal.terminalName,
            tool,
            target,
            summary,
            outcome,
            eventTimestamp: ts,
          });
        }
      }

      return {
        ...member,
        terminal: nextTerminal,
        hookEvents: newEvents,
      };
    });

    setFleet((prev) => ({
      ...prev,
      crew: nextCrew,
    }));

    if (user && eventsToPersist.length > 0) {
      void getIdToken().then((token) => {
        if (!token) return;
        return persistHookEvents(token, eventsToPersist).catch((err) =>
          console.error('Failed to persist ingested hook events:', err)
        );
      });
    }

    return { updatedTerminals, appendedEvents };
  };

  const handleToggleNote = (memberId: string, noteId: string) => {
    setFleet((prev) => ({
      ...prev,
      crew: prev.crew.map((m) =>
        m.id === memberId
          ? {
              ...m,
              pinnedNotes: m.pinnedNotes.map((n) =>
                n.id === noteId ? { ...n, done: !n.done } : n
              ),
            }
          : m
      ),
    }));
  };

  const handleAddNote = (memberId: string, text: string) => {
    setFleet((prev) => ({
      ...prev,
      crew: prev.crew.map((m) =>
        m.id === memberId
          ? {
              ...m,
              pinnedNotes: [
                ...m.pinnedNotes,
                { id: `note-${Date.now()}`, text, done: false },
              ],
            }
          : m
      ),
    }));
  };

  const handleDeleteNote = (memberId: string, noteId: string) => {
    setFleet((prev) => ({
      ...prev,
      crew: prev.crew.map((m) =>
        m.id === memberId
          ? { ...m, pinnedNotes: m.pinnedNotes.filter((n) => n.id !== noteId) }
          : m
      ),
    }));
  };

  const handleAddJournal = (memberId: string, title: string, content: string) => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const entryUid = `j-${Date.now()}`;
    const currentDay = fleetRef.current.voyageDay;
    const entryTimestamp = `Day ${currentDay} · ${hh}:${mm}`;

    setFleet((prev) => ({
      ...prev,
      crew: prev.crew.map((m) =>
        m.id === memberId
          ? {
              ...m,
              journals: [
                {
                  id: entryUid,
                  day: prev.voyageDay,
                  title,
                  content,
                  timestamp: entryTimestamp,
                },
                ...m.journals,
              ],
            }
          : m
      ),
    }));

    if (user) {
      void getIdToken().then((token) => {
        if (!token) return;
        return persistJournalEntry(token, {
          entryUid,
          crewMemberId: memberId,
          voyageDay: currentDay,
          title,
          content,
          entryTimestamp,
        }).catch((err) => console.error('Failed to persist journal entry:', err));
      });
    }
  };

  const handleCycleToolStatus = (memberId: string, toolId: string) => {
    const order: FleetTool['status'][] = ['Online', 'Calibrating', 'Maintenance'];
    setFleet((prev) => ({
      ...prev,
      crew: prev.crew.map((m) =>
        m.id === memberId
          ? {
              ...m,
              tools: m.tools.map((t) => {
                if (t.id !== toolId) return t;
                const next = order[(order.indexOf(t.status) + 1) % order.length];
                return { ...t, status: next };
              }),
            }
          : m
      ),
    }));
  };

  const handleToggleReadinessCheck = (memberId: string, checkId: string) => {
    setFleet((prev) => ({
      ...prev,
      crew: prev.crew.map((m) =>
        m.id === memberId
          ? {
              ...m,
              readinessChecks: m.readinessChecks.map((r) =>
                r.id === checkId ? { ...r, passed: !r.passed } : r
              ),
            }
          : m
      ),
    }));
  };

  const handleAddPrompt = (
    memberId: string,
    title: string,
    summary: string,
    template: string
  ) => {
    setFleet((prev) => ({
      ...prev,
      crew: prev.crew.map((m) =>
        m.id === memberId
          ? {
              ...m,
              prompts: [
                ...m.prompts,
                { id: `pr-${Date.now()}`, title, summary, template },
              ],
            }
          : m
      ),
    }));
  };

  const handleToggleObjective = (id: string) => {
    setFleet((prev) => ({
      ...prev,
      objectives: prev.objectives.map((o) =>
        o.id === id ? { ...o, completed: !o.completed } : o
      ),
    }));
  };

  const handleAddObjective = (
    title: string,
    sector: string,
    assigneeId: string,
    priority: MissionObjective['priority']
  ) => {
    setFleet((prev) => ({
      ...prev,
      objectives: [
        {
          id: `obj-${Date.now()}`,
          title,
          sector,
          assigneeId,
          priority,
          completed: false,
          dueDay: prev.voyageDay + 1,
        },
        ...prev.objectives,
      ],
    }));
  };

  const handleUpdateShipStatus = (shipStatus: FleetState['shipStatus']) => {
    setFleet((prev) => ({ ...prev, shipStatus }));
  };

  const handleAdvanceDay = () => {
    setFleet((prev) => ({
      ...prev,
      voyageDay: prev.voyageDay + 1,
      etaDays: Math.max(0, prev.etaDays - 1),
    }));
  };

  const handleCycleSystemStatus = (id: string) => {
    const order = ['Nominal', 'Attention', 'Overhaul'] as const;
    setFleet((prev) => ({
      ...prev,
      systems: prev.systems.map((s) => {
        if (s.id !== id) return s;
        const next = order[(order.indexOf(s.status) + 1) % order.length];
        const integrity = next === 'Nominal' ? 98 : next === 'Attention' ? 84 : 62;
        return { ...s, status: next, integrity, lastCheckedDay: prev.voyageDay };
      }),
    }));
  };

  const handleLogFaultNote = (id: string, note: string) => {
    setFleet((prev) => ({
      ...prev,
      systems: prev.systems.map((s) =>
        s.id === id ? { ...s, lastFaultNote: note, lastCheckedDay: prev.voyageDay } : s
      ),
    }));
  };

  const handleUpdatePencilNote = (waypointId: string, pencilNote: string) => {
    setFleet((prev) => ({
      ...prev,
      waypoints: prev.waypoints.map((w) =>
        w.id === waypointId ? { ...w, pencilNote } : w
      ),
    }));
  };

  const handleImportFleetJson = (nextState: FleetState) => {
    setFleet(nextState);
  };

  const handleResetState = () => {
    setFleet(INITIAL_FLEET_STATE);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    if (user) {
      void getIdToken().then((token) => {
        if (!token) return;
        return resetSavedFleet(token).catch((err) =>
          console.error('Failed to reset saved fleet:', err)
        );
      });
    }
  };

  return (
    <div className="min-h-screen flex flex-col parchment-surface">
      <TopMasthead
        activeSection={activeSection}
        onNavigate={(section) => {
          setActiveSection(section);
          setMobileInspectorOpen(false);
        }}
        shipStatus={fleet.shipStatus}
        missionName={fleet.missionName}
        etaDays={fleet.etaDays}
        liveStatus={liveStatus}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onOpenMobileMenu={() => setMobileMenuOpen(true)}
        userEmail={user?.email}
        userName={user?.displayName}
        authLoading={authLoading}
        onSignIn={() => void signInWithGoogle()}
        onSignOut={() => void signOut()}
      />

      {authError && (
        <div
          role="alert"
          className="px-4 py-2 text-xs text-center border-b"
          style={{
            backgroundColor: 'var(--task-bg)',
            borderColor: 'var(--rule)',
            color: 'var(--danger)',
          }}
        >
          {authError}
        </div>
      )}

      <div className="flex-1 flex min-w-0">
        <SidebarNav
          activeSection={activeSection}
          onSelect={(section) => {
            setActiveSection(section);
            setMobileInspectorOpen(false);
          }}
          crewCount={fleet.crew.length}
          journalCount={totalJournals}
          openObjectives={openObjectivesCount}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <main className="flex-1 min-w-0 p-4 sm:p-6 flex gap-6 items-start">
          <div className="flex-1 min-w-0">
            {activeSection === 'crew-quarters' && (
              <CrewQuartersView
                crew={shown.crew}
                selectedCrewId={selectedMember.id}
                onSelectCrew={handleSelectCrew}
              />
            )}

            {activeSection === 'mission-deck' && (
              <MissionDeckView
                missionName={fleet.missionName}
                shipStatus={fleet.shipStatus}
                captainTerminalId={shown.captainTerminalId}
                workspaceCwd={fleet.workspaceCwd}
                voyageDay={fleet.voyageDay}
                etaDays={fleet.etaDays}
                crew={shown.crew}
                objectives={fleet.objectives}
                onToggleObjective={handleToggleObjective}
                onAddObjective={handleAddObjective}
                onUpdateShipStatus={handleUpdateShipStatus}
                onUpdateCaptainConfig={handleUpdateCaptainConfig}
                onAdvanceDay={handleAdvanceDay}
                onInspectOfficer={handleJumpToOfficer}
              />
            )}

            {activeSection === 'logs-journals' && (
              <LogsJournalsView
                crew={shown.crew}
                voyageDay={fleet.voyageDay}
                onAddJournal={handleAddJournal}
                onIngestHcJson={handleIngestHcJson}
                onInspectOfficer={handleJumpToOfficer}
              />
            )}

            {activeSection === 'tools-gear' && (
              <ToolsGearView
                crew={shown.crew}
                onCycleToolStatus={handleCycleToolStatus}
                onInspectOfficer={handleJumpToOfficer}
              />
            )}

            {activeSection === 'prompts-library' && (
              <PromptsLibraryView
                crew={shown.crew}
                onInspectOfficer={handleJumpToOfficer}
              />
            )}

            {activeSection === 'reports' && (
              <ReportsView
                crew={shown.crew}
                voyageDay={fleet.voyageDay}
                onInspectOfficer={handleJumpToOfficer}
              />
            )}

            {activeSection === 'ship-systems' && (
              <ShipSystemsView
                systems={fleet.systems}
                crew={shown.crew}
                onCycleSystemStatus={handleCycleSystemStatus}
                onLogFaultNote={handleLogFaultNote}
                onInspectOfficer={handleJumpToOfficer}
              />
            )}

            {activeSection === 'map-charts' && (
              <MapChartsView
                waypoints={fleet.waypoints}
                crew={shown.crew}
                onUpdatePencilNote={handleUpdatePencilNote}
                onInspectOfficer={handleJumpToOfficer}
              />
            )}

            {activeSection === 'settings' && (
              <SettingsView
                fleetState={fleet}
                darkMode={darkMode}
                onToggleDarkMode={() => setDarkMode((d) => !d)}
                onImportFleetJson={handleImportFleetJson}
                onResetState={handleResetState}
              />
            )}
          </div>

          {activeSection === 'crew-quarters' && (
            <OfficerInspector
              member={selectedMember}
              captainTerminalId={shown.captainTerminalId}
              captainCwd={live?.captain?.cwd}
              activeTab={inspectorTab}
              onTabChange={setInspectorTab}
              onUpdateStatus={handleUpdateStatus}
              onUpdateTask={handleUpdateTask}
              onUpdateTerminal={handleUpdateTerminal}
              onAddHookEvent={handleAddHookEvent}
              onToggleNote={handleToggleNote}
              onAddNote={handleAddNote}
              onDeleteNote={handleDeleteNote}
              onAddJournal={handleAddJournal}
              onCycleToolStatus={handleCycleToolStatus}
              onToggleReadinessCheck={handleToggleReadinessCheck}
              onAddPrompt={handleAddPrompt}
              mobileOpen={mobileInspectorOpen}
              onCloseMobile={() => setMobileInspectorOpen(false)}
            />
          )}
        </main>
      </div>
    </div>
  );
};
