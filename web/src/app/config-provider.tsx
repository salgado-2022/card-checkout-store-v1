import { createContext, useContext, type ReactNode } from 'react';
import type { AppConfig } from './config';

const ConfigContext = createContext<AppConfig | null>(null);

export interface ConfigProviderProps {
  readonly config: AppConfig;
  readonly children: ReactNode;
}

// Makes the validated config available to components. It stays out of Redux state so the
// public key never enters the store or the persisted snapshot.
export function ConfigProvider({ config, children }: ConfigProviderProps) {
  return <ConfigContext.Provider value={config}>{children}</ConfigContext.Provider>;
}

// Throws only when a component renders outside ConfigProvider. That is a wiring bug, not a
// business error, so it does not go through Result.
export function useConfig(): AppConfig {
  const config = useContext(ConfigContext);
  if (config === null) {
    throw new Error('useConfig must be used inside ConfigProvider');
  }
  return config;
}
