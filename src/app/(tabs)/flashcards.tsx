import { TabPlaceholder } from '@/screens/TabPlaceholder';
import { appStrings } from '@/strings';

/** Flashcards tab: placeholder until its feature is built. */
export default function FlashcardsTab() {
  return (
    <TabPlaceholder
      title={appStrings.placeholders.flashcards}
      icon="flashcards"
      testID="tab-flashcards"
    />
  );
}
