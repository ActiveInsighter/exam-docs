'use client';

import type { ComponentProps } from 'react';
import { DocsLayout, useSpaciousLayout, type DocsLayoutProps } from 'fumadocs-ui/layouts/spacious';
import Link from 'fumadocs-core/link';
import { SidebarTrigger } from 'fumadocs-ui/components/sidebar/base';
import { SidebarIcon } from 'lucide-react';
import { AccountMenu } from '@/components/account';
import {
  ReadingProvider,
  ReadingSwitcher,
  ReadingVisitTracker,
  StudyOptionsMenu,
} from '@/components/reading';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

function DesktopIconLinks({ className }: { className?: string }) {
  const { menuItems } = useSpaciousLayout();
  return (
    <>
      {menuItems.map((item, i) =>
        item.type === 'icon' ? (
          <Link
            key={i}
            href={item.url}
            external={item.external}
            aria-label={item.label}
            className={cn(buttonVariants({ variant: 'ghost', size: 'icon-sm' }), className)}
          >
            {item.icon}
          </Link>
        ) : null,
      )}
    </>
  );
}

// The Fumadocs `actions` slot is the top-right toolbar (account, GitHub, options menu).
// We also place the centered page switcher in the desktop header bar here.
function StudyHeaderActions({ className, ...props }: ComponentProps<'div'>) {
  return (
    <>
      <ReadingVisitTracker />
      <ReadingSwitcher className="hidden md:inline-flex md:absolute md:left-1/2 md:-translate-x-1/2 md:max-w-[min(22rem,32cqw)]" />
      <div className={cn('flex items-center gap-1', className)} {...props}>
        <AccountMenu />
        <div className="flex items-center gap-0.5 rounded-lg bg-fd-background">
          <DesktopIconLinks className="text-fd-muted-foreground max-lg:hidden" />
          <StudyOptionsMenu />
        </div>
      </div>
    </>
  );
}

// Mobile top bar: brand on left, bookmark/recent switcher in center (does not open sidebar),
// account / search / more menu / sidebar trigger on right.
function StudyMobileHeader({ className, ...props }: ComponentProps<'header'>) {
  const { slots } = useSpaciousLayout();
  return (
    <header
      id="nd-subnav"
      className={cn(
        'sticky top-(--fd-banner-height,0px) z-30 [grid-area:header] flex h-(--fd-header-height) items-center gap-1 bg-fd-card ps-3.5 pe-2 md:hidden',
        className,
      )}
      {...props}
    >
      <slots.navTitle className="inline-flex shrink-0 items-center gap-2 font-semibold" />
      <ReadingSwitcher className="mx-auto min-w-0 flex-1 max-w-[52vw]" />
      <AccountMenu />
      {slots.searchTrigger ? <slots.searchTrigger.sm hideIfDisabled className="p-2" /> : null}
      <StudyOptionsMenu />
      <SidebarTrigger aria-label="打开导航" className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}>
        <SidebarIcon />
      </SidebarTrigger>
    </header>
  );
}

// Spacious layout (the one fumadocs.dev uses): `root: true` folders become the
// sidebar tab dropdown.
export function StudyDocsLayout(props: DocsLayoutProps) {
  return (
    <ReadingProvider>
      <DocsLayout
        {...props}
        sidebar={{ defaultOpenLevel: 0 }}
        slots={{ header: StudyMobileHeader, actions: StudyHeaderActions, ...props.slots }}
      />
    </ReadingProvider>
  );
}
