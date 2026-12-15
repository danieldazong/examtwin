import { useLocalSearchParams, useRouter } from 'expo-router';

import { ExamPickerScreen } from '@/screens/ExamPickerScreen';

/**
 * The exam picker (S16). First run: Continue goes to the tabs. With ?mode=change (from Settings or
 * the Home exam pill) it pre-selects the current exam and returns where it came from.
 */
export default function ExamPickerRoute() {
  const router = useRouter();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  if (mode === 'change') {
    const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));
    return <ExamPickerScreen mode="change" onDone={back} onBack={back} />;
  }
  return <ExamPickerScreen mode="first-run" onDone={() => router.replace('/home')} />;
}
