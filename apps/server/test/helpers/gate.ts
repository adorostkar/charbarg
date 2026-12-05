import type {
  KyselyPlugin,
  PluginTransformQueryArgs,
  PluginTransformResultArgs,
  QueryResult,
  RootOperationNode,
  UnknownRow,
} from "kysely";

/**
 * Makes several database calls overlap for sure, for tests of "check, then
 * write" steps.
 *
 * It holds each of the first `count` reads of `table` when their result
 * comes back, until all of them have come back. So every caller has done
 * its check before any caller writes. After that it holds nothing: a call
 * that the database stops and that is tried again runs freely.
 *
 * Use it only with a database that runs transactions side by side
 * (PostgreSQL). SQLite runs one at a time, so the first read would wait
 * for the others for ever.
 */
export function holdReadsTogether(table: string, count: number): KyselyPlugin {
  const held = new WeakSet<object>();
  let arrived = 0;
  let open!: () => void;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  return {
    transformQuery(args: PluginTransformQueryArgs): RootOperationNode {
      const node = args.node as {
        kind: string;
        from?: { froms: { table?: { identifier?: { name?: string } } }[] };
      };
      const reads =
        node.kind === "SelectQueryNode" &&
        node.from?.froms.some((from) => from.table?.identifier?.name === table);
      if (reads) held.add(args.queryId);
      return args.node;
    },
    async transformResult(
      args: PluginTransformResultArgs,
    ): Promise<QueryResult<UnknownRow>> {
      if (held.has(args.queryId) && arrived < count) {
        arrived += 1;
        if (arrived === count) open();
        await gate;
      }
      return args.result;
    },
  };
}
