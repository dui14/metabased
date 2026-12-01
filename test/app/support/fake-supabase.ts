export interface FakeQuery {
  table: string;
  operation: 'select' | 'insert' | 'update' | 'delete' | 'upsert';
  columns?: string;
  payload?: unknown;
  filters: Array<{ column: string; value: unknown }>;
}

export type FakeResolver = (query: FakeQuery) => { data: unknown; error: unknown };

export function createFakeSupabase(resolve: FakeResolver) {
  const calls: FakeQuery[] = [];

  const from = (table: string) => {
    const query: FakeQuery = { table, operation: 'select', filters: [] };

    const finish = () => {
      calls.push({ ...query, filters: [...query.filters] });
      return Promise.resolve(resolve(query));
    };

    const builder = {
      select(columns?: string) {
        query.columns = columns;
        return builder;
      },
      insert(payload: unknown) {
        query.operation = 'insert';
        query.payload = payload;
        return builder;
      },
      update(payload: unknown) {
        query.operation = 'update';
        query.payload = payload;
        return builder;
      },
      upsert(payload: unknown) {
        query.operation = 'upsert';
        query.payload = payload;
        return builder;
      },
      delete() {
        query.operation = 'delete';
        return builder;
      },
      eq(column: string, value: unknown) {
        query.filters.push({ column, value });
        return builder;
      },
      order() {
        return builder;
      },
      limit() {
        return builder;
      },
      range() {
        return builder;
      },
      single: finish,
      maybeSingle: finish,
      then(onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) {
        return finish().then(onFulfilled, onRejected);
      },
    };

    return builder;
  };

  return { client: { from }, calls };
}
