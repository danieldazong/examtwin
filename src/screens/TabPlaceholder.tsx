import { EmptyState, Screen } from '@/components';
import type { IconName } from '@/components';
import { appStrings } from '@/strings';

/** Temporary tab content until its feature is built (PROMPT 011 onwards). */
export function TabPlaceholder({
  title,
  icon,
  testID,
}: {
  readonly title: string;
  readonly icon: IconName;
  readonly testID: string;
}) {
  return (
    <Screen edges={['top', 'right', 'left']} testID={testID}>
      <EmptyState title={title} message={appStrings.placeholders.message} icon={icon} />
    </Screen>
  );
}
