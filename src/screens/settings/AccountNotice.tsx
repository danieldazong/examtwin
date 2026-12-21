import { useSyncExternalStore } from 'react';

import { useServices } from '@/bootstrap/ServicesContext';
import { Button, Card, Text } from '@/components';
import { appStrings } from '@/strings';

const st = appStrings.settings.account;

/**
 * D77: told once, after the server said that the account no longer exists and its progress was removed
 * from this phone. The app then starts as a new guest, at the exam picker. Hidden once dismissed.
 */
export function AccountNotice() {
  const { account } = useServices();
  const notice = useSyncExternalStore(account.subscribe, account.notice);
  if (notice === null) return null;
  return (
    <Card testID="account-notice">
      <Text variant="bodyMd" accessibilityRole="alert" testID="account-notice-text">
        {st.deletedNotice}
      </Text>
      <Button
        label={st.noticeDismiss}
        variant="outline"
        onPress={() => account.dismissNotice()}
        fullWidth
        testID="account-notice-dismiss"
      />
    </Card>
  );
}
