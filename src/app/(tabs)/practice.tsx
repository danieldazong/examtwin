import { TabPlaceholder } from '@/screens/TabPlaceholder';
import { appStrings } from '@/strings';

/** Practice tab: placeholder until its feature is built. */
export default function PracticeTab() {
  return (
    <TabPlaceholder
      title={appStrings.placeholders.practice}
      icon="practice"
      testID="tab-practice"
    />
  );
}
