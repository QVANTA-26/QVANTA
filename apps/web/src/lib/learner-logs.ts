/**
 * Device-local learner logs. Every account keeps an append-only timeline of
 * what it did on this browser (signed in, opened a module, answered a
 * checkpoint, finished a module) so the platform can show how each learner is
 * progressing without sending anything to a server.
 *
 * Logs are scoped per account id, so two learners sharing one browser never see
 * each other's history in their own timeline. The insights view reads them all
 * deliberately, because on this device the accounts belong to the same person.
 */

export type LearnerLogEventType =
  | 'account_created'
  | 'signed_in'
  | 'signed_out'
  | 'module_started'
  | 'step_saved'
  | 'checkpoint_answered'
  | 'module_completed';

export interface LearnerLogEvent {
  id: string;
  type: LearnerLogEventType;
  /** ISO timestamp of when the event happened on the device. */
  at: string;
  moduleId?: string;
  correct?: boolean;
  xp?: number;
  detail?: string;
}

export type LearnerLogInput = Omit<LearnerLogEvent, 'id' | 'at'> & { at?: string };

const LOGS_KEY = 'qvanta.local.logs.v1';
/** Keeps one learner's timeline bounded even after months of use. */
const MAX_EVENTS_PER_LEARNER = 400;

const scopedLogKey = (userId: string): string => `${LOGS_KEY}.${userId}`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

const EVENT_TYPES: readonly LearnerLogEventType[] = [
  'account_created',
  'signed_in',
  'signed_out',
  'module_started',
  'step_saved',
  'checkpoint_answered',
  'module_completed',
];

const asEvent = (value: unknown): LearnerLogEvent | null => {
  if (!isRecord(value)) return null;
  const type = EVENT_TYPES.find((candidate) => candidate === value.type);
  const at = asString(value.at);
  if (!type || !at) return null;

  return {
    id: asString(value.id) ?? createEventId(),
    type,
    at,
    moduleId: asString(value.moduleId),
    correct: typeof value.correct === 'boolean' ? value.correct : undefined,
    xp: typeof value.xp === 'number' && Number.isFinite(value.xp) ? value.xp : undefined,
    detail: asString(value.detail),
  };
};

export const createEventId = (): string =>
  `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

/** Newest-first timeline for one learner. */
export const readLearnerLogs = (userId: string, limit = MAX_EVENTS_PER_LEARNER): LearnerLogEvent[] => {
  if (typeof window === 'undefined' || !userId) return [];
  try {
    const raw = window.localStorage.getItem(scopedLogKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    const events = Array.isArray(parsed)
      ? parsed.map(asEvent).filter((event): event is LearnerLogEvent => event !== null)
      : [];
    return events.slice(0, limit);
  } catch {
    return [];
  }
};

/** Appends one event, keeping the newest first and trimming the oldest. */
export const appendLearnerLog = (userId: string, input: LearnerLogInput): LearnerLogEvent | null => {
  if (typeof window === 'undefined' || !userId) return null;

  const event: LearnerLogEvent = {
    ...input,
    id: createEventId(),
    at: input.at ?? new Date().toISOString(),
  };

  try {
    const next = [event, ...readLearnerLogs(userId)].slice(0, MAX_EVENTS_PER_LEARNER);
    window.localStorage.setItem(scopedLogKey(userId), JSON.stringify(next));
    return event;
  } catch {
    // Logging is best-effort when browser storage is unavailable.
    return null;
  }
};

/** Every learner's timeline on this device, keyed by account id. */
export const readAllLearnerLogs = (userIds: readonly string[]): Record<string, LearnerLogEvent[]> =>
  userIds.reduce<Record<string, LearnerLogEvent[]>>((result, userId) => {
    result[userId] = readLearnerLogs(userId);
    return result;
  }, {});

export const clearLearnerLogs = (userId: string): void => {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.localStorage.removeItem(scopedLogKey(userId));
  } catch {
    // best-effort
  }
};

export const LEARNER_LOG_LABELS: Record<LearnerLogEventType, string> = {
  account_created: 'Created account',
  signed_in: 'Signed in',
  signed_out: 'Signed out',
  module_started: 'Started a module',
  step_saved: 'Advanced a lesson step',
  checkpoint_answered: 'Answered a checkpoint',
  module_completed: 'Completed a module',
};
