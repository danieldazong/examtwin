import { useCallback, useState } from 'react';

import { useServices } from '@/bootstrap/ServicesContext';
import type { ExamConfig } from '@/config/schemas/examConfig';

import { useFocusReload } from './useFocusReload';

export interface CurrentExam {
  readonly config: ExamConfig;
  /** ISO calendar date (YYYY-MM-DD), or null if no date is set. */
  readonly examDate: string | null;
}

/**
 * The current exam, read again every time the screen comes into focus (for example after the
 * picker or Settings changed it). Null if none is set, it cannot be read, or its exam is no longer
 * in this field's config.
 */
export function useCurrentExam(): { readonly current: CurrentExam | null; refresh(): void } {
  const { userExams, getExamConfig } = useServices();
  const read = useCallback((): CurrentExam | null => {
    const result = userExams.getCurrentExam();
    if (!result.ok || result.exam === null) return null;
    const config = getExamConfig(result.exam.examId);
    return config === undefined ? null : { config, examDate: result.exam.examDate };
  }, [userExams, getExamConfig]);

  const [current, setCurrent] = useState(read);
  const refresh = useCallback(() => setCurrent(read()), [read]);
  useFocusReload(refresh);
  return { current, refresh };
}
