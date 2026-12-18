import type { Services } from '@/bootstrap/services';
import type { ExamConfig } from '@/config/schemas/examConfig';
import type {
  ActivityDay,
  DomainMastery,
  Pace,
  ProgressData,
  SubtopicMastery,
  TrendPoint,
} from '@/data/services/progressService';
import { examCountdown } from '@/lib/dates';
import { appStrings } from '@/strings';

import { homeReadiness, type HomeReadiness } from '../home/homeData';
import { domainName, subtopicName } from '../results/resultsData';

const p = appStrings.progress;

export type ProgressState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'no_exam' }
  | { readonly kind: 'error' }
  | {
      readonly kind: 'ready';
      readonly exam: ExamConfig;
      readonly data: ProgressData;
      /** D41: the average of the last (up to) three scores, as on Home; null before any. */
      readonly readiness: HomeReadiness | null;
    };

/** Reads the Progress data of the current exam. Never throws. */
export function loadProgress(
  services: Pick<Services, 'progress'>,
  exam: ExamConfig | null,
): ProgressState {
  if (exam === null) return { kind: 'no_exam' };
  try {
    const read = services.progress.progress(exam.id);
    if (!read.ok) return { kind: 'error' };
    const latestFirst = [...read.progress.trend].reverse().map((t) => t.scoreTenths);
    return {
      kind: 'ready',
      exam,
      data: read.progress,
      readiness: homeReadiness(latestFirst, exam),
    };
  } catch {
    return { kind: 'error' };
  }
}

/** Avg pace as shown (D58): the average or "Not enough data", the exam's pace, and the cue. */
export interface PaceTexts {
  readonly average: string;
  readonly exam: string;
  /** "Slower than exam pace" is shown in words (never colour alone) when this is true. */
  readonly slower: boolean;
}

export function paceTexts(pace: Pace): PaceTexts {
  return {
    average: pace.averageSeconds === null ? p.notEnoughData : p.paceTime(pace.averageSeconds),
    exam: p.examPace(p.paceTime(pace.examSeconds)),
    slower: pace.averageSeconds !== null && pace.averageSeconds > pace.examSeconds,
  };
}

/** A score as on Results: one decimal (D16). */
export const scoreText = (point: TrendPoint) => appStrings.results.percent(point.scoreTenths);

/** The trend's text alternative, oldest to newest. */
export function trendLabel(trend: readonly TrendPoint[]): string {
  return p.trendLabel(trend.map(scoreText));
}

/** A mastery value as shown: "78%" or "Not enough data". */
export function masteryText(mastery: { readonly percent: number | null }): string {
  return mastery.percent === null ? p.notEnoughData : p.percent(mastery.percent);
}

/**
 * The weakest domain (design/progress): the one with the lowest accuracy, shown only when at
 * least two domains have enough data and exactly one is lowest. Null otherwise.
 */
export function weakestDomain(domains: readonly DomainMastery[]): string | null {
  const known = domains.filter((d) => d.percent !== null);
  if (known.length < 2) return null;
  const lowest = Math.min(...known.map((d) => d.percent!));
  const at = known.filter((d) => d.percent === lowest);
  return at.length === 1 ? at[0]!.domainId : null;
}

/** The day of the week of a local ISO date (0 = Sunday). */
export function weekdayOf(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
}

/** The short label under a day of the activity row: "Today" for the last one. */
export function dayLabel(day: ActivityDay, isToday: boolean): string {
  return isToday ? p.today : p.weekdays[weekdayOf(day.date)]!;
}

/** The activity row's text alternative, oldest to newest. */
export function activityLabel(days: readonly ActivityDay[]): string {
  return p.activityLabel(
    days.map((day, i) =>
      p.activityDay(
        i === days.length - 1 ? p.today : p.weekdaysLong[weekdayOf(day.date)]!,
        day.questions,
        day.flashcards,
      ),
    ),
  );
}

/** The "To exam" stat: days to the exam date, "Today", or "No date". */
export function toExamText(examDate: string | null, now: number): string {
  const days = examCountdown(examDate, now);
  if (days === null) return p.noExamDate;
  return days === 0 ? p.toExamToday : p.toExamDays(days);
}

/** A domain row as the Progress tab shows it. */
export interface DomainRow {
  readonly mastery: DomainMastery;
  readonly name: string;
  readonly value: string;
  readonly weakest: boolean;
}

export function domainRows(exam: ExamConfig, domains: readonly DomainMastery[]): DomainRow[] {
  const weakest = weakestDomain(domains);
  return domains.map((mastery) => ({
    mastery,
    name: domainName(exam, mastery.domainId),
    value: masteryText(mastery),
    weakest: mastery.domainId === weakest,
  }));
}

/** The subtopic rows of one domain, in config order. */
export function subtopicRows(
  exam: ExamConfig,
  subtopics: readonly SubtopicMastery[],
  domainId: string,
): { readonly mastery: SubtopicMastery; readonly name: string; readonly value: string }[] {
  return subtopics
    .filter((s) => s.domainId === domainId)
    .map((mastery) => ({
      mastery,
      name: subtopicName(exam, mastery.subtopicId),
      value: masteryText(mastery),
    }));
}
