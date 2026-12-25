# Personal Site (`vidm.ar`)

Static personal portfolio built with **Astro**, **Tailwind CSS v4**, and **MDX**. Designed to deploy cleanly to **GitHub Pages** with zero CMS overhead.

## Commands

```bash
npm install
npm run dev      # http://localhost:4321
npm run check    # Astro + TypeScript diagnostics
npm run build    # Static output in ./dist
npm run preview  # Preview the production build locally
```

## Updating content

- **Profile, bio, links, timeline:** edit `src/data/profile.ts`.
- **Work entries:** add or edit `.md` / `.mdx` files in `src/content/work/`.
- **Thoughts (articles, reflections, papers, labs, resources):** add or edit `.md` / `.mdx` files in `src/content/thoughts/`.
- **Drafts / placeholders:** set `draft: true` in frontmatter to hide an entry without deleting it.
- **`/llms.txt`:** automatically generated on every build from `src/data/profile.ts`, `work`, and `thoughts` (excluding `draft`, `placeholder`, and `comingSoon` items).

## Deploying to GitHub Pages

1. Push this repo to GitHub with `main` as the default branch.
2. Go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. The workflow in `.github/workflows/deploy.yml` builds and publishes on every push to `main`.
4. If deploying to a custom domain (`vidm.ar`), add `public/CNAME` containing `vidm.ar` and configure DNS records with your registrar.
