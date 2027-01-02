import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import tailwindcss from '@tailwindcss/vite';

import sitemap from '@astrojs/sitemap';

// Derive each URL's lastmod from frontmatter dates (year/month/end/role start-end);
// the sitemap integration does not emit lastmod on its own.
function collectLastmod() {
  const dates = new Map();
  let latest = '';
  const sources = [
    { kind: 'thoughts', dir: 'src/content/thoughts' },
    { kind: 'work', dir: 'src/content/work' },
  ];

  const maxDate = (frontmatter) => {
    const found = [];
    const ym = frontmatter.match(/^year:\s*"?(\d{4})"?\s*$/m);
    const mo = frontmatter.match(/^month:\s*"?(\d{2})"?\s*$/m);
    if (ym && mo) found.push(`${ym[1]}-${mo[1]}`);
    for (const match of frontmatter.matchAll(/(?:start|end):\s*"?(\d{4})\.(\d{2})"?/g)) {
      found.push(`${match[1]}-${match[2]}`);
    }
    return found.sort().pop();
  };

  for (const { kind, dir } of sources) {
    const abs = path.resolve(dir);
    if (!fs.existsSync(abs)) continue;
    for (const file of fs.readdirSync(abs)) {
      if (!/\.(md|mdx)$/.test(file)) continue;
      const raw = fs.readFileSync(path.join(abs, file), 'utf8');
      const fm = raw.match(/^---\n([\s\S]*?)\n---/);
      if (!fm) continue;
      const last = maxDate(fm[1]);
      if (!last) continue;
      const key = `/${kind}/${file.replace(/\.(md|mdx)$/, '')}/`;
      const value = `${last}-01`;
      dates.set(key, value);
      if (value > latest) latest = value;
    }
  }
  if (latest) dates.set('/', latest);
  return dates;
}

const lastmodByPath = collectLastmod();

export default defineConfig({
  site: 'https://vidm.ar',
  output: 'static',
  integrations: [
    mdx(),
    sitemap({
      serialize(item) {
        const lastmod = lastmodByPath.get(new URL(item.url).pathname);
        return lastmod ? { ...item, lastmod } : item;
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});

