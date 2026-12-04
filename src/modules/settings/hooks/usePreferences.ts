'use client';

import { useEffect, useState } from 'react';
import { jarvisClient } from '@/lib/jarvis-client';
import { useAssistantStore } from '@/store/assistant-store';
import type { UserPreferencesDto } from '@/types/jarvis';

export function usePreferences() {
  const preferences = useAssistantStore((s) => s.preferences);
  const hydrate = useAssistantStore((s) => s.hydratePreferences);
  const setPreferences = useAssistantStore((s) => s.setPreferences);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  // Hydrate from the server on first mount
  useEffect(() => {
    jarvisClient.getPreferences().then(hydrate).catch(() => {});
  }, [hydrate]);

  const update = async (patch: Partial<UserPreferencesDto>) => {
    setPreferences(patch);
    setSaving(true);
    try {
      const next = await jarvisClient.patchPreferences(patch);
      hydrate(next);
      setSavedAt(new Date());
    } catch {
      /* ignore — local state already updated */
    } finally {
      setSaving(false);
    }
  };

  return { preferences, update, saving, savedAt };
}
