import { createContext, useContext, type ReactNode } from 'react';

import type { Services } from './services';

const ServicesContext = createContext<Services | null>(null);

/** Provides the service container to every screen below it. */
export function ServicesProvider({
  services,
  children,
}: {
  readonly services: Services;
  readonly children: ReactNode;
}) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

/** The app's services: clock, ids, configs, repositories and the session service. */
export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (services === null) throw new Error('useServices must be used inside a ServicesProvider');
  return services;
}
