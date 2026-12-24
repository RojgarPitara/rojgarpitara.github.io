# RojgarPitara – Final local patch report (24 Dec 2026)

## इस ZIP में किए गए सुधार

1. Admin के New Post और Upload forms से auto-Telegram checkboxes हटाए। Save/Publish अब Telegram message अपने-आप नहीं भेजता; अलग Telegram tab से manual send करना होगा। Auto-send polling code और उसके call sites हटाए।
2. Supabase schema से `YOUR_ADMIN_EMAIL` placeholder हटाया। `telegram_posts` read policy और `get_stats()` अब Auth JWT के `app_metadata.role = admin` claim पर आधारित हैं।
3. Visitor rows के लिए `(day, path, vid)` unique index जोड़ा; पुराने duplicate rows index बनाने से पहले deduplicate होते हैं। Client PostgREST request अब duplicate conflicts ignore करती है। इससे accidental duplicate counts कम होते हैं; यह bot-proof rate limiting नहीं है।
4. CBSE Deputation, UPSC CBI DSP LDCE, NESAC temporary और पहले से draft WCD Bemetara posts को draft रखा। ये public recruitment listing में नहीं दिखेंगी।
5. README में नई Supabase admin-role और manual Telegram प्रक्रिया लिखी।
6. Existing six public navigation tabs को नहीं बदला; कोई नया public tab नहीं जोड़ा।

## Local tests

- `node --check admin/admin.js` – passed
- `node --check assets/app.js` – passed
- `node --check assets/quiz.js` – passed
- `npm run build` – passed; generated 2 published job posts and 1 section (the restricted-audience/temporary posts are drafts).
- `static/CNAME` absent in the project ZIP.
- Auto Telegram send references/checkbox IDs absent from Admin UI and script.
- `YOUR_ADMIN_EMAIL` placeholder absent from schema and README.

## User-side steps still required (I cannot access your GitHub/Supabase accounts)

1. Run the updated `supabase/schema.sql` in Supabase SQL Editor. It cleans duplicate visitor rows before creating the unique index.
2. In Supabase Authentication → Users, edit only your own admin user and set Raw App Metadata to `{"role":"admin"}`. Do not set this on public users.
3. In Supabase Edge Function Secrets, ensure `ADMIN_EMAIL` is exactly the login email used for the admin account; keep `SITE_URL=https://rojgarpitara.github.io` and existing Telegram/GitHub secrets. Never put service-role keys or bot tokens in the ZIP/site config.
4. Redeploy both `telegram-post` and `publish-post` Edge Functions after confirming their current deployed versions match the source files in this ZIP.
5. GitHub Pages: Source = GitHub Actions; Custom domain blank (until a domain is purchased). The unzip workflow copies files but does not delete stale root files, so delete an old root `CNAME` manually if it still exists in the repository.
6. Run the “Unzip to Root” workflow, then “Deploy to GitHub Pages”. Check the Actions run and live site.
7. Verify the CGSSB G10027 source/application page manually in a browser. Automated lookup could not open that exact page, so the vacancy details and application page are not certified by this local code audit.

## Not certified

- Live Supabase login, RLS behavior, visitor RPC, Telegram delivery/deduplication, GitHub commit from Admin, and GitHub Actions deployment were not testable without access to the user's accounts.
- Visitor counter is approximate and can still be manipulated by bots using new IDs; a public anonymous insert endpoint cannot provide strong anti-bot guarantees by itself.
- Official recruitment content (salary, age, fees, vacancies, dates) has not been independently line-by-line compared with every source PDF.
