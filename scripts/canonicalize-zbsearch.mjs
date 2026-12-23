export function canonicalizeZBSearchDatabase(rawJson) {
  const database = JSON.parse(rawJson);
  const ids = database?.internalDocumentIDStore?.internalIdToId;

  if (!Array.isArray(ids)) {
    throw new Error('Expected ZBSearch internalDocumentIDStore.internalIdToId array.');
  }

  // ZBSearch generates opaque external document ids when Fumadocs inserts
  // simple-search records without an explicit id. The search index, document
  // store, and sorter refer to compact numeric internal ids; the external ids
  // are only persisted here so the mapping can be rebuilt on load. Replacing
  // them with deterministic per-database ids preserves the same mapping shape
  // while removing run-to-run entropy from serialized static search assets.
  database.internalDocumentIDStore.internalIdToId = ids.map(
    (_value, index) => `static-search-${index + 1}`,
  );

  return JSON.stringify(database);
}
