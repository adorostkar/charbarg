import {
  DEFAULT_PREFERENCES,
  type PreferenceChanges,
  Preferences,
} from "@charbarg/protocol";

/** The settings a person chose, as they are stored: only the chosen ones. */
function chosen(stored: string | null): Partial<Preferences> {
  if (stored === null) return {};
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return {};
  }
  if (typeof value !== "object" || value === null) return {};
  // Take each setting on its own. A stored value that does not fit, or
  // a setting that is gone, is left out and harms nothing.
  const kept: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(Preferences.shape)) {
    const one = schema.safeParse((value as Record<string, unknown>)[key]);
    if (one.success) kept[key] = one.data;
  }
  return kept as Partial<Preferences>;
}

/**
 * Every setting of a person. One that the person never set has its
 * starting value, also when that value changes later.
 */
export function preferencesOf(user: {
  preferences: string | null;
}): Preferences {
  return { ...DEFAULT_PREFERENCES, ...chosen(user.preferences) };
}

/** What to store after a change. The settings not named stay as they are. */
export function withPreferences(
  stored: string | null,
  changes: PreferenceChanges,
): string {
  const next: Record<string, unknown> = { ...chosen(stored) };
  for (const [key, value] of Object.entries(changes)) {
    if (value !== undefined) next[key] = value;
  }
  return JSON.stringify(next);
}
