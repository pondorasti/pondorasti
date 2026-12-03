// Modules only the health tests import (fakes.ts). The Worker itself never loads them.

declare module "node:sqlite" {
  type Value = string | number | bigint | null | Uint8Array
  interface StatementSync {
    all(...params: Value[]): Record<string, Value>[]
    get(...params: Value[]): Record<string, Value> | undefined
    run(...params: Value[]): { changes: number | bigint; lastInsertRowid: number | bigint }
  }
  export class DatabaseSync {
    constructor(path: string)
    exec(sql: string): void
    prepare(sql: string): StatementSync
  }
}

declare module "*.sql?raw" {
  const sql: string
  export default sql
}
