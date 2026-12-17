import type { User } from '@qvanta/types';
import curriculumJson from '@/data/curriculum.json';
import { listLocalUsers } from './local-auth';
import { readLearningProgressRecords, type LearningProgressRecord } from './learning-progress';
import { readLearnerLogs, type LearnerLogEvent } from './learner-logs';

/**
 * Turns the device-local progress and logs of every account on this browser into
 * per-learner insight: how fast someone is moving, how accurate they are, and
 * which curriculum areas are their strengths or weaknesses.
 *
 * Everything here is derived from local storage and is never uploaded.
 */

export type LearnerBand = 'strong' | 'steady' | 'needs_support';

export interface PartMastery {
  partNumber: number;
  partTitle: string;
  modulesTouched: number;
  modulesCompleted: number;
  averageMastery: number;
  accuracy: number | null;
}

export interface LearnerInsight {
  user: User;
  modulesStarted: number;
  modulesCompleted: number;
  modulesInProgress: number;
  totalXp: number;
  averageMastery: number;
  activeDays: number;
  currentStreak: number;
  maxStreak: number;
  /** Modules finished per active day. */
  completionPace: number;
  /** XP earned per active day — the learner's overall learning rate. */
  learningRate: number;
  /** Share of answered checkpoints that were correct, or null if none yet. */
  accuracy: number | null;
  checkpointAnswers: number;
  correctAnswers: number;
  wrongAnswers: number;
  /** Attempts spent per correct answer; 1 means every answer was right first try. */
  attemptsPerCorrect: number | null;
  lastActiveAt: string | null;
  strengths: PartMastery[];
  weaknesses: PartMastery[];
  band: LearnerBand;
  logs: LearnerLogEvent[];
  recentLogs: LearnerLogEvent[];
}

export interface DeviceCohortSummary {
  totalLearners: number;
  activeToday: number;
  totalXp: number;
  averageMastery: number;
  bandCounts: Record<LearnerBand, number>;
}

interface CurriculumShape {
  modules: { id: number; title: string; partNumber: number; partTitle: string }[];
}

const CURRICULUM = curriculumJson as unknown as CurriculumShape;

const MODULE_INDEX = new Map<string, { title: string; partNumber: number; partTitle: string }>(
  CURRICULUM.modules.map((module) => [
    String(module.id),
    { title: module.title, partNumber: module.partNumber, partTitle: module.partTitle },
  ]),
);

export const moduleTitleOf = (moduleId: string | undefined): string | null => {
  if (!moduleId) return null;
  return MODULE_INDEX.get(moduleId)?.title ?? null;
};

const dayKeyOf = (iso: string): string | null => {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return null;
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const localDayKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** Per-step checkpoint answers, falling back to the aggregate for older data. */
const answersOf = (record: LearningProgressRecord) => {
  const steps = Object.values(record.checkpoints);
  if (steps.length > 0) return steps;
  return record.checkpoint.answered ? [record.checkpoint] : [];
};

const computeStreaks = (activeDays: Set<string>): { currentStreak: number; maxStreak: number } => {
  if (activeDays.size === 0) return { currentStreak: 0, maxStreak: 0 };

  const sorted = [...activeDays].sort();
  let maxStreak = 0;
  let run = 0;
  let previous: Date | null = null;

  for (const key of sorted) {
    const parts = key.split('-').map(Number);
    const date = new Date(parts[0], parts[1] - 1, parts[2]);
    if (previous && (date.getTime() - previous.getTime()) / 86_400_000 === 1) {
      run += 1;
    } else {
      run = 1;
    }
    maxStreak = Math.max(maxStreak, run);
    previous = date;
  }

  // Walk backwards from today to find the streak that is still alive.
  let currentStreak = 0;
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  while (activeDays.has(localDayKey(cursor))) {
    currentStreak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return { currentStreak, maxStreak };
};

const touchesModule = (record: LearningProgressRecord): boolean => record.status !== 'not_started';

const bandOf = (
  averageMastery: number,
  accuracy: number | null,
  modulesCompleted: number,
): LearnerBand => {
  if (averageMastery >= 75 && (accuracy === null || accuracy >= 0.8) && modulesCompleted > 0) {
    return 'strong';
  }
  if (averageMastery < 45 || (accuracy !== null && accuracy < 0.5)) {
    return 'needs_support';
  }
  return 'steady';
};

export const computeLearnerInsight = (
  user: User,
  records: Record<string, LearningProgressRecord>,
  logs: LearnerLogEvent[],
): LearnerInsight => {
  const touched = Object.values(records).filter(touchesModule);
  const completed = touched.filter((record) => record.status === 'completed');

  const totalXp = touched.reduce((sum, record) => sum + record.xp, 0);
  const masterySum = touched.reduce((sum, record) => sum + record.mastery, 0);
  const averageMastery = touched.length === 0 ? 0 : Math.round(masterySum / touched.length);

  let checkpointAnswers = 0;
  let correctAnswers = 0;
  let wrongAnswers = 0;
  let attempts = 0;

  const partAccumulator = new Map<number, {
    partTitle: string;
    modulesTouched: number;
    modulesCompleted: number;
    masterySum: number;
    answers: number;
    correct: number;
  }>();

  for (const record of touched) {
    const answers = answersOf(record);
    let recordCorrect = 0;
    for (const answer of answers) {
      checkpointAnswers += 1;
      attempts += Math.max(1, answer.attempts);
      if (answer.correct === true) {
        correctAnswers += 1;
        recordCorrect += 1;
      } else if (answer.correct === false) {
        wrongAnswers += 1;
      }
    }

    const part = MODULE_INDEX.get(record.moduleId);
    if (!part) continue;
    const bucket = partAccumulator.get(part.partNumber) ?? {
      partTitle: part.partTitle,
      modulesTouched: 0,
      modulesCompleted: 0,
      masterySum: 0,
      answers: 0,
      correct: 0,
    };
    bucket.modulesTouched += 1;
    bucket.modulesCompleted += record.status === 'completed' ? 1 : 0;
    bucket.masterySum += record.mastery;
    bucket.answers += answers.length;
    bucket.correct += recordCorrect;
    partAccumulator.set(part.partNumber, bucket);
  }

  const activeDays = new Set<string>();
  for (const log of logs) {
    const key = dayKeyOf(log.at);
    if (key) activeDays.add(key);
  }
  if (activeDays.size === 0) {
    for (const record of touched) {
      if (!record.updatedAt) continue;
      const key = dayKeyOf(record.updatedAt);
      if (key) activeDays.add(key);
    }
  }

  const { currentStreak, maxStreak } = computeStreaks(activeDays);
  const activeDayCount = activeDays.size;
  const learningRate = activeDayCount === 0 ? 0 : Math.round((totalXp / activeDayCount) * 10) / 10;
  const completionPace = activeDayCount === 0 ? 0 : Math.round((completed.length / activeDayCount) * 100) / 100;

  const parts: PartMastery[] = [...partAccumulator.entries()]
    .map(([partNumber, bucket]) => ({
      partNumber,
      partTitle: bucket.partTitle,
      modulesTouched: bucket.modulesTouched,
      modulesCompleted: bucket.modulesCompleted,
      averageMastery: Math.round(bucket.masterySum / bucket.modulesTouched),
      accuracy: bucket.answers === 0 ? null : Math.round((bucket.correct / bucket.answers) * 100) / 100,
    }))
    .sort((a, b) => b.averageMastery - a.averageMastery);

  const strengths = parts.filter((part) => part.averageMastery >= 60).slice(0, 3);
  const weaknesses = parts
    .filter((part) => part.averageMastery < 60)
    .sort((a, b) => a.averageMastery - b.averageMastery)
    .slice(0, 3);

  const accuracy = checkpointAnswers === 0 ? null : Math.round((correctAnswers / checkpointAnswers) * 100) / 100;
  const attemptsPerCorrect = correctAnswers === 0 ? null : Math.round((attempts / correctAnswers) * 10) / 10;

  const lastActiveCandidates = [
    ...logs.map((log) => log.at),
    ...touched.map((record) => record.updatedAt).filter((value): value is string => Boolean(value)),
  ].filter((value) => Number.isFinite(Date.parse(value)));
  const lastActiveAt = lastActiveCandidates.length === 0
    ? null
    : lastActiveCandidates.reduce((latest, value) => (Date.parse(value) > Date.parse(latest) ? value : latest));

  const sortedLogs = [...logs].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  return {
    user,
    modulesStarted: touched.length,
    modulesCompleted: completed.length,
    modulesInProgress: touched.length - completed.length,
    totalXp,
    averageMastery,
    activeDays: activeDayCount,
    currentStreak,
    maxStreak,
    completionPace,
    learningRate,
    accuracy,
    checkpointAnswers,
    correctAnswers,
    wrongAnswers,
    attemptsPerCorrect,
    lastActiveAt,
    strengths,
    weaknesses,
    band: bandOf(averageMastery, accuracy, completed.length),
    logs: sortedLogs,
    recentLogs: sortedLogs.slice(0, 12),
  };
};

/** Insights for every account stored on this device, busiest learners first. */
export const readLearnerInsights = (): LearnerInsight[] =>
  listLocalUsers()
    .map((user) =>
      computeLearnerInsight(user, readLearningProgressRecords(user.id), readLearnerLogs(user.id)),
    )
    .sort((a, b) => b.totalXp - a.totalXp);

export const summarizeCohort = (insights: readonly LearnerInsight[]): DeviceCohortSummary => {
  const todayKey = localDayKey(new Date());
  const bandCounts: Record<LearnerBand, number> = { strong: 0, steady: 0, needs_support: 0 };
  let activeToday = 0;
  let totalXp = 0;
  let masterySum = 0;

  for (const insight of insights) {
    bandCounts[insight.band] += 1;
    totalXp += insight.totalXp;
    masterySum += insight.averageMastery;
    if (insight.logs.some((log) => dayKeyOf(log.at) === todayKey)) activeToday += 1;
  }

  return {
    totalLearners: insights.length,
    activeToday,
    totalXp,
    averageMastery: insights.length === 0 ? 0 : Math.round(masterySum / insights.length),
    bandCounts,
  };
};

export const LEARNER_BAND_LABELS: Record<LearnerBand, string> = {
  strong: 'Strong',
  steady: 'Steady',
  needs_support: 'Needs support',
};
