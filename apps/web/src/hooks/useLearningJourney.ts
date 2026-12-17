import React from 'react';
import {
  createCurriculumCatalog,
  normalizeLearningProgress,
  type LearningCatalog,
  type LearningModule,
  type LearningModuleStatus,
} from '@/lib/learning';
import { useLearningProgress } from './useLearningProgress';

export interface LearningJourney {
  catalog: LearningCatalog;
  modules: LearningModule[];
  progress: Record<string, LearningModuleStatus>;
  progressRecords: ReturnType<typeof useLearningProgress>['records'];
  loading: boolean;
  remoteAvailable: boolean;
  progressSource: ReturnType<typeof useLearningProgress>['source'];
  progressSyncing: boolean;
  totalXp: number;
  averageMastery: number;
  updateProgress: (moduleId: string, status: LearningModuleStatus) => Promise<ReturnType<typeof useLearningProgress>['records'][string]>;
  saveStep: (moduleId: string, currentStep: number) => Promise<ReturnType<typeof useLearningProgress>['records'][string]>;
  submitCheckpoint: ReturnType<typeof useLearningProgress>['submitCheckpoint'];
  completeModule: (moduleId: string, lastStep: number) => Promise<ReturnType<typeof useLearningProgress>['records'][string]>;
  getProgress: (module: LearningModule) => LearningModuleStatus;
  getProgressRecord: (module: LearningModule) => ReturnType<typeof useLearningProgress>['records'][string];
}

/**
 * Serves the checked-in curriculum and shares progress with /curriculum, so
 * either page can be used to continue a module without a dead end.
 */
export const useLearningJourney = (): LearningJourney => {
  const [catalog] = React.useState<LearningCatalog>(createCurriculumCatalog);
  const learningProgress = useLearningProgress();
  const remoteAvailable = false;

  const getProgress = React.useCallback(
    (module: LearningModule) => normalizeLearningProgress(learningProgress.progress, module),
    [learningProgress.progress],
  );

  const getProgressRecord = React.useCallback(
    (module: LearningModule) => learningProgress.getRecord(module.id, module.initialProgress),
    [learningProgress.getRecord],
  );

  return {
    catalog,
    modules: catalog.modules,
    progress: learningProgress.progress,
    progressRecords: learningProgress.records,
    loading: learningProgress.loading,
    remoteAvailable,
    progressSource: learningProgress.source,
    progressSyncing: learningProgress.syncing,
    totalXp: learningProgress.totalXp,
    averageMastery: learningProgress.averageMastery,
    updateProgress: learningProgress.updateProgress,
    saveStep: learningProgress.saveStep,
    submitCheckpoint: learningProgress.submitCheckpoint,
    completeModule: learningProgress.completeModule,
    getProgress,
    getProgressRecord,
  };
};
