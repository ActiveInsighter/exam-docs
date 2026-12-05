'use client';

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'fumadocs-core/framework';
import { useTreePath } from 'fumadocs-ui/contexts/tree';
import {
  ReadingDatabase,
  normalizeDocUrl,
  type ReadingPageInput,
  type ReadingPageItem,
} from '@/lib/reading-store';

interface ReadingContextValue {
  bookmarks: ReadingPageItem[];
  recents: ReadingPageItem[];
  ready: boolean;
  isBookmarked: (url: string) => boolean;
  toggleBookmark: (page: ReadingPageInput) => Promise<boolean>;
  removeBookmark: (url: string) => Promise<void>;
  recordRecent: (page: ReadingPageInput) => Promise<void>;
}

const ReadingContext = createContext<ReadingContextValue | null>(null);

export function ReadingProvider({ children }: { children: ReactNode }) {
  const [bookmarks, setBookmarks] = useState<ReadingPageItem[]>([]);
  const [recents, setRecents] = useState<ReadingPageItem[]>([]);
  const [ready, setReady] = useState(false);
  const dbRef = useRef<ReadingDatabase | null>(null);
  const pendingRef = useRef<Promise<ReadingDatabase | null> | null>(null);

  const ensureDb = useCallback(async (): Promise<ReadingDatabase | null> => {
    if (dbRef.current) return dbRef.current;
    if (typeof window === 'undefined' || !('indexedDB' in window)) return null;
    if (!pendingRef.current) {
      pendingRef.current = ReadingDatabase.open()
        .then((db) => {
          dbRef.current = db;
          return db;
        })
        .catch(() => null);
    }
    return pendingRef.current;
  }, []);

  const refresh = useCallback(async (db: ReadingDatabase) => {
    try {
      const next = await db.getAll();
      setBookmarks(next.bookmarks);
      setRecents(next.recents);
    } catch {
      // Ignore transient read errors.
    }
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    void ensureDb().then(async (db) => {
      if (!active) {
        db?.close();
        return;
      }
      if (!db) {
        setReady(true);
        return;
      }
      unsubscribe = db.subscribe(() => {
        if (active) void refresh(db);
      });
      await refresh(db);
      if (active) setReady(true);
    });

    return () => {
      active = false;
      unsubscribe?.();
      dbRef.current?.close();
      dbRef.current = null;
      pendingRef.current = null;
    };
  }, [ensureDb, refresh]);

  const isBookmarked = useCallback(
    (url: string) => {
      const normalized = normalizeDocUrl(url);
      return bookmarks.some((item) => item.url === normalized);
    },
    [bookmarks],
  );

  const toggleBookmark = useCallback(
    async (page: ReadingPageInput) => {
      const db = await ensureDb();
      if (!db) return false;
      const res = await db.toggleBookmark(page);
      setBookmarks(res.bookmarks);
      return res.bookmarked;
    },
    [ensureDb],
  );

  const removeBookmark = useCallback(
    async (url: string) => {
      const db = await ensureDb();
      if (!db) return;
      const next = await db.removeBookmark(url);
      setBookmarks(next);
    },
    [ensureDb],
  );

  const recordRecent = useCallback(
    async (page: ReadingPageInput) => {
      const db = await ensureDb();
      if (!db) return;
      const next = await db.recordRecent(page);
      setRecents(next);
    },
    [ensureDb],
  );

  const value = useMemo<ReadingContextValue>(
    () => ({
      bookmarks,
      recents,
      ready,
      isBookmarked,
      toggleBookmark,
      removeBookmark,
      recordRecent,
    }),
    [bookmarks, recents, ready, isBookmarked, toggleBookmark, removeBookmark, recordRecent],
  );

  return <ReadingContext value={value}>{children}</ReadingContext>;
}

export function useReading(): ReadingContextValue {
  const ctx = use(ReadingContext);
  if (!ctx) {
    throw new Error('useReading must be used within a ReadingProvider');
  }
  return ctx;
}

function extractNodeName(name: unknown): string {
  if (typeof name === 'string') return name.trim();
  if (typeof name === 'number') return String(name);
  return '';
}

/**
 * Resolves the current documentation page's URL, title and breadcrumb from Fumadocs'
 * TreeContext, falling back to `document.title` when needed.
 */
export function useCurrentDocPage(): ReadingPageInput {
  const pathname = usePathname();
  const treePath = useTreePath();
  const normalizedUrl = normalizeDocUrl(pathname);

  return useMemo(() => {
    const last = treePath.at(-1);
    const pageNode = last?.type === 'page' ? last : undefined;
    const nodeTitle = pageNode ? extractNodeName(pageNode.name) : '';
    const folders = treePath
      .slice(0, pageNode ? -1 : treePath.length)
      .map((node) => extractNodeName(node.name))
      .filter(Boolean);

    let fallbackTitle = nodeTitle;
    if (!fallbackTitle && typeof document !== 'undefined') {
      fallbackTitle = document.title.replace(/\s*[|·\-–]\s*Exam Docs\s*$/i, '').trim();
    }

    const title = fallbackTitle || normalizedUrl;
    const dedupedFolders =
      folders.length > 0 && folders[folders.length - 1] === title
        ? folders.slice(0, -1)
        : folders;

    return {
      url: pageNode?.url ? normalizeDocUrl(pageNode.url) : normalizedUrl,
      title,
      breadcrumb: dedupedFolders.length > 0 ? dedupedFolders.join(' / ') : undefined,
    };
  }, [normalizedUrl, treePath]);
}

/**
 * Records visits to documentation pages into the local `recents` store.
 * Must be rendered inside `DocsLayout` (so `TreeContext` is available).
 */
export function ReadingVisitTracker() {
  const { recordRecent } = useReading();
  const currentPage = useCurrentDocPage();
  const lastRecordedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!currentPage.url.startsWith('/docs')) return;
    const signature = `${currentPage.url}::${currentPage.title}`;
    if (lastRecordedRef.current === signature) return;
    lastRecordedRef.current = signature;
    void recordRecent(currentPage);
  }, [currentPage, recordRecent]);

  return null;
}
