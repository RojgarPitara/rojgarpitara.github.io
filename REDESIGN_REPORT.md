# RojgarPitara redesign report (28 Dec 2026)
इस report के आगे पुरानी *_AUDIT*.md files की domain/CNAME वाली बातें लागू नहीं हैं।

## Modified
- build.js (header/nav icons, homepage hero, job cards, official-website button, Old Papers empty state)
- assets/site.css (नई: public site का design). assets/style.css अब सिर्फ़ Admin के लिए, बदली नहीं।
- site.config.json (domain वापस rojgarpitara.in, tagline)
- static/CNAME (वापस जोड़ी)
- content/posts: cmho-bijapur..., crpf-paramedical... (सिर्फ़ domain link)
- admin/index.html (सिर्फ़ placeholder text), README.md (domain)

## Fixed
- Canonical, sitemap, robots, Open Graph rojgarpitara.github.io की ओर जा रहे थे
- static/CNAME हटा दी गई थी
- दो posts के अंदर पुराने domain के links
- Ticker की दूसरी copy screen reader/keyboard को दिखती थी
- Homepage पर Old Papers section खाली होने पर गायब था

## Preserved
Posts, pages, quiz data, mock test (timer, negative marking, score), tools, admin, Supabase, Edge Functions, Telegram, GA, visit counter, workflows.

## Tested (local)
- node build.js; node --check
- 41 pages: 320/390/768/1280/1920px पर horizontal scroll नहीं; local links missing 0
- Mobile menu, search, mock test score (negative 0.33), उत्तर दिखाना, percentage/CGPA, age, photo resize, image to PDF
- Admin demo login screen

## Not tested
Live Supabase login/publish, Telegram भेजना, GA, असली फ़ोन, Google Fonts के साथ look (test में fonts block थे), recruitment facts.

## Manual steps
1. Supabase secret SITE_URL = https://rojgarpitara.in
2. GitHub Settings > Pages > Custom domain = rojgarpitara.in
3. Upload, Unzip to Root, Deploy
