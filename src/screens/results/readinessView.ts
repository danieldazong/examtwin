import type { BadgeTone, IconName, ProgressTone } from '@/components';
import type { Readiness } from '@/engine';
import { appStrings } from '@/strings';

/**
 * How a readiness level looks, the same on Results, Exams and Home (PROMPT 013). Always a word and
 * an icon, never colour alone. Ready is green with a tick (design/exam_results); close is yellow
 * with a rising trend (design/exams); not ready yet is neutral with an info icon.
 */
export interface ReadinessLook {
  readonly label: string;
  readonly badgeTone: BadgeTone;
  readonly icon: IconName;
  readonly ringTone: Exclude<ProgressTone, 'error'>;
}

const LOOKS: Record<Readiness, Omit<ReadinessLook, 'label'>> = {
  ready: { badgeTone: 'success', icon: 'check', ringTone: 'success' },
  close: { badgeTone: 'accent', icon: 'trending-up', ringTone: 'accent' },
  not_ready: { badgeTone: 'neutral', icon: 'info', ringTone: 'primary' },
};

export function readinessLook(readiness: Readiness): ReadinessLook {
  return { label: appStrings.exams.readiness[readiness], ...LOOKS[readiness] };
}
