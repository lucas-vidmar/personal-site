import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const workRole = z.object({
  title: z.string(),
  start: z.string(),
  end: z.string().optional(),
});

const work = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/work' }),
  schema: z.object({
    title: z.string(),
    subtitle: z.string(),
    seoTitle: z.string().optional(),
    year: z.string().optional(),
    month: z.string().optional(),
    end: z.string().optional(),
    order: z.number().default(100),
    ongoing: z.boolean().default(false),
    comingSoon: z.boolean().default(false),
    placeholder: z.boolean().default(false),
    draft: z.boolean().default(false),
    summary: z.string(),
    roles: z.array(workRole).default([]),
  }),
});

const thoughts = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/thoughts' }),
  schema: z.object({
    title: z.string(),
    type: z.enum(['article', 'reflection', 'paper', 'lab', 'project', 'resource']),
    year: z.string(),
    month: z.string(),
    order: z.number().default(100),
    placeholder: z.boolean().default(false),
    draft: z.boolean().default(false),
    summary: z.string(),
  }),
});

export const collections = { work, thoughts };
