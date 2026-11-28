# Elitex Interior — Website + CMS

Luxury interior design website for **Elitex Interior** (Abuja, Nigeria). The public site
is static HTML/CSS/JavaScript, with a Next.js CMS on Vercel and Neon PostgreSQL for
durable drafts, published content, accounts, and sessions. Cloudinary hosts media.

---

## Project structure

```
├── index.html            Homepage (hydrated from content.json)
├── project.html          Showcase gallery 1
├── project2.html         Showcase gallery 2 (extended)
├── reviews.html          Client reviews & testimonials
├── content/
│   └── content.json      Published fallback snapshot and GitHub publishing payload
├── js/
│   └── site.js           Public runtime: hydration, lazy loading, Cloudinary
│                         optimization, SEO injection, live-preview bridge
├── css/
│   └── site.css          Shared public styles (skeletons, lazy media)
├── cms/                  Next.js CMS/API, Neon schema, auth and publishing
├── admin/                ★ Admin Dashboard (open /admin/ in your browser)
│   ├── index.html        App shell (login, sidebar, topbar, palette)
│   ├── css/admin.css     Design system
│   └── js/
│       ├── core.js       DOM helpers, toasts, modals
│       ├── auth.js       Accounts, sessions, roles, encrypted secrets
│       ├── store.js      Draft/published state, versions, audit log
│       ├── api.js        Cloudinary uploads + GitHub publishing
│       ├── views.js      Every editor screen
│       └── app.js        Routing, shortcuts, notifications, preview sync
├── tools/                One-time migration scripts (safe to keep or delete)
├── vid/                  Legacy local media (prefer Cloudinary for new files)
├── robots.txt / sitemap.xml   Generated automatically on publish
└── qr.html               Unrelated utility page (not managed by the CMS)
```

## How it works

1. Public pages request published content from the Vercel API (`/api/content`); the checked-in
  `content/content.json` is the fallback snapshot.
2. The Next.js CMS at `cms/` stores drafts and published content in Neon. Its publish endpoint
  commits the same published JSON to GitHub using a server-only `GITHUB_TOKEN`.
3. The older static `/admin/` remains browser-based: its unpublished draft and settings are
  local to that browser. When it commits `content/content.json`, GitHub Actions syncs that
  committed content into the CMS.
4. Configure the GitHub Actions secret `CMS_API_SECRET` to the same value as Vercel's
  `CMS_API_SECRET`. Set Vercel's `GITHUB_TOKEN` to a fine-grained token with Contents read/write;
  optionally set `GITHUB_REPOSITORY` and `GITHUB_BRANCH` (defaults: this repository and `main`).
5. Publishing from either dashboard updates the Neon published document, which is what the live
  public pages currently render. Drafts in the old `/admin/` are not shared across browsers.

## First-time setup (5 minutes)

1. **Configure Vercel** with `DATABASE_URL`, `DIRECT_URL`, `CMS_API_SECRET`, and
  `GITHUB_TOKEN`. The GitHub token must be fine-grained, scoped to this repository,
  and granted **Contents: Read and write**. Keep it server-side; do not use a
  `NEXT_PUBLIC_` variable.
2. **Configure GitHub Actions** with a secret named `CMS_API_SECRET` matching the
  Vercel value. This lets commits from the legacy static dashboard update the
  protected CMS API without putting the machine key in browser code.
3. **Sign in to the Next.js CMS** at `/login` on the Vercel deployment. Bootstrap
  the first owner using the configured CMS bootstrap endpoint or script.
4. **Connect Cloudinary** — Settings → Cloudinary:
   - Cloud name: `dpdmb5t1l` (already filled in)
   - Create an **unsigned upload preset**: Cloudinary console → Settings →
     Upload → Upload presets → *Add upload preset* → Signing mode **Unsigned** → Save.
     Paste the preset name. Now you can upload straight from the dashboard.

The root `/admin/` is the older browser-only dashboard. Its account, session, draft,
and settings storage are browser-scoped. Its GitHub token is decrypted in the browser
and sent directly to GitHub, so use the Next.js CMS and server-side token for the
production workflow when possible.

## Everyday use

| Task | Where |
|---|---|
| Edit any text, button, section | Content → the page → tab |
| Add/edit/hide/reorder gallery items | Home Page → Portfolio, or the Showcase pages |
| Project detail popups (scale, date, philosophy) | Projects |
| Reviews, ratings, video testimonials | Reviews Page |
| Upload / search / replace images & videos | Media Library |
| Meta titles, descriptions, share images | SEO |
| Form destinations, WhatsApp, live chat | Forms |
| See your changes live | Live Preview |
| Go live | Publish (Ctrl+Shift+P) |
| Download / restore full backups | Backup |

Every list item supports **Create · Edit · Duplicate · Hide · Publish · Unpublish ·
Delete · Drag-to-reorder**. Draft items show a "Draft" badge in the preview and are
invisible on the live site until published.

### Keyboard shortcuts

- `Ctrl/Cmd + K` — command palette (search & jump anywhere)
- `Ctrl/Cmd + S` — save snapshot
- `Ctrl/Cmd + Shift + P` — publish view
- `g` then `d/h/m/r/j/p/u/s/t/a` — go to Dashboard / Home / Media / Reviews /
  Projects / Preview / Publish / SEO / Settings / Audit
- `Esc` — close any modal

## Performance

The public site is optimized aggressively:

- Videos and images load **only when scrolled into view** (IntersectionObserver),
  with Cloudinary-generated poster frames so nothing heavy loads up front.
- Cloudinary transformations (`f_auto,q_auto,w_…`) deliver WebP/AVIF at the right
  size automatically.
- All JavaScript is deferred; Font Awesome & Swiper CSS load asynchronously;
  fonts and media hosts are preconnected; `content.json` is preloaded.
- The Tawk.to chat widget loads only after first interaction (or 6s idle).
- Skeleton placeholders prevent layout jumps while content hydrates.

## Running locally

Any static server works:

```bash
# from the project folder
python -m http.server 8000
# or
npx serve .
```

Then open `http://localhost:8000/admin/`. (Opening files directly with `file://`
won't work because the browser blocks `fetch` of content.json.)

## Security notes

- The Next.js CMS stores password hashes and server-side sessions in Neon; its session
  cookie is HttpOnly. Its GitHub token is a server-only Vercel environment variable.
- The old `/admin/` stores users, drafts, and settings in browser storage. Its GitHub
  token is decrypted in browser memory and sent directly to GitHub; prefer the Next.js CMS.
- The old dashboard's idle timeout defaults to 30 minutes. The Next CMS uses database
  sessions and its configured idle-timeout policy.
- CMS actions are recorded in the database audit log; legacy dashboard logs are local.
- `/admin/` is excluded from search engines via robots.txt and meta noindex.
- Roles: **owner** (everything) and **editor** (content & media only).

## Backup & recovery

- **Backup** → Export downloads the full content as JSON. Keep copies!
- Local snapshots are taken automatically before every publish/restore/import.
- Every publish is a git commit — the full history lives in the repository,
  viewable from Publish → Published history.
