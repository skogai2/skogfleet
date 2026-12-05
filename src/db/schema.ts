import { relations } from 'drizzle-orm';
import {
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type { FleetState } from '../types/fleet.ts';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const fleetStates = pgTable('fleet_states', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  missionName: text('mission_name').notNull(),
  shipStatus: text('ship_status').notNull(),
  captainTerminalId: text('captain_terminal_id').notNull(),
  workspaceCwd: text('workspace_cwd').notNull(),
  voyageDay: integer('voyage_day').notNull(),
  etaDays: integer('eta_days').notNull(),
  statePayload: jsonb('state_payload').$type<FleetState>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const terminalHookEvents = pgTable('terminal_hook_events', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  eventUid: text('event_uid').notNull(),
  crewMemberId: text('crew_member_id').notNull(),
  terminalId: text('terminal_id').notNull(),
  terminalName: text('terminal_name').notNull(),
  tool: text('tool').notNull(),
  target: text('target').notNull(),
  summary: text('summary').notNull(),
  outcome: text('outcome').notNull(),
  eventTimestamp: text('event_timestamp').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const journalEntries = pgTable('journal_entries', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  entryUid: text('entry_uid').notNull(),
  crewMemberId: text('crew_member_id').notNull(),
  voyageDay: integer('voyage_day').notNull(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  entryTimestamp: text('entry_timestamp').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ one, many }) => ({
  fleetState: one(fleetStates, {
    fields: [users.id],
    references: [fleetStates.userId],
  }),
  hookEvents: many(terminalHookEvents),
  journals: many(journalEntries),
}));

export const fleetStatesRelations = relations(fleetStates, ({ one }) => ({
  owner: one(users, {
    fields: [fleetStates.userId],
    references: [users.id],
  }),
}));

export const terminalHookEventsRelations = relations(terminalHookEvents, ({ one }) => ({
  owner: one(users, {
    fields: [terminalHookEvents.userId],
    references: [users.id],
  }),
}));

export const journalEntriesRelations = relations(journalEntries, ({ one }) => ({
  owner: one(users, {
    fields: [journalEntries.userId],
    references: [users.id],
  }),
}));
