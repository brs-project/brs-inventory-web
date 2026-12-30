const PAGE = 1000

/** Reads every row: Supabase sends at most 1,000 at a time. `read` must ask for a fixed order. */
export async function readAll<T, E>(read: (from: number) => PromiseLike<{ data: T[] | null; error: E | null }>): Promise<{ data: T[]; error: E | null }> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await read(from)
    if (error) return { data: [], error }
    rows.push(...(data ?? []))
    if (data?.length !== PAGE) return { data: rows, error: null }
  }
}

/** The first and last row of the page that starts at `from`. */
export const pageRange = (from: number): [number, number] => [from, from + PAGE - 1]

interface PagedRpc<T> {
  rpc(fn: string, args: object): { order(column: string): { range(from: number, to: number): PromiseLike<{ data: T[] | null; error: { message: string } | null }> } }
}

/** Every row of a database function that returns a list. `T` is the row it returns; the generated types do not list these functions. */
export const readAllRpc = <T>(client: unknown, fn: string, orderBy: string) =>
  readAll<T, { message: string }>((from) => (client as PagedRpc<T>).rpc(fn, {}).order(orderBy).range(...pageRange(from)))
