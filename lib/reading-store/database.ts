import { MAX_BOOKMARKS, MAX_RECENTS, type ReadingPageInput, type ReadingPageItem } from './types';

export const READING_DATABASE_NAME = 'exam-docs-reading';
export const READING_SCHEMA_VERSION = 1;

const STORES = ['bookmarks', 'recents'] as const;
type StoreName = (typeof STORES)[number];

export interface ReadingDatabaseOptions {
  name?: string;
  indexedDB?: IDBFactory;
  broadcast?: boolean;
}

/** Normalize a documentation URL so `/docs/a/` and `/docs/a` map to the same record. */
export function normalizeDocUrl(rawUrl: string): string {
  const withoutHash = rawUrl.split('#')[0] ?? rawUrl;
  const withoutQuery = withoutHash.split('?')[0] ?? withoutHash;
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) {
    return withoutQuery.slice(0, -1);
  }
  return withoutQuery || '/';
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Reading database request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Reading database transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('Reading database transaction aborted'));
  });
}

function sortByCreatedDesc(items: ReadingPageItem[]): ReadingPageItem[] {
  return [...items].sort((a, b) => b.createdAt - a.createdAt || a.url.localeCompare(b.url));
}

function sortByUpdatedDesc(items: ReadingPageItem[]): ReadingPageItem[] {
  return [...items].sort((a, b) => b.updatedAt - a.updatedAt || a.url.localeCompare(b.url));
}

export class ReadingDatabase {
  readonly tab = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;
  private readonly listeners = new Set<() => void>();
  private channel: BroadcastChannel | null = null;
  private closed = false;

  private constructor(private readonly db: IDBDatabase, broadcast: boolean) {
    if (broadcast && typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(`${db.name}:changes`);
      this.channel.onmessage = (event: MessageEvent<{ tab?: string }>) => {
        if (event.data?.tab !== this.tab) this.notify();
      };
    }
  }

  static async open(options: ReadingDatabaseOptions = {}): Promise<ReadingDatabase> {
    const factory = options.indexedDB ?? globalThis.indexedDB;
    if (!factory) {
      throw new Error('此浏览器不支持 IndexedDB，无法保存收藏和最近阅读记录。');
    }
    const name = options.name ?? READING_DATABASE_NAME;
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const opening = factory.open(name, READING_SCHEMA_VERSION);
      opening.onupgradeneeded = () => {
        const database = opening.result;
        for (const storeName of STORES) {
          if (!database.objectStoreNames.contains(storeName)) {
            database.createObjectStore(storeName, { keyPath: 'url' });
          }
        }
      };
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error ?? new Error('Cannot open reading database'));
    });
    return new ReadingDatabase(db, options.broadcast !== false);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  private broadcastChange(): void {
    this.notify();
    this.channel?.postMessage({ tab: this.tab });
  }

  private async runTx<T>(
    storeNames: readonly StoreName[],
    mode: IDBTransactionMode,
    fn: (tx: IDBTransaction) => Promise<T>,
  ): Promise<T> {
    if (this.closed) throw new Error('Reading database is closed');
    const tx = this.db.transaction([...storeNames], mode);
    const done = txDone(tx);
    const result = await fn(tx);
    await done;
    return result;
  }

  async getBookmarks(): Promise<ReadingPageItem[]> {
    const rows = await this.runTx(['bookmarks'], 'readonly', async (tx) => {
      return idbRequest(tx.objectStore('bookmarks').getAll()) as Promise<ReadingPageItem[]>;
    });
    return sortByCreatedDesc(rows).slice(0, MAX_BOOKMARKS);
  }

  async getRecents(): Promise<ReadingPageItem[]> {
    const rows = await this.runTx(['recents'], 'readonly', async (tx) => {
      return idbRequest(tx.objectStore('recents').getAll()) as Promise<ReadingPageItem[]>;
    });
    return sortByUpdatedDesc(rows).slice(0, MAX_RECENTS);
  }

  async getAll(): Promise<{ bookmarks: ReadingPageItem[]; recents: ReadingPageItem[] }> {
    return this.runTx(['bookmarks', 'recents'], 'readonly', async (tx) => {
      const [bookmarks, recents] = await Promise.all([
        idbRequest(tx.objectStore('bookmarks').getAll()) as Promise<ReadingPageItem[]>,
        idbRequest(tx.objectStore('recents').getAll()) as Promise<ReadingPageItem[]>,
      ]);
      return {
        bookmarks: sortByCreatedDesc(bookmarks).slice(0, MAX_BOOKMARKS),
        recents: sortByUpdatedDesc(recents).slice(0, MAX_RECENTS),
      };
    });
  }

  /**
   * Toggle bookmark for a page. Keeps at most MAX_BOOKMARKS (5) items:
   * when adding a 6th, automatically removes the earliest bookmarked page(s).
   */
  async toggleBookmark(
    page: ReadingPageInput,
    now = Date.now(),
  ): Promise<{ bookmarked: boolean; bookmarks: ReadingPageItem[] }> {
    const url = normalizeDocUrl(page.url);
    const title = page.title.trim() || url;
    const breadcrumb = page.breadcrumb?.trim() || undefined;

    const result = await this.runTx(['bookmarks'], 'readwrite', async (tx) => {
      const store = tx.objectStore('bookmarks');
      const existing = (await idbRequest(store.getAll())) as ReadingPageItem[];
      const match = existing.find((item) => item.url === url);

      if (match) {
        await idbRequest(store.delete(url));
        const remaining = sortByCreatedDesc(existing.filter((item) => item.url !== url));
        return { bookmarked: false, bookmarks: remaining };
      }

      // Evict earliest bookmarked items if we are at or above capacity.
      const byOldest = [...existing].sort((a, b) => a.createdAt - b.createdAt || a.url.localeCompare(b.url));
      const evictCount = Math.max(0, byOldest.length - MAX_BOOKMARKS + 1);
      const evictedUrls = new Set(byOldest.slice(0, evictCount).map((item) => item.url));

      for (const oldUrl of evictedUrls) {
        await idbRequest(store.delete(oldUrl));
      }

      const entry: ReadingPageItem = {
        url,
        title,
        ...(breadcrumb ? { breadcrumb } : {}),
        createdAt: now,
        updatedAt: now,
      };
      await idbRequest(store.put(entry));

      const next = sortByCreatedDesc([
        ...existing.filter((item) => !evictedUrls.has(item.url)),
        entry,
      ]).slice(0, MAX_BOOKMARKS);

      return { bookmarked: true, bookmarks: next };
    });

    this.broadcastChange();
    return result;
  }

  async removeBookmark(urlInput: string): Promise<ReadingPageItem[]> {
    const url = normalizeDocUrl(urlInput);
    const remaining = await this.runTx(['bookmarks'], 'readwrite', async (tx) => {
      const store = tx.objectStore('bookmarks');
      await idbRequest(store.delete(url));
      const all = (await idbRequest(store.getAll())) as ReadingPageItem[];
      return sortByCreatedDesc(all).slice(0, MAX_BOOKMARKS);
    });
    this.broadcastChange();
    return remaining;
  }

  /**
   * Record a visit to a documentation page. Keeps at most MAX_RECENTS (5) items,
   * ordered by most recently visited first.
   */
  async recordRecent(page: ReadingPageInput, now = Date.now()): Promise<ReadingPageItem[]> {
    const url = normalizeDocUrl(page.url);
    const title = page.title.trim() || url;
    const breadcrumb = page.breadcrumb?.trim() || undefined;

    const next = await this.runTx(['recents'], 'readwrite', async (tx) => {
      const store = tx.objectStore('recents');
      const existing = (await idbRequest(store.getAll())) as ReadingPageItem[];
      const match = existing.find((item) => item.url === url);

      const entry: ReadingPageItem = {
        url,
        title,
        ...(breadcrumb ? { breadcrumb } : {}),
        createdAt: match?.createdAt ?? now,
        updatedAt: now,
      };
      await idbRequest(store.put(entry));

      const merged = sortByUpdatedDesc([
        ...existing.filter((item) => item.url !== url),
        entry,
      ]);

      if (merged.length > MAX_RECENTS) {
        for (const stale of merged.slice(MAX_RECENTS)) {
          await idbRequest(store.delete(stale.url));
        }
      }

      return merged.slice(0, MAX_RECENTS);
    });

    this.broadcastChange();
    return next;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.channel?.close();
    this.channel = null;
    this.listeners.clear();
    this.db.close();
  }
}
