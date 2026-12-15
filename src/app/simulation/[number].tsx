import { useLocalSearchParams } from 'expo-router';

import { ExamIntroScreen } from '@/screens/ExamIntroScreen';

/** Exam Intro (S4) for /simulation/N. The screen validates N against the exam's config. */
export default function SimulationIntroRoute() {
  const { number } = useLocalSearchParams<{ number?: string }>();
  return <ExamIntroScreen rawNumber={number} />;
}
