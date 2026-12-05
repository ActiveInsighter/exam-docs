export const MAX_BOOKMARKS = 5;
export const MAX_RECENTS = 5;

export interface ReadingPageInput {
  url: string;
  title: string;
  breadcrumb?: string;
}

export interface ReadingPageItem {
  url: string;
  title: string;
  breadcrumb?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ReadingState {
  bookmarks: ReadingPageItem[];
  recents: ReadingPageItem[];
  ready: boolean;
}
