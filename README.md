# RojgarPitara: नया अपडेट (Question Paper, Mock Test, Links)

## अपलोड के बाद ये 3 काम ज़रूरी हैं
1. **Supabase → Edge Functions** में `telegram-post` और `publish-post` दोनों का नया code paste करके **दोबारा Deploy** करो (Verify JWT = OFF)। इसके बिना नए बटन काम नहीं करेंगे।
2. **`.github/workflows/deploy.yml`** को GitHub पर हाथ से बदलो ("Unzip to Root" `.github` फ़ोल्डर को छोड़ देता है)।
3. Zip अपलोड करने से `site.config.json` बदल जाती है। अगर GitHub वाली फ़ाइल में कुछ अलग भरा था, तो Admin → Links से दोबारा भर लो।

## Question Paper / Mock Test कैसे डालें
Admin → **Paper/Test** → `.md` फ़ाइल चुनो → हरा ✅ आए तो **Save & Publish**।
- `type: paper` + सवाल = Question Papers में दिखेगा **और** Mock Test भी अपने-आप बनेगा।
- `type: paper` + सिर्फ़ `pdf:` लिंक = सिर्फ़ PDF वाला पेपर।
- `type: mock` = सिर्फ़ Mock Test में।
- नमूना: `content/_templates/question-paper-template.md`। AI वाला prompt: `PROMPT_FOR_AI.md`।

## Channel के लिंक
Admin → **Links**। ये सिर्फ़ website के Join बटन बदलता है। बॉट किस चैनल में पोस्ट करेगा, वो Supabase Secret `TELEGRAM_CHAT_ID` से तय होता है।

## Auto Telegram
Save करते समय "Live होते ही Telegram पर भी भेजो" टिक रहे तो पेज 2-3 मिनट खुला रखो। पेज बंद हो गया तो Telegram टैब से भेज दो।

---

# RojgarPitara.in: setup aur roz ka kaam

Ye ek **static website** hai (GitHub Pages par free). Posts `.md` files me likhte ho, site apne aap ban jaati hai.
Scanner nahi hai. Telegram par post sirf admin page ke **button** se jaati hai, aur tabhi jab post website par live ho.

```
content/posts/        <- aapki posts (.md)
content/pages/        <- About, Contact, Privacy, Disclaimer, Terms
content/tools/        <- Student tools ke pages
content/_templates/   <- job post aur question paper ke namune
PROMPT_FOR_AI.md      <- PDF ke saath AI ko dene wala prompt
site.config.json      <- site ka naam, email, Telegram link, AdSense, Supabase
build.js              <- site banata hai (sirf Node.js chahiye, kuch install nahi)
admin/                <- Telegram button wala admin page
supabase/             <- schema.sql + telegram-post function
```

## Bhag 1: Site ko live karna (pehle ye)

1. `site.config.json` kholo aur **contactEmail** me apni asli email daalo (Contact aur Privacy page me dikhegi).
2. GitHub par repo me ye poora folder upload karo (branch: `main`). Naya repo ho ya purani `cg-rojgar-update.github.io` repo, neeche **"Purani repo me lagana"** dekho.
3. Repo me **Settings → Pages → Source = "GitHub Actions"** chuno. Pehla deploy `Actions` tab me dikhega (1-2 minute).
4. GoDaddy me `rojgarpitara.in` ke DNS me ye daalo:
   - 4 **A records**, host `@`: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - 1 **CNAME**, host `www`: `<aapka-github-username>.github.io`
5. Repo → Settings → Pages → **Custom domain** me `rojgarpitara.in` daalo, phir **Enforce HTTPS** tick karo (DNS badalne me kuch minute se kuch ghante lag sakte hain).
   (`static/CNAME` file me domain pehle se likha hai.)

### Purani repo (cg-rojgar-update.github.io) me hi lagana ho to
1. Pehle purani repo ka backup lo (Code → Download ZIP) ya `old-site` naam ki branch bana lo.
2. Repo ki **saari purani files delete** karo, khaas kar **`.github/workflows/` ke 9 purane workflows** (warna purana auto-scanner chalta rahega aur site ko bigaad dega). `scripts/`, `jobs/`, `index.html`, `question-papers.html`, `sitemap.xml`, `supabase/question_papers.sql` bhi hatao.
3. Is folder ki files upload/commit karo (`.github/workflows/deploy.yml` isme hai).
4. Settings → Pages → Source = **GitHub Actions**.
5. Settings → Secrets me purane `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` **delete** kar do. Ab GitHub me koi secret nahi chahiye, sab Supabase me rehta hai (Bhag 3).
6. Jab tak `rojgarpitara.in` na jude, `static/CNAME` file hata do aur `site.config.json` me `"url": "https://cg-rojgar-update.github.io"` aur `"domain": "cg-rojgar-update.github.io"` rakho (aur Bhag 3 ke `SITE_URL` secret me bhi yahi url).
7. Dhyan: purane 157 job pages ke link band ho jayenge (404). Naye posts banne par site dobara Google me aayegi.

## Bhag 2: Roz post kaise daalni hai

**Aasaan tarika (admin page se, GitHub kholne ki zaroorat nahi):**
1. Official PDF download karo. `PROMPT_FOR_AI.md` ka prompt + PDF AI ko do.
2. `/admin/` kholo → login → **"✍️ नई पोस्ट"** tab.
3. AI ki di hui poori `.md` ko "paste" wale khane me daalo → **"खाने भरो"** dabao (ya khud khane bharo).
4. **PDF se tarikh, pad, shulk ek baar khud match karo**, phir **"Save करो"**. 1-2 minute me post live.
5. Fir **"📣 Telegram पर भेजें"** tab se Telegram par bhejo.
(Is tarike ke liye Bhag 3 ka `publish-post` function aur GitHub token lagana hoga.)

**Post chhupana / hatana:** admin me **"🗂️ पोस्ट सँभालो"** tab. "छुपाओ" se post site se hat jati hai par file bachi rehti hai ("फिर दिखाओ" se wapas), "हटाओ" se hamesha ke liye. 1-2 minute me site badalti hai. (Ye bhi `publish-post` function se chalta hai, naya setup nahi chahiye. Function ka code naya hai, isliye dobara Deploy karna.)

**Purana tarika (bina admin ke):**

1. Official PDF download karo. `PROMPT_FOR_AI.md` ka prompt + PDF AI ko do.
2. AI jo `.md` file de, use `content/posts/` me save karo. Naam English chhote akshar me: `cg-vyapam-patwari-2026.md`.
3. Upar `section:` me inme se ek rakho: `cg-jobs`, `central-jobs`.
4. **PDF se tarikh, pad, shulk khud ek baar match karo**, phir GitHub par upload/commit karo.
5. 1-2 minute baad post live. Fir admin page se Telegram par bhejo.

Galti hogi to build saaf Hindi me bata dega (jaise date galat, source link nahi). Site tabhi banegi jab sab theek ho.
Post ko chhupana ho to upar `draft: true` likh do. Aaj ke baad `lastdate` nikal jaye to card par "अंतिम तिथि निकल चुकी" aa jata hai (site roz subah 6 baje khud dobara banti hai).

Local me dekhna ho: `node build.js --drafts` phir `dist/` folder me `python3 -m http.server 8000`.

## Bhag 3: Telegram button (admin page)

1. **Supabase** me naya project banao (free).
2. SQL Editor me `supabase/schema.sql` paste karo. Usme `YOUR_ADMIN_EMAIL` ko **apni email** se badlo, phir Run.
3. Authentication → Users → **Add user**: wahi email aur ek majboot password.
   Authentication → Sign In / Providers me **"Allow new users to sign up" band** karo (warna koi bhi account bana sakta hai).
4. Edge Functions → naya function `telegram-post` banao, `supabase/functions/telegram-post/index.ts` ka code paste karo, **Verify JWT = OFF** rakho, Deploy.
5. Telegram me **@BotFather** se naya bot banao. **Naya bot** banao, purane scanner wala token mat lagao. Bot ko apne channel me **Admin** banao.
6. Edge Functions → Secrets me ye 4 daalo:
   - `TELEGRAM_BOT_TOKEN` = BotFather ka token
   - `TELEGRAM_CHAT_ID` = `@channelusername` (public channel) ya `-100...` wali id
   - `ADMIN_EMAIL` = aapki admin email
   - `SITE_URL` = `https://rojgarpitara.in`
7. `site.config.json` me `supabase.url` aur `supabase.anonKey` bharo (Project Settings → API). **anon key chhupana nahi hota**, wo public hi rehti hai. **service_role key kabhi site me mat daalna.**
   Saath me `telegramUrl` me channel ka link daalo, to site par "Telegram join" button dikhega.
   Isi tarah `whatsappUrl` me WhatsApp Channel ka link daalo, to "WhatsApp Channel Join" button dikhega. Jis ka link khaali hoga, uska button chhup jayega.
8. **Post save karne wala function (`publish-post`)**: Edge Functions → naya function `publish-post`, `supabase/functions/publish-post/index.ts` ka code paste karo, **Verify JWT = OFF**, Deploy.
   GitHub → Settings → Developer settings → **Fine-grained tokens** → naya token: **sirf isi ek repo** par, permission **Contents: Read and write** (aur kuch nahi). Secrets me ye 3 aur daalo:
   - `GITHUB_TOKEN` = wo token
   - `GITHUB_REPO` = `username/repo-naam` (jaise `cg-rojgar-update/cg-rojgar-update.github.io`)
   - `GITHUB_BRANCH` = `main`
9. **Kitne log aaye (visitor counter)**: `supabase/schema.sql` me neeche wala "VISITOR STATS" hissa bhi Run ho chuka hona chahiye (`YOUR_ADMIN_EMAIL` poori file me 3 jagah hai, Find & Replace se sab badlo, phir poori file ek baar me Run karo). Admin me **"📊 कितने लोग आए"** tab me aaj / 7 din / 30 din / kul, 14 din ka graph aur sabse zyada padhe gaye pages dikhenge. Telegram wali list me har post ke aage bhi "👁 N लोग" dikhega. Koi naam, IP ya email save nahi hota.
10. Site dobara deploy karo. Fir `https://rojgarpitara.in/admin/` kholo, login karo, post ke aage **"Telegram पर भेजो"** dabao.

Button ye sab khud karta hai: sirf aapko allow karta hai, check karta hai ki post website par live hai, **ek post dobara nahi jaati**, aur chhota message + sahi link bhejta hai.

## Bhag 4: AdSense se pehle ka checklist

- [ ] Apna domain chal raha hai (HTTPS ke saath)
- [ ] About, Contact, Privacy, Disclaimer, Terms pages dikh rahe hain (ban chuke hain)
- [ ] 25-30 original posts, har ek 500+ shabd, official link ke saath
- [ ] Har section me kam se kam 8-10 posts (khali section mat chhodo)
- [ ] Google Search Console me `https://rojgarpitara.in/sitemap.xml` jama karo
- [ ] Approval ke baad `site.config.json` me `adsense.client` (`ca-pub-...`) aur 3 ad slot daalo. `ads.txt` apne aap ban jayegi
- [ ] Google Analytics chahiye to `gaId` bharo

## Student tools

`/tools/` par 4 tools hain: photo/signature resizer (KB aur px), photo se PDF, age calculator, percentage/CGPA calculator.
Ye sab visitor ke browser me chalte hain, koi file server par nahi jaati, isliye privacy ka jhanjhat nahi.
Naya tool jodna ho to `content/tools/` me nayi `.html` file banao (upar ke 4 jaisi).


## Launch checklist (public launch se pehle ye sab karo)
- [ ] `site.config.json` me asli support email, domain, Supabase URL aur anon key set karo.
- [ ] Supabase SQL (`schema.sql`) run karo. `YOUR_ADMIN_EMAIL` har jagah badlo (3 jagah).
- [ ] Supabase Auth me sirf admin account banao aur **public sign-up band** karo.
- [ ] Edge Function secrets sirf Supabase dashboard me daalo. Frontend ya GitHub repo me kabhi nahi.
- [ ] GitHub repo me kabhi Supabase `service_role` key, Telegram bot token ya GitHub write token commit mat karo.
- [ ] `GITHUB_REPO` secret naye RojgarPitara repo par point karna chahiye.
- [ ] Sample posts (`draft: true`) hata do ya draft hi rehne do, aur sirf asli, verify ki hui posts daalo jinme official source link ho.
- [ ] Domain DNS verify hone ke baad hi Custom domain aur Enforce HTTPS lagao.
