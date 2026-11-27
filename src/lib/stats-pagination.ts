export async function readStatsPages<T>(
  read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
) {
  const data: T[] = [];
  for (let from = 0; from < 100000; from += 1000) {
    const result = await read(from, from + 999);
    if (result.error || !result.data) throw result.error ?? new Error("Historique indisponible");
    data.push(...result.data);
    if (result.data.length < 1000) return { data };
  }
  throw new Error("Historique trop volumineux pour une lecture complète");
}
