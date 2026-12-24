# RojgarPitara: Audit Report (24 Dec 2026)

## Theek kiya
| Samasya | Kya kiya |
|---|---|
| `.in` domain ka reference aur CNAME file (domain kharida nahi hai) | `rojgarpitara.github.io` rakha, CNAME hataya, README update |
| CGPSC mock: 1 number ke sawal par 0.67 kat raha tha | 0.33 (1/3) kiya |
| Test ke beech page band hokar time khatam ho to result nahi dikhta tha | Saved jawab se result dikhta hai |
| CBSE, NESAC, CGSSB posts me source apni hi site thi | Official links lagaye (neeche) |
| WCD Bemetara (samvida) post live thi | `draft: true` (delete nahi ki) |

Official links:
- CBSE: https://www.cbse.gov.in/cbsenew/documents/Detailed_Notification_17122026.pdf
- NESAC: https://nesac.gov.in/assets/resources/2026/12/Recruitment-Advertisement-Bilingual-151226_Final.pdf
- CGSSB: https://vyapamcg.cgstate.gov.in/Post?PostID=G10027ONLINE (search result me mila; ek baar khol kar dekh lein)

## Badli hui files
site.config.json, static/CNAME (hata di), admin/index.html, assets/quiz.js, content/papers/cg-psc.md, content/posts/ (cbse, nesac, cgssb, wcd), README.md, AUDIT_REPORT.md (nayi)

## Test hua (local Chrome, mobile width 375px)
- Node build safal; 42 pages par toota internal link ya side-scroll nahi mila
- Search ("nabard")
- CGPSC mock: refresh par jawab wapas; 7 sahi, 3 galat = 6.01; time khatam hone par result
- Age (15-03-2000 se 24-12-2026 = 26 saal 9 mah 9 din), Percentage (72%), CGPA (79.8%)
- Photo resize (200x230, 20 KB se kam), Image to PDF (2 pages), dono download
- Tools ne koi file upload nahi ki

## Test NAHI hua
- Live website aur GitHub Actions deploy
- Supabase login, post create/edit/delete, RLS, visitor counter
- Telegram bhejna aur duplicate rokna
- Fonts, PDF viewer, chemistry ke formulas (ye CDN se aate hain, yahan band the)
- Mock test ke sawalon ke jawab (content check baaki)
- Posts ki salary, age, fees aadi ko official PDF se line-by-line milana

## Aapko karna hai
1. ZIP upload ke baad GitHub me `static/CNAME` file haath se delete karein ("Unzip to Root" purani file nahi hatata).
2. GitHub > Settings > Pages: Source = "GitHub Actions", Custom domain khali.
3. Supabase > Edge Functions > Secrets: `SITE_URL` = `https://rojgarpitara.github.io`
4. Supabase Authentication me naye signup band rakhein.
5. ZIP upload karke Actions me "Unzip to Root" chalayein, phir "Deploy to GitHub Pages" bhi "Run workflow" se chalayein.

## Aapka faisla chahiye
- CBSE (deputation) aur UPSC CBI DSP (sirf departmental) aam candidate ke liye nahi hain. Rakhein ya hatayein?
- NESAC temporary posts hain. Rakhein ya hatayein?

## Dhyan dene layak
- Visitor counter me koi bhi nakli entry daal sakta hai (insert sabke liye khula hai). Ginti ko andaza maanein.
- Admit Card aur Old Papers me abhi koi content nahi hai; nakli data nahi dala.
