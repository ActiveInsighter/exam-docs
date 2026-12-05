import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_BOOKMARKS, MAX_RECENTS, ReadingDatabase, normalizeDocUrl } from '@/lib/reading-store';

describe('reading-store (IndexedDB)', () => {
  const dbs: ReadingDatabase[] = [];

  afterEach(() => {
    while (dbs.length > 0) {
      dbs.pop()?.close();
    }
  });

  async function openTestDb() {
    const db = await ReadingDatabase.open({
      name: `reading-test-${Math.random().toString(36).slice(2)}`,
      indexedDB: new IDBFactory(),
      broadcast: false,
    });
    dbs.push(db);
    return db;
  }

  it('normalizes doc URLs consistently', () => {
    expect(normalizeDocUrl('/docs/math/intro/')).toBe('/docs/math/intro');
    expect(normalizeDocUrl('/docs/math/intro#section')).toBe('/docs/math/intro');
    expect(normalizeDocUrl('/docs/math/intro/?tab=1')).toBe('/docs/math/intro');
    expect(normalizeDocUrl('/')).toBe('/');
  });

  it('toggles bookmarks and enforces max 5 by removing earliest bookmarked page', async () => {
    const db = await openTestDb();

    for (let i = 1; i <= 5; i++) {
      const res = await db.toggleBookmark(
        { url: `/docs/p${i}`, title: `Page ${i}`, breadcrumb: '数学' },
        1000 + i * 10,
      );
      expect(res.bookmarked).toBe(true);
      expect(res.bookmarks).toHaveLength(i);
    }

    // Adding a 6th bookmark automatically evicts the earliest one (Page 1).
    const res6 = await db.toggleBookmark(
      { url: '/docs/p6/', title: 'Page 6', breadcrumb: '数学' },
      2000,
    );
    expect(res6.bookmarked).toBe(true);
    expect(res6.bookmarks).toHaveLength(MAX_BOOKMARKS);
    expect(res6.bookmarks.map((item) => item.url)).toEqual([
      '/docs/p6',
      '/docs/p5',
      '/docs/p4',
      '/docs/p3',
      '/docs/p2',
    ]);

    // Toggling an existing bookmark removes it.
    const unbookmark = await db.toggleBookmark({ url: '/docs/p4', title: 'Page 4' }, 3000);
    expect(unbookmark.bookmarked).toBe(false);
    expect(unbookmark.bookmarks.map((item) => item.url)).toEqual([
      '/docs/p6',
      '/docs/p5',
      '/docs/p3',
      '/docs/p2',
    ]);
  });

  it('records recent reading pages, updates timestamp on revisit, and caps at 5', async () => {
    const db = await openTestDb();

    for (let i = 1; i <= 6; i++) {
      await db.recordRecent({ url: `/docs/r${i}`, title: `Recent ${i}` }, 1000 + i * 10);
    }

    let recents = await db.getRecents();
    expect(recents).toHaveLength(MAX_RECENTS);
    expect(recents.map((item) => item.url)).toEqual([
      '/docs/r6',
      '/docs/r5',
      '/docs/r4',
      '/docs/r3',
      '/docs/r2',
    ]);

    // Revisiting r3 moves it to the top without duplicating.
    recents = await db.recordRecent({ url: '/docs/r3/', title: 'Recent 3' }, 5000);
    expect(recents).toHaveLength(MAX_RECENTS);
    expect(recents.map((item) => item.url)).toEqual([
      '/docs/r3',
      '/docs/r6',
      '/docs/r5',
      '/docs/r4',
      '/docs/r2',
    ]);
  });
});
