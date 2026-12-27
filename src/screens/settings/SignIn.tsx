import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Button, Card, Text } from '@/components';
import type { AccountService, EmailStepResult } from '@/data/backend/accountService';
import type { AccountSwitch } from '@/data/sync/accountSwitch';
import type { Problem } from '@/data/sync/syncService';
import type { Clock } from '@/lib/clock';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { AccountField } from './AccountField';
import { useCooldown } from './useCooldown';

const st = appStrings.settings.account;
const s = st.signIn;
const CODE_LENGTH = 6;

type Progress = ReturnType<AccountSwitch['progress']>;

type Step =
  | { readonly kind: 'email' }
  | { readonly kind: 'code' }
  /** This phone has guest progress: the user agrees before the code is checked (3c). */
  | { readonly kind: 'replace'; readonly progress: Progress }
  /** D79: the code is right but belongs to another user than this phone's progress. Nothing changed yet. */
  | { readonly kind: 'different' }
  /** D81: the code is right and this phone's progress is a guest's: add it to the account or not. */
  | { readonly kind: 'guest'; readonly progress: Progress; readonly simulation: boolean }
  | { readonly kind: 'restoring'; readonly rows: number }
  | { readonly kind: 'restore_failed'; readonly problem: Problem }
  | { readonly kind: 'restored'; readonly progress: Progress; readonly added: Progress | null };

const hasProgress = (p: Progress) => p.simulations + p.answers + p.reviews + p.cards > 0;

/** D81: what came from the account: everything on the phone now, less what was added from it. */
const withoutAdded = (total: Progress, added: Progress | null): Progress =>
  added === null
    ? total
    : {
        simulations: Math.max(0, total.simulations - added.simulations),
        answers: Math.max(0, total.answers - added.answers),
        reviews: Math.max(0, total.reviews - added.reviews),
        cards: Math.max(0, total.cards - added.cards),
      };

/**
 * "Sign in to an existing account" (PROMPT 022): email, 6-digit code, a warning if this phone has guest
 * progress, then the download. Whether an email has an account is never said: after the email step the
 * words are always the same.
 */
export function SignIn({
  account,
  accountSwitch,
  clock,
  onClose,
  onSignedIn,
  onDone,
}: {
  readonly account: AccountService;
  readonly accountSwitch: AccountSwitch;
  readonly clock: Clock;
  /** Called when it is cancelled: nothing has changed. */
  readonly onClose: () => void;
  /** Called once the code was right: this phone's old progress is gone from here on. */
  readonly onSignedIn: () => void;
  /** Called at the end, once signed in: the app starts again on the account's progress. */
  readonly onDone: () => void;
}) {
  const theme = useTheme();
  const [step, setStep] = useState<Step>({ kind: 'email' });
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'send' | 'verify' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  /** The user agreed to the replacement once; a wrong code does not ask again. */
  const agreed = useRef(false);
  const cooldown = useCooldown(account, clock);
  const open = useRef(true);
  /** D79: a checked code of another user waits for an answer; leaving the screen says no. */
  const deciding = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      if (deciding.current) void accountSwitch.cancelReplace();
    };
  }, [accountSwitch]);

  const run = async (kind: 'send' | 'verify', request: () => Promise<EmailStepResult>) => {
    setBusy(kind);
    setError(null);
    setResent(false);
    const result = await request();
    if (!open.current) return false;
    setBusy(null);
    if (!result.ok) setError(st.errors[result.code]);
    return result.ok;
  };

  const send = async () => {
    if (busy !== null) return;
    const again = step.kind === 'code';
    if (!(await run('send', () => account.sendSignInCode(email)))) return;
    setCode('');
    setResent(again);
    setStep({ kind: 'code' });
  };

  const restore = async () => {
    setStep({ kind: 'restoring', rows: 0 });
    const result = await accountSwitch.restore((rows) => {
      if (open.current) setStep({ kind: 'restoring', rows });
    });
    if (!open.current) return;
    const added = accountSwitch.added();
    setStep(
      result.ok
        ? { kind: 'restored', progress: withoutAdded(result.progress, added), added }
        : { kind: 'restore_failed', problem: result.problem },
    );
  };

  /** After the code was accepted and this phone's data is the account's: the download follows. */
  const signedIn = async () => {
    if (!open.current) {
      // The user left the screen meanwhile. The old progress is gone, so the app starts again.
      onDone();
      return;
    }
    onSignedIn();
    await restore();
  };

  const signIn = async () => {
    setStep({ kind: 'code' });
    // Set inside the request below, so it is typed wide on purpose.
    let outcome = 'no' as 'signed_in' | 'different' | 'guest' | 'unreadable' | 'no';
    await run('verify', async () => {
      const result = await accountSwitch.signIn(email, code, agreed.current);
      if (!result.ok && result.code === 'different_account') {
        outcome = 'different';
        return { ok: true };
      }
      if (!result.ok && result.code === 'guest_progress') {
        outcome = 'guest';
        return { ok: true };
      }
      if (!result.ok && result.code === 'progress_unreadable') {
        outcome = 'unreadable';
        return { ok: true };
      }
      if (result.ok) outcome = 'signed_in';
      return result;
    });
    if (outcome === 'different' && open.current) {
      deciding.current = true;
      setStep({ kind: 'different' });
    }
    // D81: nothing was changed; the user is asked to open the app again and retry.
    if (outcome === 'unreadable' && open.current) setError(s.progressUnreadable);
    if (outcome === 'guest' && open.current) {
      deciding.current = true;
      setStep({
        kind: 'guest',
        progress: accountSwitch.progress(),
        simulation: accountSwitch.atStake().simulationInProgress,
      });
    }
    if (outcome === 'signed_in') await signedIn();
  };

  /**
   * D79: the user agreed to replace this phone's progress with the other account's. D81: or chose to add
   * this phone's guest progress to it (`add`).
   */
  const replaceDifferent = async (add = false) => {
    if (busy !== null) return;
    // Until it worked, the question is still open: leaving the screen still says no.
    let ok = false;
    await run('verify', async () => {
      const result = add
        ? await accountSwitch.addGuestProgress()
        : await accountSwitch.confirmReplace();
      ok = result.ok;
      return result;
    });
    if (ok) {
      deciding.current = false;
      // Also when the user left meanwhile: then the app starts again.
      await signedIn();
    }
  };

  /** D79: the user said no: only the new session ends and this phone stays as it was. */
  const keepThisPhone = async () => {
    if (busy !== null) return;
    deciding.current = false;
    await accountSwitch.cancelReplace();
    onClose();
  };

  const confirm = () => {
    if (busy !== null) return;
    const progress = accountSwitch.progress();
    // D77: signing in again to the account whose session ended keeps this phone's progress.
    const own = accountSwitch.isOwnAccount(email);
    // D81: a guest is asked after the code is checked, whether to add the progress.
    const later = accountSwitch.asksAfterCode();
    if (hasProgress(progress) && !agreed.current && !own && !later) {
      setStep({ kind: 'replace', progress });
    } else void signIn();
  };

  const changeEmail = () => {
    setStep({ kind: 'email' });
    setError(null);
    setResent(false);
  };

  switch (step.kind) {
    case 'email':
      return (
        <Card testID="sign-in">
          <Text variant="titleLg" color="primary" accessibilityRole="header">
            {s.title}
          </Text>
          <Text variant="bodyMd">{st.emailHelp}</Text>
          <AccountField
            label={st.emailLabel}
            value={email}
            onChangeText={setEmail}
            onSubmit={() => void send()}
            disabled={busy !== null}
            error={error}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            testID="sign-in-email"
          />
          <View style={{ gap: theme.spacing.sm }}>
            <Button
              label={cooldown === 0 ? st.send : st.sendIn(cooldown)}
              onPress={() => void send()}
              disabled={cooldown > 0 || email.trim() === ''}
              loading={busy === 'send'}
              fullWidth
              testID="sign-in-send"
            />
            <Button
              label={st.cancel}
              variant="outline"
              onPress={onClose}
              fullWidth
              testID="sign-in-cancel"
            />
          </View>
        </Card>
      );
    case 'code':
      return (
        <Card testID="sign-in">
          <Text variant="titleLg" color="primary" accessibilityRole="header">
            {st.codeTitle}
          </Text>
          <Text variant="bodyMd" testID="sign-in-maybe-sent">
            {s.maybeSent}
          </Text>
          <AccountField
            label={st.codeLabel}
            value={code}
            onChangeText={(text) => setCode(text.replace(/\D/g, '').slice(0, CODE_LENGTH))}
            onSubmit={confirm}
            disabled={busy !== null}
            error={error}
            autoComplete="one-time-code"
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            testID="sign-in-code"
          />
          {resent ? (
            <Text
              variant="bodySm"
              color="success"
              accessibilityLiveRegion="polite"
              testID="sign-in-resent"
            >
              {s.maybeResent}
            </Text>
          ) : null}
          <View style={{ gap: theme.spacing.sm }}>
            <Button
              label={s.confirm}
              onPress={confirm}
              disabled={code.length !== CODE_LENGTH || busy === 'send'}
              loading={busy === 'verify'}
              fullWidth
              testID="sign-in-confirm"
            />
            <Button
              label={cooldown === 0 ? st.resend : st.resendIn(cooldown)}
              variant="outline"
              onPress={() => void send()}
              disabled={cooldown > 0 || busy === 'verify'}
              loading={busy === 'send'}
              fullWidth
              testID="sign-in-resend"
            />
            <Button
              label={st.changeEmail}
              variant="text"
              onPress={changeEmail}
              disabled={busy !== null}
              fullWidth
              testID="sign-in-change"
            />
            <Button
              label={st.cancel}
              variant="text"
              onPress={onClose}
              disabled={busy === 'verify'}
              fullWidth
              testID="sign-in-cancel"
            />
          </View>
        </Card>
      );
    case 'replace':
      return (
        <Card testID="sign-in-replace">
          <Text variant="titleLg" color="error" accessibilityRole="header">
            {s.replaceTitle}
          </Text>
          <Text variant="bodyMd" testID="sign-in-replace-text">
            {s.replaceMessage(step.progress)}
          </Text>
          <View style={{ gap: theme.spacing.sm }}>
            <Button
              label={s.replaceConfirm}
              variant="secondary"
              icon="delete"
              onPress={() => {
                agreed.current = true;
                void signIn();
              }}
              fullWidth
              testID="sign-in-replace-confirm"
            />
            <Button
              label={st.cancel}
              variant="outline"
              onPress={onClose}
              fullWidth
              testID="sign-in-replace-cancel"
            />
          </View>
        </Card>
      );
    case 'different':
      return (
        <Card testID="sign-in-different">
          <Text variant="titleLg" color="error" accessibilityRole="header">
            {s.differentTitle}
          </Text>
          <Text variant="bodyMd" testID="sign-in-different-text">
            {s.differentMessage}
          </Text>
          {error === null ? null : (
            <Text
              variant="bodySm"
              color="error"
              accessibilityRole="alert"
              testID="sign-in-different-error"
            >
              {error}
            </Text>
          )}
          <View style={{ gap: theme.spacing.sm }}>
            <Button
              label={s.replaceConfirm}
              variant="secondary"
              icon="delete"
              onPress={() => void replaceDifferent()}
              loading={busy === 'verify'}
              fullWidth
              testID="sign-in-different-confirm"
            />
            <Button
              label={st.cancel}
              variant="outline"
              onPress={() => void keepThisPhone()}
              fullWidth
              testID="sign-in-different-cancel"
            />
          </View>
        </Card>
      );
    case 'guest':
      return (
        <Card testID="sign-in-guest">
          <Text variant="titleLg" color="primary" accessibilityRole="header">
            {s.guestTitle}
          </Text>
          <Text variant="bodyMd" testID="sign-in-guest-text">
            {s.guestMessage(step.progress)}
          </Text>
          {step.simulation ? (
            <Text variant="bodyMd" testID="sign-in-guest-simulation">
              {s.guestSimulation}
            </Text>
          ) : null}
          {error === null ? null : (
            <Text
              variant="bodySm"
              color="error"
              accessibilityRole="alert"
              testID="sign-in-guest-error"
            >
              {error}
            </Text>
          )}
          <Text variant="bodySm" color="error" testID="sign-in-guest-warning">
            {s.guestWarning}
          </Text>
          <View style={{ gap: theme.spacing.sm }}>
            <Button
              label={s.guestAdd}
              onPress={() => void replaceDifferent(true)}
              loading={busy === 'verify'}
              fullWidth
              testID="sign-in-guest-add"
            />
            <Button
              label={s.guestDontAdd}
              variant="secondary"
              onPress={() => void replaceDifferent()}
              disabled={busy !== null}
              fullWidth
              testID="sign-in-guest-replace"
            />
            <Button
              label={st.cancel}
              variant="outline"
              onPress={() => void keepThisPhone()}
              disabled={busy !== null}
              fullWidth
              testID="sign-in-guest-cancel"
            />
          </View>
        </Card>
      );
    case 'restoring':
      return (
        <Card testID="sign-in-restoring">
          <Text variant="titleLg" color="primary" accessibilityRole="header">
            {s.restoringTitle}
          </Text>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text variant="bodyMd" accessibilityLiveRegion="polite" testID="sign-in-rows">
            {s.restoring(step.rows)}
          </Text>
        </Card>
      );
    case 'restore_failed':
      return (
        <Card testID="sign-in-restore-failed">
          <Text variant="titleLg" color="error" accessibilityRole="header">
            {s.restoreFailedTitle}
          </Text>
          <Text variant="bodyMd" accessibilityRole="alert">
            {step.problem === 'connection' ? s.restoreOffline : s.restoreFailed}
          </Text>
          <View style={{ gap: theme.spacing.sm }}>
            <Button
              label={s.restoreAgain}
              onPress={() => void restore()}
              fullWidth
              testID="sign-in-restore-again"
            />
            <Button
              label={s.restoreLater}
              variant="outline"
              onPress={onDone}
              fullWidth
              testID="sign-in-restore-later"
            />
          </View>
        </Card>
      );
    case 'restored':
      return (
        <Card testID="sign-in-restored">
          <Text variant="titleLg" color="primary" accessibilityRole="header">
            {s.restoredTitle}
          </Text>
          <Text variant="bodyMd" accessibilityLiveRegion="polite" testID="sign-in-restored-text">
            {s.restored(step.progress)}
          </Text>
          {step.added !== null && hasProgress(step.added) ? (
            <Text variant="bodyMd" testID="sign-in-added-text">
              {s.added(step.added)}
            </Text>
          ) : null}
          <Button label={s.done} onPress={onDone} fullWidth testID="sign-in-done" />
        </Card>
      );
  }
}
