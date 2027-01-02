import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { profile } from '../data/profile';

const esc = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const GET: APIRoute = async ({ site }) => {
  const origin = (site?.toString() ?? profile.siteUrl).replace(/\/$/, '');

  const thoughts = (
    await getCollection('thoughts', ({ data }) => !data.draft && !data.placeholder)
  ).sort((a, b) => {
    const dateCmp = `${b.data.year}${b.data.month}`.localeCompare(`${a.data.year}${a.data.month}`);
    return dateCmp !== 0 ? dateCmp : a.data.order - b.data.order;
  });

  const toDate = (year: string, month: string) => new Date(`${year}-${month}-01T00:00:00Z`);
  const latest = thoughts.length > 0 ? toDate(thoughts[0].data.year, thoughts[0].data.month) : new Date();

  const items = thoughts.map((entry) => {
    const { title, summary, year, month } = entry.data;
    const link = `${origin}/thoughts/${entry.id}/`;
    return [
      '    <item>',
      `      <title>${esc(title)}</title>`,
      `      <link>${link}</link>`,
      `      <guid isPermaLink="true">${link}</guid>`,
      `      <pubDate>${toDate(year, month).toUTCString()}</pubDate>`,
      `      <description>${esc(summary)}</description>`,
      '    </item>',
    ].join('\n');
  });

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${esc(profile.name)} — Thoughts</title>`,
    `    <link>${origin}/</link>`,
    `    <atom:link href="${origin}/feed.xml" rel="self" type="application/rss+xml" />`,
    `    <description>${esc(profile.description)}</description>`,
    '    <language>en</language>',
    `    <lastBuildDate>${latest.toUTCString()}</lastBuildDate>`,
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
    },
  });
};
