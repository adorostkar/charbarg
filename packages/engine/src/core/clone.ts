/** A deep copy of plain data (JSON-safe values). */
export function cloneData<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => cloneData(item)) as T;
  if (typeof value === "object" && value !== null) {
    const source = value as Record<string, unknown>;
    const copy: Record<string, unknown> = {};
    for (const key of Object.keys(source)) copy[key] = cloneData(source[key]);
    return copy as T;
  }
  return value;
}
