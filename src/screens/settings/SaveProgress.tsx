import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Text } from '@/components';
import type { AccountService, EmailStepResult } from '@/data/backend/accountService';
import type { Clock } from '@/lib/clock';
import { maskEmail } from '@/lib/maskEmail';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { AccountField } from './AccountField';

const st = appStrings.settings.account;
const CODE_LENGTH = 6;

/** Whole seconds until another code may be asked for, counting down; 0 when it may be now. */
function useCooldown(account: AccountService, clock: Clock): number {
  const left = () => {
    const at = account.resendAllowedAt();
    return at === null ? 0 : Math.ceil((at - clock()) / 1000);
  };
  const [, tick] = useState(0);
  const seconds = left();
  useEffect(() => {
    if (seconds === 0) return undefined;
    const timer = setTimeout(() => tick((n) => n + 1), 1000);
    return () => clearTimeout(timer);
  });
  return seconds;
}

/**
 * "Save your progress with email" (PROMPT 020, D3): enter an email, get a 6-digit code, enter the
 * code. The email is added to the account the phone already has, so nothing is lost. It takes the
 * place of the other settings while it is open, like the confirmations, which keeps the fields above
 * the keyboard.
 */
export function SaveProgress({
  account,
  clock,
  onClose,
}: {
  readonly account: AccountService;
  readonly clock: Clock;
  /** Called when it is cancelled, and when the email was saved. */
  readonly onClose: () => void;
}) {
  const theme = useTheme();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'send' | 'verify' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const cooldown = useCooldown(account, clock);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  /** Runs one request at a time; its result is dropped if the user has left. */
  const run = async (
    kind: 'send' | 'verify',
    request: () => Promise<EmailStepResult>,
    onOk: () => void,
  ) => {
    if (busy !== null) return;
    setBusy(kind);
    setError(null);
    setResent(false);
    const result = await request();
    if (!open.current) return;
    setBusy(null);
    if (result.ok) onOk();
    else setError(st.errors[result.code]);
  };

  const send = () =>
    void run(
      'send',
      () => account.sendEmailCode(email),
      () => {
        setCode('');
        setResent(step === 'code');
        setStep('code');
      },
    );
  const verify = () => void run('verify', () => account.verifyEmailCode(email, code), onClose);
  const changeEmail = () => {
    setStep('email');
    setError(null);
    setResent(false);
  };

  return (
    <Card testID="save-progress">
      <Text variant="titleLg" color="primary" accessibilityRole="header">
        {step === 'email' ? st.save : st.codeTitle}
      </Text>
      {step === 'email' ? (
        <>
          <Text variant="bodyMd">{st.emailHelp}</Text>
          <AccountField
            label={st.emailLabel}
            value={email}
            onChangeText={setEmail}
            onSubmit={send}
            disabled={busy !== null}
            error={error}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            testID="save-progress-email"
          />
          <View style={{ gap: theme.spacing.sm }}>
            <Button
              label={cooldown === 0 ? st.send : st.sendIn(cooldown)}
              onPress={send}
              disabled={cooldown > 0 || email.trim() === ''}
              loading={busy === 'send'}
              fullWidth
              testID="save-progress-send"
            />
            <Button
              label={st.cancel}
              variant="outline"
              onPress={onClose}
              fullWidth
              testID="save-progress-cancel"
            />
          </View>
        </>
      ) : (
        <>
          <Text variant="bodyMd" testID="save-progress-sent-to">
            {st.codeHelp(maskEmail(email.trim().toLowerCase()))}
          </Text>
          <AccountField
            label={st.codeLabel}
            value={code}
            onChangeText={(text) => setCode(text.replace(/\D/g, '').slice(0, CODE_LENGTH))}
            onSubmit={verify}
            disabled={busy !== null}
            error={error}
            autoComplete="one-time-code"
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            testID="save-progress-code"
          />
          {resent ? (
            <Text
              variant="bodySm"
              color="success"
              accessibilityLiveRegion="polite"
              testID="save-progress-resent"
            >
              {st.resent}
            </Text>
          ) : null}
          <View style={{ gap: theme.spacing.sm }}>
            <Button
              label={st.verify}
              onPress={verify}
              disabled={code.length !== CODE_LENGTH || busy === 'send'}
              loading={busy === 'verify'}
              fullWidth
              testID="save-progress-verify"
            />
            <Button
              label={cooldown === 0 ? st.resend : st.resendIn(cooldown)}
              variant="outline"
              onPress={send}
              disabled={cooldown > 0 || busy === 'verify'}
              loading={busy === 'send'}
              fullWidth
              testID="save-progress-resend"
            />
            <Button
              label={st.changeEmail}
              variant="text"
              onPress={changeEmail}
              disabled={busy !== null}
              fullWidth
              testID="save-progress-change"
            />
            <Button
              label={st.cancel}
              variant="text"
              onPress={onClose}
              fullWidth
              testID="save-progress-cancel"
            />
          </View>
        </>
      )}
    </Card>
  );
}
