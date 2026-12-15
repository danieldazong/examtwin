import { Redirect } from 'expo-router';

import { useServices } from '@/bootstrap/ServicesContext';

/**
 * First-run routing (D30): with no current exam (or one this field no longer offers), go straight
 * to the exam picker; otherwise to the tabs.
 */
export default function Index() {
  const { userExams, getExamConfig } = useServices();
  const result = userExams.getCurrentExam();
  const hasExam =
    result.ok && result.exam !== null && getExamConfig(result.exam.examId) !== undefined;
  return <Redirect href={hasExam ? '/home' : '/exam-picker'} />;
}
