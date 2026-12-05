'use client';

import type { MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { Menu } from '@base-ui/react/menu';
import Link from 'fumadocs-core/link';
import { useSpaciousLayout } from 'fumadocs-ui/layouts/spacious';
import {
  ArrowUpRightIcon,
  BookmarkIcon,
  EllipsisIcon,
  MonitorIcon,
  MoonIcon,
  SunIcon,
  SunMoonIcon,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useCurrentDocPage, useReading } from './reading-provider';

const popupClass =
  'flex flex-col max-h-(--available-height) overflow-y-auto rounded-2xl border bg-fd-popover text-sm text-fd-popover-foreground shadow-lg outline-none origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] data-starting-style:opacity-0 data-starting-style:scale-95 data-ending-style:opacity-0 data-ending-style:scale-97 data-ending-style:duration-100 motion-reduce:transition-none';

const itemClass =
  'flex w-full min-h-9 cursor-default items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start outline-none transition-colors duration-100 data-highlighted:bg-fd-accent data-highlighted:text-fd-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0';

const themes = [
  ['system', MonitorIcon, '0deg', '跟随系统'],
  ['light', SunIcon, '-90deg', '浅色模式'],
  ['dark', MoonIcon, '40deg', '深色模式'],
] as const;

function ThemeSegments() {
  const { theme, setTheme } = useTheme();
  const index = themes.findIndex(([key]) => key === theme);

  function onPick(e: MouseEvent<HTMLElement>, turn: string) {
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    e.currentTarget.firstElementChild?.animate(
      [
        { rotate: turn, scale: 0.6 },
        { rotate: '0deg', scale: 1 },
      ],
      { duration: 520, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' },
    );
  }

  return (
    <Menu.RadioGroup
      value={theme}
      onValueChange={(value) => {
        const doc = document as Document & { startViewTransition?: (cb: () => void) => void };
        if (doc.startViewTransition) {
          doc.startViewTransition(() => flushSync(() => setTheme(value)));
        } else {
          setTheme(value);
        }
      }}
      aria-label="切换外观主题"
      className="relative flex rounded-full border bg-fd-secondary p-0.5"
    >
      {index !== -1 ? (
        <span
          aria-hidden="true"
          className="absolute top-0.5 start-0.5 size-7 rounded-full bg-fd-background shadow-sm ring-1 ring-fd-border translate-x-[calc(var(--index)*100%)] rtl:-translate-x-[calc(var(--index)*100%)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
          style={{ '--index': index } as React.CSSProperties}
        />
      ) : null}
      {themes.map(([key, Icon, turn, label]) => (
        <Menu.RadioItem
          key={key}
          value={key}
          aria-label={label}
          className={cn(
            'relative flex size-7 items-center justify-center rounded-full outline-none transition-colors duration-150 hover:text-fd-foreground focus-visible:ring-2 focus-visible:ring-fd-ring data-highlighted:text-fd-foreground [&_svg]:size-3.5',
            key === theme
              ? 'text-fd-foreground'
              : 'text-fd-muted-foreground data-highlighted:bg-fd-accent',
          )}
          onClick={(e) => onPick(e, turn)}
        >
          <Icon />
        </Menu.RadioItem>
      ))}
    </Menu.RadioGroup>
  );
}

/**
 * Top-right "更多" (`...`) menu for documentation pages.
 * Places "收藏本页" at the top of the menu, followed by theme switching and icon links.
 */
export function StudyOptionsMenu({ className }: { className?: string }) {
  const { slots, menuItems } = useSpaciousLayout();
  const currentPage = useCurrentDocPage();
  const { isBookmarked, toggleBookmark } = useReading();
  const bookmarked = isBookmarked(currentPage.url);
  const iconLinks = menuItems.filter((item) => item.type === 'icon');

  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label="更多菜单"
        data-options-menu=""
        className={cn(
          buttonVariants({ variant: 'ghost', size: 'icon-sm' }),
          'relative text-fd-muted-foreground data-popup-open:bg-fd-accent data-popup-open:text-fd-accent-foreground',
          className,
        )}
      >
        <EllipsisIcon />
        {bookmarked ? (
          <span
            aria-hidden="true"
            className="absolute top-1 end-1 size-1.5 rounded-full bg-amber-500"
          />
        ) : null}
      </Menu.Trigger>

      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={8} positionMethod="fixed" className="z-50">
          <Menu.Popup className={cn(popupClass, 'w-64 *:not-first:border-t')}>
            {/* Top section: Bookmark current page */}
            <div className="flex flex-col p-1">
              <Menu.Item
                className={itemClass}
                onClick={() => void toggleBookmark(currentPage)}
              >
                <BookmarkIcon
                  className={cn(
                    bookmarked
                      ? 'fill-amber-500 text-amber-500'
                      : 'text-fd-muted-foreground',
                  )}
                />
                <span className="flex-1">
                  {bookmarked ? '取消收藏本页' : '收藏本页'}
                </span>
                {bookmarked ? (
                  <span className="rounded-full bg-amber-500/12 px-1.5 py-0.5 text-[0.6875rem] font-medium text-amber-600 dark:text-amber-400">
                    已收藏
                  </span>
                ) : null}
              </Menu.Item>
            </div>

            {/* Theme switcher */}
            {slots.themeSwitch ? (
              <div className="flex flex-col p-1">
                <div className="flex items-center gap-3 py-1 ps-2.5 pe-1">
                  <SunMoonIcon className="size-4 text-fd-muted-foreground" />
                  <span aria-hidden="true" className="flex-1">
                    外观主题
                  </span>
                  <ThemeSegments />
                </div>
              </div>
            ) : null}

            {/* Icon links on smaller viewports */}
            {iconLinks.length > 0 ? (
              <div className="flex flex-col p-1 lg:hidden">
                {iconLinks.map((item, i) => (
                  <Menu.LinkItem
                    key={i}
                    closeOnClick
                    render={<Link href={item.url} external={item.external} />}
                    className={itemClass}
                  >
                    <span className="flex size-4 items-center justify-center">
                      {item.icon}
                    </span>
                    <span className="flex-1">{item.text}</span>
                    {item.external ? (
                      <ArrowUpRightIcon className="text-fd-muted-foreground" />
                    ) : null}
                  </Menu.LinkItem>
                ))}
              </div>
            ) : null}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
