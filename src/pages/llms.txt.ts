import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { profile } from '../data/profile';

export const GET: APIRoute = async ({ site }) => {
  const origin = (site?.toString() ?? profile.siteUrl).replace(/\/$/, '');

  const work = (
    await getCollection('work', ({ data }) => !data.draft && !data.placeholder && !data.comingSoon)
  ).sort((a, b) => a.data.order - b.data.order);

  const thoughts = (
    await getCollection('thoughts', ({ data }) => !data.draft && !data.placeholder)
  ).sort((a, b) => {
    const dateCmp = `${b.data.year}${b.data.month}`.localeCompare(`${a.data.year}${a.data.month}`);
    return dateCmp !== 0 ? dateCmp : a.data.order - b.data.order;
  });

  const lines: string[] = [
    `# ${profile.name}`,
    '',
    `> ${profile.description}`,
    '',
    profile.bioIntro,
    '',
    profile.bioBackground,
    '',
    '## Contact',
    '',
    `- Email: ${profile.email}`,
    ...profile.socials
      .filter((s) => !s.placeholder)
      .map((s) => `- ${s.label}: ${s.href}`),
    '',
    '## Timeline',
    '',
    ...profile.timeline
      .filter((t) => !t.placeholder)
      .map((t) => `- ${t.year}: ${t.text}`),
    '',
    '## Education',
    '',
    ...profile.education.map((e) => `- ${e.degree}, ${e.institution} (${e.year}): ${e.notes}`),
    '',
    '## Certifications & Awards',
    '',
    ...profile.certifications.map((c) => `- ${c}`),
    '',
    '## Languages',
    '',
    ...profile.languages.map((l) => `- ${l}`),
    '',
    '## Work',
    '',
    ...work.map((entry) => {
      const date = [entry.data.year, entry.data.month].filter(Boolean).join('.');
      const range = entry.data.end ? `${date} – ${entry.data.end}` : date;
      const ongoing = entry.data.ongoing ? ' (ongoing)' : '';
      const roleLine =
        entry.data.roles.length > 0
          ? entry.data.roles
              .map((role) => `${role.title} (${role.start} – ${role.end ?? 'present'})`)
              .join(' → ')
          : `${entry.data.subtitle}${ongoing} [${range}]`;
      return `- [${entry.data.title}](${origin}/work/${entry.id}) — ${roleLine}: ${entry.data.summary}`;
    }),
  ];

  if (thoughts.length > 0) {
    lines.push(
      '',
      '## Thoughts',
      '',
      ...thoughts.map(
        (entry) =>
          `- [${entry.data.title}](${origin}/thoughts/${entry.id}) (${entry.data.type}, ${entry.data.year}.${entry.data.month}): ${entry.data.summary}`
      )
    );
  }

  lines.push('');

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
    },
  });
};
