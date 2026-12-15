import { TabPlaceholder } from '@/screens/TabPlaceholder';
import { appStrings } from '@/strings';

/** Progress tab: placeholder until its feature is built. */
export default function ProgressTab() {
  return (
    <TabPlaceholder
      title={appStrings.placeholders.progress}
      icon="progress"
      testID="tab-progress"
    />
  );
}
