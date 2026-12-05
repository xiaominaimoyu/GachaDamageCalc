// Own-property lookup for game data tables. Bracket access can return
// Object.prototype or Function for keys like __proto__ and constructor.

export function getCatalogued<T>(table: Record<string, T> | undefined, id: string): T | undefined {
  if (table === undefined || id === '') return undefined;
  return Object.hasOwn(table, id) ? table[id] : undefined;
}
