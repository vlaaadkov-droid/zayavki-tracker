import { createContext, useContext } from 'react';
import type { WorkspacePreferences } from '../types/procurement';
import { DEFAULT_WORKSPACE_PREFERENCES } from '../utils/workspacePrefs';

const WorkspacePrefsContext = createContext<WorkspacePreferences>(
  DEFAULT_WORKSPACE_PREFERENCES
);

export const WorkspacePrefsProvider = WorkspacePrefsContext.Provider;

export function useWorkspacePrefs(): WorkspacePreferences {
  return useContext(WorkspacePrefsContext);
}
