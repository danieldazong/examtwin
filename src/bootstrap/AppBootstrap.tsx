import { useCallback, useEffect, useState, type ReactNode } from 'react';

import type { ProfileSeed } from '@/data/backend/accountService';

import { bootstrap, type BootstrapDeps, type BootstrapOutcome } from './bootstrap';
import type { Services } from './services';
import { ServicesProvider } from './ServicesContext';
import { DatabaseErrorScreen, FatalErrorScreen, StartupLoadingScreen } from './StartupScreens';

type StartupState = { readonly kind: 'loading' } | BootstrapOutcome;

/** What the server's first profile row holds: the field and, if chosen, the exam and its date. */
function profileSeed({ field, userExams }: Services): ProfileSeed {
  const current = userExams.getCurrentExam();
  const exam = current.ok ? current.exam : null;
  return {
    fieldId: field.id,
    currentExamId: exam?.examId ?? null,
    examDate: exam?.examDate ?? null,
  };
}

export interface AppBootstrapProps {
  readonly deps: BootstrapDeps;
  /** Called once start-up has settled (ready or failed), every time: hides the splash screen. */
  readonly onSettled: () => void;
  readonly children: ReactNode;
}

/**
 * Runs the start-up sequence and shows its outcome: the app (inside the service container), the
 * fatal config screen, or the database error screen with Retry. Retry and "Reset local data" run
 * the sequence again; the app below is then mounted afresh, so navigation starts at first-run
 * routing.
 */
export function AppBootstrap({ deps, onSettled, children }: AppBootstrapProps) {
  const [run, setRun] = useState(0);
  const [state, setState] = useState<StartupState>({ kind: 'loading' });

  const restart = useCallback(() => {
    setState({ kind: 'loading' });
    setRun((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    void bootstrap(deps, { restart }).then((outcome) => {
      if (!active) return;
      setState(outcome);
    });
    return () => {
      active = false;
    };
  }, [deps, restart, run]);

  // Every settled outcome (ready, fatal or database error) hides the splash screen.
  useEffect(() => {
    if (state.kind !== 'loading') onSettled();
  }, [state, onSettled]);

  // The app is already usable here: signing in happens in the background and never blocks it (D4).
  useEffect(() => {
    if (state.kind !== 'ready') return undefined;
    const { services } = state;
    const stopAccount = services.account.start(() => profileSeed(services));
    const stopBackup = services.backup.start();
    // D77: an account the server says is deleted leaves the phone, and the app starts as a new guest.
    const stopWatch = services.accountSwitch.watch(() => void services.restartApp());
    return () => {
      stopWatch();
      stopBackup();
      stopAccount();
    };
  }, [state]);

  switch (state.kind) {
    case 'loading':
      // The splash screen covers the first run; later runs (Retry, Reset) show a loading view.
      return run === 0 ? null : <StartupLoadingScreen />;
    case 'config_error':
      return <FatalErrorScreen devDetail={state.devDetail} />;
    case 'database_error':
      return <DatabaseErrorScreen devDetail={state.devDetail} onRetry={restart} />;
    case 'ready':
      return (
        <ServicesProvider key={run} services={state.services}>
          {children}
        </ServicesProvider>
      );
  }
}
