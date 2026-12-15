import { TabPlaceholder } from '@/screens/TabPlaceholder';
import { appStrings } from '@/strings';

/** Exams tab: placeholder until its feature is built. */
export default function ExamsTab() {
  return <TabPlaceholder title={appStrings.placeholders.exams} icon="exams" testID="tab-exams" />;
}
