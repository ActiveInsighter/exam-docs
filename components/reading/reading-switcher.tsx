'use client';

import { useState } from 'react';
import Link from 'fumadocs-core/link';
import {
  BookmarkIcon,
  ChevronDownIcon,
  ClockIcon,
  FileTextIcon,
  XIcon,
} from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { MAX_BOOKMARKS, MAX_RECENTS, normalizeDocUrl, type ReadingPageItem } from '@/lib/reading-store';
import { cn } from '@/lib/utils';
import { useCurrentDocPage, useReading } from './reading-provider';

function formatRelativeTime(timestamp: number): string {
  const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSeconds < 60) return '刚刚';
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes} 分钟前`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} 小时前`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays} 天前`;
  return new Date(timestamp).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
}

interface PageRowProps {
  item: ReadingPageItem;
  active: boolean;
  onSelect: () => void;
  onRemoveBookmark?: (url: string) => void;
  trailingText?: string;
}

function PageRow({ item, active, onSelect, onRemoveBookmark, trailingText }: PageRowProps) {
  return (
    <div className="group/row relative flex items-center gap-1 rounded-lg">
      <Link
        href={item.url}
        onClick={onSelect}
        className={cn(
          'flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 py-2 text-start outline-none transition-colors duration-150',
          active
            ? 'bg-(--ui-fill-active) text-foreground'
            : 'text-foreground/90 hover:bg-(--ui-fill-hover) focus-visible:bg-(--ui-fill-hover)',
          onRemoveBookmark && 'pe-8',
        )}
      >
        <FileTextIcon
          className={cn(
            'size-3.5 shrink-0 transition-colors',
            active ? 'text-primary' : 'text-muted-foreground',
          )}
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[0.8125rem] font-medium leading-snug">
              {item.title}
            </span>
            {active ? (
              <span className="shrink-0 rounded-full bg-primary/12 px-1.5 py-0.5 text-[0.625rem] font-medium leading-none text-primary">
                当前
              </span>
            ) : null}
          </span>
          {item.breadcrumb ? (
            <span className="mt-0.5 block truncate text-[0.6875rem] leading-tight text-muted-foreground">
              {item.breadcrumb}
            </span>
          ) : null}
        </span>
        {trailingText ? (
          <span className="shrink-0 text-[0.6875rem] tabular-nums text-muted-foreground">
            {trailingText}
          </span>
        ) : null}
      </Link>
      {onRemoveBookmark ? (
        <button
          type="button"
          aria-label={`取消收藏 ${item.title}`}
          title="取消收藏"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onRemoveBookmark(item.url);
          }}
          className="absolute end-1.5 top-1/2 -translate-y-1/2 flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-70 transition-all hover:bg-(--ui-fill-strong) hover:text-foreground hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:opacity-0 md:group-hover/row:opacity-100"
        >
          <XIcon className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export function ReadingSwitcher({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const currentPage = useCurrentDocPage();
  const { bookmarks, recents, isBookmarked, toggleBookmark, removeBookmark } = useReading();

  const currentUrl = normalizeDocUrl(currentPage.url);
  const currentBookmarked = isBookmarked(currentUrl);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={`当前页面：${currentPage.title}，点击打开收藏与最近阅读`}
        data-reading-switcher=""
        className={cn(
          'inline-flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors duration-150 outline-none select-none',
          'focus-visible:ring-2 focus-visible:ring-ring',
          open
            ? 'bg-(--ui-fill-active) text-foreground'
            : 'text-foreground/90 hover:bg-(--ui-fill-hover) hover:text-foreground',
          className,
        )}
      >
        {currentBookmarked ? (
          <BookmarkIcon className="size-3.5 shrink-0 fill-amber-500 text-amber-500" />
        ) : null}
        <span className="truncate">{currentPage.title}</span>
        <ChevronDownIcon
          className={cn(
            'size-3.5 shrink-0 text-muted-foreground transition-transform duration-200',
            open && 'rotate-180 text-foreground',
          )}
        />
      </PopoverTrigger>

      <PopoverContent
        align="center"
        sideOffset={8}
        data-reading-menu=""
        className="w-84 max-w-[calc(100vw-1rem)] p-2"
      >
        {/* 收藏的页面（最多 5 个） */}
        <section aria-label="收藏的页面">
          <div className="flex items-center justify-between gap-2 px-2 py-1">
            <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <BookmarkIcon className="size-3.5 text-amber-500" />
              <span>收藏</span>
              <span className="tabular-nums text-[0.6875rem] opacity-75">
                {bookmarks.length}/{MAX_BOOKMARKS}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void toggleBookmark(currentPage)}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[0.6875rem] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                currentBookmarked
                  ? 'bg-amber-500/12 text-amber-600 hover:bg-amber-500/20 dark:text-amber-400'
                  : 'bg-(--ui-fill) text-muted-foreground hover:bg-(--ui-fill-hover) hover:text-foreground',
              )}
            >
              <BookmarkIcon
                className={cn('size-3', currentBookmarked && 'fill-current')}
              />
              <span>{currentBookmarked ? '已收藏' : '收藏本页'}</span>
            </button>
          </div>

          {bookmarks.length > 0 ? (
            <div className="mt-0.5 flex flex-col gap-0.5">
              {bookmarks.map((item) => (
                <PageRow
                  key={item.url}
                  item={item}
                  active={item.url === currentUrl}
                  onSelect={() => setOpen(false)}
                  onRemoveBookmark={(url) => void removeBookmark(url)}
                />
              ))}
            </div>
          ) : (
            <p className="px-2.5 py-2.5 text-xs text-muted-foreground">
              暂无收藏页面，最多保存 {MAX_BOOKMARKS} 个（超出将自动取消最早收藏）
            </p>
          )}
        </section>

        <div className="my-1.5 h-px bg-(--ui-fill-strong)" role="separator" />

        {/* 最近阅读（最多 5 个） */}
        <section aria-label="最近阅读">
          <div className="flex items-center justify-between gap-2 px-2 py-1">
            <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <ClockIcon className="size-3.5" />
              <span>最近阅读</span>
              <span className="tabular-nums text-[0.6875rem] opacity-75">
                {recents.length}/{MAX_RECENTS}
              </span>
            </div>
          </div>

          {recents.length > 0 ? (
            <div className="mt-0.5 flex flex-col gap-0.5">
              {recents.map((item) => (
                <PageRow
                  key={item.url}
                  item={item}
                  active={item.url === currentUrl}
                  onSelect={() => setOpen(false)}
                  trailingText={item.url === currentUrl ? undefined : formatRelativeTime(item.updatedAt)}
                />
              ))}
            </div>
          ) : (
            <p className="px-2.5 py-2.5 text-xs text-muted-foreground">
              暂无最近阅读记录
            </p>
          )}
        </section>
      </PopoverContent>
    </Popover>
  );
}
