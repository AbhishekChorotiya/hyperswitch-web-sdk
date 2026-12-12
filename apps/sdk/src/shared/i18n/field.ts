// Reads an own property of a record, never one inherited from a prototype.

export function field(record: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}
