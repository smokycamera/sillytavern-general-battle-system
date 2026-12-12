/** 根据条目自身的稳定 ID 建索引，在载入时检查一次，避免同名 ID 覆盖旧行。 */
export function indexById<T extends { id: string }>(rows: T[]): Record<string, T> {
  const result: Record<string, T> = {};
  for (const row of rows) {
    if (Object.hasOwn(result, row.id)) throw Error(`数据表有重复编号 ${row.id}`);
    result[row.id] = row;
  }
  return result;
}
