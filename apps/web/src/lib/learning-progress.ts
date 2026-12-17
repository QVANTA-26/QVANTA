import type { LessonCheckpoint } from '@qvanta/types';
import { getActiveUserId } from './local-auth';

export type LearningProgressStatus = 'not_started' | 'in_progress' | 'completed';
export type LearningProgressSource = 'local';

export interface LearningCheckpointProgress {
  answered: boolean;
  correct: boolean | null;
  answerId?: string;
  attempts: number;
  completedAt?: string;
}

export interface LearningProgressRecord {
  moduleId: string;
  status: LearningProgressStatus;
  /** Zero-based index of the step the learner should resume. */
  currentStep: number;
  /** Per-step checkpoint history kept on the device. */
  checkpoints: Record<string, LearningCheckpointProgress>;
  checkpoint: LearningCheckpointProgress;
  mastery: number;
  xp: number;
  updatedAt?: string;
}

export interface LearningProgressSnapshot {
  records: Record<string, LearningProgressRecord>;
  source: LearningProgressSource;
  totalXp?: number;
}

export interface LearningProgressWriteResult {
  record: LearningProgressRecord;
  source: LearningProgressSource;
}

export interface LearningProgressUpdate {
  moduleId: string;
  status?: LearningProgressStatus;
  currentStep?: number;
  checkpoint?: Partial<LearningCheckpointProgress>;
  checkpoints?: Record<string, LearningCheckpointProgress>;
  mastery?: number;
  xp?: number;
}

export interface LearningCheckpointSubmission {
  moduleId: string;
  stepId: string;
  answerId: string;
  answer: string;
  correct?: boolean;
  checkpointId?: string;
  questionId?: string;
  answerValue?: string | number | boolean | null | Array<string | number>;
  currentStep: number;
  totalSteps: number;
}

export interface LearningCheckpointResult extends LearningProgressWriteResult {
  correct: boolean;
  feedback?: string;
  xpAwarded?: number;
  score?: number;
}

export const CURRICULUM_PROGRESS_KEY = 'qvanta.curriculum.progress';
const LEGACY_PROGRESS_KEY = 'qvanta.learning.progress';
const LEARNING_PROGRESS_KEY = 'qvanta.learning.progress.v2';
const LEARNING_PROGRESS_VERSION = 2;

// The old /learn page used presentation ids. Preserve those local statuses
// when the roadmap moves to the canonical module ids.
const LEGACY_MODULE_ID_MAP: Record<string, string> = {
  'qubit-basics': '103',
  'quantum-gates': '131',
  'bloch-sphere': '119',
  'quantum-algorithms': '239',
};

const isStoredProgressValue = (value: unknown): value is LearningProgressStatus | 'started' =>
  value === 'not_started' || value === 'in_progress' || value === 'completed' || value === 'started';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

const asNonNegativeInteger = (value: unknown, fallback: number): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : fallback;
};

const asPercent = (value: unknown, fallback: number): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(100, parsed)) : fallback;
};

const normalizeStatus = (value: unknown, fallback: LearningProgressStatus): LearningProgressStatus => {
  if (value === 'completed') return 'completed';
  if (value === 'started' || value === 'in_progress') return 'in_progress';
  if (value === 'not_started') return 'not_started';
  return fallback;
};

const defaultCheckpoint = (): LearningCheckpointProgress => ({
  answered: false,
  correct: null,
  attempts: 0,
});

export const createLearningProgressRecord = (
  moduleId: string,
  seed?: Partial<LearningProgressRecord>,
): LearningProgressRecord => {
  const checkpoint = {
    ...defaultCheckpoint(),
    ...(seed?.checkpoint ?? {}),
    attempts: asNonNegativeInteger(seed?.checkpoint?.attempts, 0),
  };
  const checkpoints = Object.entries(seed?.checkpoints ?? {}).reduce<Record<string, LearningCheckpointProgress>>(
    (result, [stepId, value]) => {
      result[stepId] = {
        ...defaultCheckpoint(),
        ...value,
        attempts: asNonNegativeInteger(value.attempts, 0),
      };
      return result;
    },
    {},
  );

  return {
    moduleId,
    status: seed?.status ?? 'not_started',
    currentStep: asNonNegativeInteger(seed?.currentStep, 0),
    checkpoints,
    checkpoint,
    mastery: asPercent(seed?.mastery, 0),
    xp: asNonNegativeInteger(seed?.xp, 0),
    updatedAt: seed?.updatedAt,
  };
};

export const mergeLearningProgressRecord = (
  current: LearningProgressRecord,
  update: Partial<LearningProgressRecord>,
): LearningProgressRecord => createLearningProgressRecord(current.moduleId, {
  ...current,
  ...update,
  mastery: Math.max(current.mastery, update.mastery ?? 0),
  xp: Math.max(current.xp, update.xp ?? 0),
  checkpoints: {
    ...current.checkpoints,
    ...(update.checkpoints ?? {}),
  },
  checkpoint: {
    ...current.checkpoint,
    ...(update.checkpoint ?? {}),
  },
});

const normalizeStoredRecord = (moduleId: string, value: unknown): LearningProgressRecord | null => {
  if (isStoredProgressValue(value)) {
    return createLearningProgressRecord(moduleId, {
      moduleId,
      status: value === 'started' ? 'in_progress' : value,
    });
  }

  if (!isRecord(value)) return null;

  const checkpointValue = isRecord(value.checkpoint)
    ? value.checkpoint
    : isRecord(value.checkpointProgress)
      ? value.checkpointProgress
      : {};
  const checkpointsValue = isRecord(value.checkpoints) ? value.checkpoints : {};
  const checkpointState = asString(value.checkpointState);
  const checkpointScore = typeof value.checkpointScore === 'number'
    ? asPercent(value.checkpointScore, 0)
    : undefined;
  const correct = typeof checkpointValue.correct === 'boolean'
    ? checkpointValue.correct
    : typeof value.checkpointCorrect === 'boolean'
      ? value.checkpointCorrect
      : checkpointState === 'passed'
        ? true
        : checkpointState === 'failed'
          ? false
          : null;

  const checkpoints = Object.entries(checkpointsValue).reduce<Record<string, LearningCheckpointProgress>>(
    (result, [stepId, rawCheckpoint]) => {
      if (!isRecord(rawCheckpoint)) return result;
      result[stepId] = {
        ...defaultCheckpoint(),
        answered: Boolean(rawCheckpoint.answered ?? rawCheckpoint.correct !== undefined),
        correct: typeof rawCheckpoint.correct === 'boolean' ? rawCheckpoint.correct : null,
        answerId: asString(rawCheckpoint.answerId),
        attempts: asNonNegativeInteger(rawCheckpoint.attempts, 0),
        completedAt: asString(rawCheckpoint.completedAt),
      };
      return result;
    },
    {},
  );

  return createLearningProgressRecord(moduleId, {
    moduleId,
    status: normalizeStatus(value.status ?? value.progress, 'not_started'),
    currentStep: asNonNegativeInteger(
      value.currentStep ?? value.currentStepIndex ?? value.stepIndex ?? value.lastStep,
      0,
    ),
    checkpoint: {
      answered: Boolean(
        checkpointValue.answered
          ?? value.checkpointAnswered
          ?? (checkpointState === 'passed' || checkpointState === 'failed' || correct !== null),
      ),
      correct,
      answerId: asString(checkpointValue.answerId ?? value.answerId ?? value.checkpointAnswer),
      attempts: asNonNegativeInteger(
        checkpointValue.attempts ?? value.checkpointAttempts,
        checkpointState ? 1 : 0,
      ),
      completedAt: asString(checkpointValue.completedAt ?? value.checkpointCompletedAt),
    },
    checkpoints,
    mastery: asPercent(value.mastery ?? value.masteryPercent ?? value.masteryScore ?? checkpointScore, 0),
    xp: asNonNegativeInteger(value.xp ?? value.experience ?? value.experiencePoints, 0),
    updatedAt: asString(value.updatedAt ?? value.lastUpdatedAt),
  });
};

/** Per-account key, so every local learner keeps an independent history. */
const scopedProgressKey = (userId: string | null): string =>
  userId ? `${LEARNING_PROGRESS_KEY}.${userId}` : LEARNING_PROGRESS_KEY;

const normalizeStoredPayload = (parsed: unknown): Record<string, LearningProgressRecord> => {
  if (!isRecord(parsed)) return {};

  const candidate = isRecord(parsed.records)
    ? parsed.records
    : isRecord(parsed.progress)
      ? parsed.progress
      : parsed;

  return Object.entries(candidate).reduce<Record<string, LearningProgressRecord>>(
    (result, [moduleId, value]) => {
      const canonicalId = LEGACY_MODULE_ID_MAP[moduleId] ?? moduleId;
      const record = normalizeStoredRecord(canonicalId, value);
      if (record) result[canonicalId] = record;
      return result;
    },
    {},
  );
};

export const readLearningProgressRecords = (
  userId: string | null = getActiveUserId(),
): Record<string, LearningProgressRecord> => {
  if (typeof window === 'undefined') return {};

  try {
    const scoped = window.localStorage.getItem(scopedProgressKey(userId));
    if (scoped) return normalizeStoredPayload(JSON.parse(scoped));

    // A signed-in account takes over the single legacy store once, so progress
    // recorded before accounts were namespaced is not lost. The legacy key is
    // then cleared so the next learner on this device starts clean.
    const globalStore = userId ? window.localStorage.getItem(LEARNING_PROGRESS_KEY) : null;
    const fallback = globalStore
      ?? window.localStorage.getItem(CURRICULUM_PROGRESS_KEY)
      ?? window.localStorage.getItem(LEGACY_PROGRESS_KEY);
    if (!fallback) return {};

    const records = normalizeStoredPayload(JSON.parse(fallback));
    if (globalStore) {
      writeLearningProgressRecords(records, userId);
      window.localStorage.removeItem(LEARNING_PROGRESS_KEY);
    }
    return records;
  } catch {
    return {};
  }
};

export const writeLearningProgressRecords = (
  records: Record<string, LearningProgressRecord>,
  userId: string | null = getActiveUserId(),
): void => {
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.setItem(scopedProgressKey(userId), JSON.stringify({
      version: LEARNING_PROGRESS_VERSION,
      records,
    }));
  } catch {
    // Local progress is best-effort when browser storage is unavailable.
  }
};

export const progressRecordsToStatusMap = (
  records: Record<string, LearningProgressRecord>,
): Record<string, LearningProgressStatus> => Object.entries(records).reduce<Record<string, LearningProgressStatus>>(
  (result, [moduleId, record]) => {
    result[moduleId] = record.status;
    return result;
  },
  {},
);

export const readCurriculumProgress = (
  userId: string | null = getActiveUserId(),
): Record<string, LearningProgressStatus> =>
  progressRecordsToStatusMap(readLearningProgressRecords(userId));

export const writeCurriculumProgress = (
  progress: Record<string, LearningProgressStatus>,
  userId: string | null = getActiveUserId(),
): void => {
  const records = readLearningProgressRecords(userId);
  Object.entries(progress).forEach(([moduleId, status]) => {
    const canonicalId = LEGACY_MODULE_ID_MAP[moduleId] ?? moduleId;
    const current = records[canonicalId] ?? createLearningProgressRecord(canonicalId);
    records[canonicalId] = mergeLearningProgressRecord(current, { status });
  });
  writeLearningProgressRecords(records, userId);
};

export interface LearningProgressAdapter {
  load: () => Promise<LearningProgressSnapshot>;
  loadCheckpoint: (moduleId: string) => Promise<LessonCheckpoint | null>;
  save: (record: LearningProgressRecord) => Promise<LearningProgressWriteResult>;
  submitCheckpoint: (
    submission: LearningCheckpointSubmission,
    fallbackRecord: LearningProgressRecord,
  ) => Promise<LearningCheckpointResult>;
}

/**
 * Progress is device-local: every adapter method reads and writes browser
 * storage directly, scoped to one account, so learning history survives reloads
 * without a server and never mixes learners on the same device.
 */
export const createLearningProgressAdapter = (
  userId: string | null = getActiveUserId(),
): LearningProgressAdapter => ({
  async load() {
    return { records: readLearningProgressRecords(userId), source: 'local' as const };
  },

  async loadCheckpoint() {
    return null;
  },

  async save(record) {
    const stamped = { ...record, updatedAt: new Date().toISOString() };
    const records = readLearningProgressRecords(userId);
    records[stamped.moduleId] = stamped;
    writeLearningProgressRecords(records, userId);
    return { record: stamped, source: 'local' as const };
  },

  async submitCheckpoint(submission, fallbackRecord) {
    const records = readLearningProgressRecords(userId);
    records[submission.moduleId] = fallbackRecord;
    writeLearningProgressRecords(records, userId);
    return {
      record: fallbackRecord,
      source: 'local' as const,
      correct: submission.correct ?? false,
    };
  },
});
