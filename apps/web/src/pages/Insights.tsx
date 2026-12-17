import React from 'react';
import { Badge, Button, Card, CardContent, Input } from '@qvanta/ui';
import UserAvatar, { displayNameOf } from '@/components/ui/UserAvatar';
import { useAuthStore } from '@/store/auth';
import { useAdminStore } from '@/store/admin';
import {
  LEARNER_BAND_LABELS,
  moduleTitleOf,
  readLearnerInsights,
  summarizeCohort,
  type LearnerBand,
  type LearnerInsight,
  type PartMastery,
} from '@/lib/learner-analytics';
import { LEARNER_LOG_LABELS, type LearnerLogEvent } from '@/lib/learner-logs';

/**
 * Device-local learner logs. Every account created in this browser is listed
 * with its pace, accuracy, learning rate and weak/strong curriculum areas so the
 * platform can see who is moving fast and who needs support.
 *
 * Only the admin may open this view: the page asks for the admin credential,
 * which the API verifies against its own environment before handing back a
 * short-lived session token.
 */

const BAND_VARIANT: Record<LearnerBand, 'success' | 'warning' | 'error'> = {
  strong: 'success',
  steady: 'warning',
  needs_support: 'error',
};

const formatPercent = (value: number | null): string =>
  value === null ? '—' : `${Math.round(value * 100)}%`;

const formatRelative = (iso: string): string => {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return 'unknown';
  const diffMinutes = Math.round((Date.now() - timestamp) / 60_000);
  if (diffMinutes < 1) return 'just now';
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const hours = Math.round(diffMinutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString();
};

const Metric: React.FC<{ label: string; value: React.ReactNode; hint?: string }> = ({
  label,
  value,
  hint,
}) => (
  <div className="rounded-lg bg-bg-800/70 px-3 py-2">
    <div className="text-xs text-text-400">{label}</div>
    <div className="mt-0.5 text-lg font-semibold text-text-100">{value}</div>
    {hint && <div className="text-[11px] text-text-500">{hint}</div>}
  </div>
);

const PartRow: React.FC<{ part: PartMastery; tone: 'strength' | 'weakness' }> = ({ part, tone }) => (
  <div className="space-y-1">
    <div className="flex items-baseline justify-between gap-2">
      <span className="truncate text-sm text-text-200">
        <span className="text-text-500">Part {part.partNumber} · </span>
        {part.partTitle}
      </span>
      <span className="shrink-0 text-xs text-text-400">{part.averageMastery}% mastery</span>
    </div>
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg-800">
      <div
        className={tone === 'strength' ? 'h-full rounded-full bg-emerald-400/70' : 'h-full rounded-full bg-amber-400/70'}
        style={{ width: `${Math.max(0, Math.min(100, part.averageMastery))}%` }}
      />
    </div>
    <div className="text-[11px] text-text-500">
      {part.modulesCompleted}/{part.modulesTouched} modules completed
      {part.accuracy !== null ? ` · ${Math.round(part.accuracy * 100)}% checkpoint accuracy` : ''}
    </div>
  </div>
);

const LogTimeline: React.FC<{ events: readonly LearnerLogEvent[] }> = ({ events }) => {
  if (events.length === 0) {
    return <p className="text-sm text-text-500">No activity recorded for this learner yet.</p>;
  }

  return (
    <ol className="space-y-2">
      {events.map((event) => {
        const title = moduleTitleOf(event.moduleId);
        const isCheckpoint = event.type === 'checkpoint_answered';
        return (
          <li key={event.id} className="flex items-start gap-3 rounded-lg border border-bg-800 bg-bg-900/40 px-3 py-2">
            <span
              className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                isCheckpoint
                  ? event.correct
                    ? 'bg-emerald-400'
                    : 'bg-red-400'
                  : 'bg-primary-400'
              }`}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-sm text-text-200">{LEARNER_LOG_LABELS[event.type]}</span>
                <span className="text-xs text-text-500">{formatRelative(event.at)}</span>
              </div>
              <div className="truncate text-xs text-text-400">
                {title ? <span className="text-text-300">{title}</span> : event.detail ?? '—'}
                {title && event.detail ? ` · ${event.detail}` : ''}
                {isCheckpoint ? ` · ${event.correct ? 'correct' : 'incorrect'}` : ''}
                {event.xp ? ` · +${event.xp} XP` : ''}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
};

const LearnerDetail: React.FC<{ insight: LearnerInsight; isCurrent: boolean }> = ({
  insight,
  isCurrent,
}) => (
  <div className="space-y-4">
    <div className="flex items-center gap-3">
      <UserAvatar user={insight.user} size={48} textClassName="text-base font-semibold text-white" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-base font-semibold text-text-100">
            {displayNameOf(insight.user)}
          </span>
          <Badge variant={BAND_VARIANT[insight.band]}>{LEARNER_BAND_LABELS[insight.band]}</Badge>
          {isCurrent && <Badge variant="primary">This device session</Badge>}
        </div>
        <div className="truncate text-xs text-text-500">{insight.user.email}</div>
      </div>
      <div className="shrink-0 text-right text-xs text-text-500">
        Last active
        <div className="text-sm text-text-300">
          {insight.lastActiveAt ? formatRelative(insight.lastActiveAt) : 'never'}
        </div>
      </div>
    </div>

    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      <Metric
        label="Learning rate"
        value={`${insight.learningRate}`}
        hint="XP per active day"
      />
      <Metric
        label="Pace"
        value={`${insight.completionPace}`}
        hint="modules per active day"
      />
      <Metric
        label="Average mastery"
        value={`${insight.averageMastery}%`}
        hint={`${insight.modulesCompleted} completed`}
      />
      <Metric
        label="Accuracy"
        value={formatPercent(insight.accuracy)}
        hint={`${insight.correctAnswers}/${insight.checkpointAnswers} checkpoints`}
      />
      <Metric
        label="Attempts / answer"
        value={insight.attemptsPerCorrect === null ? '—' : `${insight.attemptsPerCorrect}`}
        hint="lower is better"
      />
      <Metric
        label="Active days"
        value={`${insight.activeDays}`}
        hint={`streak ${insight.currentStreak}d · best ${insight.maxStreak}d`}
      />
    </div>

    <div className="grid gap-4 md:grid-cols-2">
      <div>
        <h3 className="mb-2 text-sm font-medium text-emerald-300">Strengths</h3>
        {insight.strengths.length === 0 ? (
          <p className="text-sm text-text-500">No area above 60% mastery yet.</p>
        ) : (
          <div className="space-y-3">
            {insight.strengths.map((part) => (
              <PartRow key={part.partNumber} part={part} tone="strength" />
            ))}
          </div>
        )}
      </div>
      <div>
        <h3 className="mb-2 text-sm font-medium text-amber-300">Needs work</h3>
        {insight.weaknesses.length === 0 ? (
          <p className="text-sm text-text-500">Every started area is at or above 60% mastery.</p>
        ) : (
          <div className="space-y-3">
            {insight.weaknesses.map((part) => (
              <PartRow key={part.partNumber} part={part} tone="weakness" />
            ))}
          </div>
        )}
      </div>
    </div>

    <div>
      <h3 className="mb-2 text-sm font-medium text-text-200">Recent activity log</h3>
      <LogTimeline events={insight.recentLogs} />
    </div>
  </div>
);

const AdminSignIn: React.FC = () => {
  const signIn = useAdminStore((state) => state.signIn);
  const status = useAdminStore((state) => state.status);
  const error = useAdminStore((state) => state.error);
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const loading = status === 'checking';

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;
    await signIn(email, password);
  };

  return (
    <Card className="mx-auto mt-6 w-full max-w-md">
      <CardContent className="space-y-5 p-6">
        <div>
          <h1 className="text-lg font-semibold text-text-100">Admin sign-in</h1>
          <p className="mt-1 text-sm text-text-400">
            Learner logs are visible to the admin only. Sign in with the admin credential
            configured on the server to open them.
          </p>
        </div>

        <form className="space-y-4" onSubmit={handleSubmit} noValidate aria-busy={loading}>
          <Input
            id="admin-email"
            label="Admin email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="admin@qvanta.ai"
            autoComplete="email"
            disabled={loading}
          />
          <Input
            id="admin-password"
            label="Admin password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            disabled={loading}
          />

          {error ? (
            <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {error}
            </div>
          ) : null}

          <Button type="submit" className="w-full" disabled={loading || !email.trim() || !password}>
            {loading ? 'Checking...' : 'Unlock learner logs'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
};

const InsightsPage: React.FC = () => {
  const currentUserId = useAuthStore((state) => state.user?.id ?? null);
  const adminSession = useAdminStore((state) => state.session);
  const adminEmail = useAdminStore((state) => state.session?.email ?? null);
  const signOutAdmin = useAdminStore((state) => state.signOut);
  const restoreAdmin = useAdminStore((state) => state.restore);
  const [insights, setInsights] = React.useState<LearnerInsight[]>(() => readLearnerInsights());
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);

  React.useEffect(() => {
    void restoreAdmin();
  }, [restoreAdmin]);

  const refresh = React.useCallback(() => {
    setRefreshing(true);
    setInsights(readLearnerInsights());
    setRefreshing(false);
  }, []);

  React.useEffect(() => {
    refresh();
  }, [refresh]);

  const cohort = React.useMemo(() => summarizeCohort(insights), [insights]);
  const selected = insights.find((insight) => insight.user.id === selectedId) ?? insights[0] ?? null;

  if (!adminSession) {
    return <AdminSignIn />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-text-100">Learner logs</h1>
          <p className="mt-1 max-w-2xl text-sm text-text-400">
            Every account created in this browser, with its learning rate, pace, accuracy and
            weak/strong areas. Admin-only, signed in as {adminEmail}.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={refresh} loading={refreshing}>
            Refresh
          </Button>
          <Button variant="ghost" onClick={signOutAdmin}>
            Exit admin
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-4">
          <div>
            <div className="text-sm text-text-400">Learners on device</div>
            <div className="mt-1 text-2xl font-semibold text-text-100">{cohort.totalLearners}</div>
          </div>
          <div>
            <div className="text-sm text-text-400">Active today</div>
            <div className="mt-1 text-2xl font-semibold text-cyan-200">{cohort.activeToday}</div>
          </div>
          <div>
            <div className="text-sm text-text-400">Average mastery</div>
            <div className="mt-1 text-2xl font-semibold text-cyan-200">{cohort.averageMastery}%</div>
          </div>
          <div>
            <div className="text-sm text-text-400">Total XP</div>
            <div className="mt-1 text-2xl font-semibold text-amber-200">{cohort.totalXp.toLocaleString()}</div>
          </div>
          <div className="col-span-2 flex flex-wrap gap-2 sm:col-span-4">
            <Badge variant="success">{cohort.bandCounts.strong} strong</Badge>
            <Badge variant="warning">{cohort.bandCounts.steady} steady</Badge>
            <Badge variant="error">{cohort.bandCounts.needs_support} need support</Badge>
          </div>
        </CardContent>
      </Card>

      {insights.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-sm text-text-400">
            No learner accounts exist in this browser yet. Create an account, start a module and
            its logs will appear here.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
          <Card>
            <CardContent className="space-y-1 p-3">
              <div className="px-2 pb-2 text-xs font-medium uppercase tracking-wider text-text-500">
                Learners
              </div>
              {insights.map((insight) => {
                const isActive = selected?.user.id === insight.user.id;
                return (
                  <button
                    key={insight.user.id}
                    type="button"
                    onClick={() => setSelectedId(insight.user.id)}
                    aria-pressed={isActive}
                    className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${
                      isActive
                        ? 'border-primary-500/30 bg-primary-600/15'
                        : 'border-transparent hover:border-bg-700 hover:bg-bg-800/70'
                    }`}
                  >
                    <UserAvatar user={insight.user} size={36} textClassName="text-sm font-semibold text-white" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-text-100">
                          {displayNameOf(insight.user)}
                        </span>
                        {insight.user.id === currentUserId && (
                          <span className="shrink-0 text-[10px] uppercase tracking-wide text-primary-300">you</span>
                        )}
                      </div>
                      <div className="truncate text-xs text-text-500">
                        {insight.averageMastery}% mastery · {insight.totalXp} XP
                      </div>
                    </div>
                    <Badge variant={BAND_VARIANT[insight.band]} className="shrink-0">
                      {insight.band === 'needs_support' ? 'support' : insight.band}
                    </Badge>
                  </button>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              {selected ? (
                <LearnerDetail insight={selected} isCurrent={selected.user.id === currentUserId} />
              ) : (
                <p className="text-sm text-text-500">Select a learner to see their logs.</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
};

export default InsightsPage;
