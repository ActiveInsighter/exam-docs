import { docs } from 'collections/dynamic';
import { loader } from 'fumadocs-core/source';
import { getShortDocSlugs } from './doc-paths.mjs';

export const source = loader({
  baseUrl: '/docs',
  source: docs.toFumadocsSource(),
  slugs: (file) => getShortDocSlugs(file.path),
  plugins: ({ typedPlugin }) => [
    typedPlugin({
      name: 'collapsed-sidebar-folders',
      transformPageTree: {
        folder(node) {
          node.defaultOpen = false;
          return node;
        },
      },
    }),
  ],
});
