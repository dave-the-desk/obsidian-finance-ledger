import initSqlJs, { type SqlJsStatic } from "sql.js";

export type SqlJsFactory = () => Promise<SqlJsStatic>;
export type WasmBinaryLoader = () => Promise<ArrayBuffer>;

export function createSqlJsFactory(loadWasm: WasmBinaryLoader): SqlJsFactory {
  let loading: Promise<SqlJsStatic> | null = null;
  return () => {
    loading ??= loadWasm().then((wasmBinary) => initSqlJs({ wasmBinary }));
    return loading;
  };
}
