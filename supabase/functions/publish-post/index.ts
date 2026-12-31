// Supabase Edge Function: publish-post
// Admin page ke "नई पोस्ट" form se chalta hai.
//  1) Sirf admin email ko allow karta hai
//  2) Post ko build.js jaise hi niyam se check karta hai (taaki galat post se site ka build na toote)
//  3) content/posts/<slug>.md ko GitHub repo me commit karta hai
//  4) Commit se deploy workflow chalta hai, aur 1-2 minute me post live ho jati hai
//
// Secrets (Dashboard -> Edge Functions -> Secrets):
//   ADMIN_EMAIL, GITHUB_TOKEN, GITHUB_REPO (jaise "username/rojgarpitara"), GITHUB_BRANCH (optional, default "main")
//   (SITE_URL telegram-post wala hi use hota hai, yahan sirf CORS ke liye)
//
// GITHUB_TOKEN: GitHub -> Settings -> Developer settings -> Fine-grained tokens.
//   Sirf isi ek repo par, Permission: "Contents: Read and write". Aur kuch nahi.
//
// Deploy karte waqt "Verify JWT" OFF rakho (token neeche khud verify hota hai).

import { createClient } from "npm:@supabase/supabase-js@2";

const ADMIN_EMAIL = (Deno.env.get("ADMIN_EMAIL") ?? "").trim().toLowerCase();
const GH_TOKEN = Deno.env.get("GITHUB_TOKEN") ?? "";
const GH_REPO = (Deno.env.get("GITHUB_REPO") ?? "").trim();
const GH_BRANCH = (Deno.env.get("GITHUB_BRANCH") ?? "main").trim();

const MAX_BYTES = 100_000;
const MAX_PAPER_BYTES = 400_000;
const MAX_PDF_B64 = 11_200_000; // lagbhag 8 MB ki PDF
const DIRS: Record<string, string> = { post: "content/posts", paper: "content/papers", admit: "content/admit", oldpaper: "content/oldpapers", update: "content/updates" };

const cors = {
  "Access-Control-Allow-Origin": "*", // suraksha login token se hai; domain badalne par CORS na atke
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, ok: boolean, message: string, extra: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ ok, message, ...extra }), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));

function parseFrontMatter(raw: string): Record<string, string> | null {
  const m = raw.replace(/^﻿/, "").replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return null;
  const meta: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    if (line.trim().startsWith("#")) continue;
    const i = line.indexOf(":");
    if (i < 1) continue;
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    meta[line.slice(0, i).trim()] = v;
  }
  return meta;
}

// Admit card aur purane paper
function validateExtra(type: string, slug: string, content: string, hasPdfUpload: boolean): string[] {
  const errs: string[] = [];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) errs.push("फ़ाइल का नाम सिर्फ़ अंग्रेज़ी छोटे अक्षर, अंक और - में होना चाहिए।");
  const meta = parseFrontMatter(content);
  if (!meta) return [...errs, "ऊपर --- वाला front matter नहीं मिला।"];
  if (!meta.title) errs.push("title नहीं है।");
  if (!isDate(meta.date ?? "")) errs.push("date गलत है (YYYY-MM-DD)।");
  if (!meta.summary) errs.push("summary नहीं है।");
  for (const k of ["link", "source"]) if (meta[k] && !/^https:\/\/\S+$/.test(meta[k])) errs.push(`${k} का लिंक https:// से शुरू हो।`);
  if (type === "oldpaper" && !hasPdfUpload && !/^(\/pdfs\/[a-z0-9-]+\.pdf|https:\/\/[^\s"<>]+)$/.test(meta.pdf ?? "")) errs.push("PDF फ़ाइल चुनो, या pdf: में https लिंक लिखो।");
  if (type === "update" && meta.pdf && !/^(\/pdfs\/[a-z0-9-]+\.pdf|https:\/\/[^\s"<>]+)$/.test(meta.pdf)) errs.push("pdf का लिंक https:// से शुरू हो।");
  return errs;
}

// Same rules as build.js. Returns a list of problems (empty = fine).
function validate(slug: string, content: string): string[] {
  const errs: string[] = [];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) errs.push("फ़ाइल का नाम (slug) सिर्फ़ अंग्रेज़ी छोटे अक्षर, अंक और - में होना चाहिए।");
  const meta = parseFrontMatter(content);
  if (!meta) return [...errs, "पोस्ट के ऊपर --- वाला front matter नहीं मिला।"];
  const draft = /^(true|yes|1)$/i.test(meta.draft ?? "");
  if (!meta.title) errs.push("title नहीं है।");
  if (!isDate(meta.date ?? "")) errs.push("date गलत या खाली है (YYYY-MM-DD)।");
  if (meta.updated && !isDate(meta.updated)) errs.push("updated की तारीख गलत है (YYYY-MM-DD)।");
  if (meta.lastdate && !isDate(meta.lastdate)) errs.push("lastdate की तारीख गलत है (YYYY-MM-DD) या उसे खाली छोड़ो।");
  if (!/^https:\/\/\S+$/.test(meta.source ?? "")) errs.push("source में आधिकारिक https लिंक होना ज़रूरी है।");
  if (!meta.summary) errs.push("summary नहीं है।");
  if (/^https:\/\/(www\.)?rojgarpitara\./.test(meta.source ?? "")) errs.push("source में विभाग का आधिकारिक लिंक डालो, अपनी साइट का नहीं।");
  if (!draft && /\[[^\]]*\]/.test(meta.title ?? "")) errs.push("title में [ ] वाला टेम्पलेट टेक्स्ट बचा है।");
  return errs;
}

// Paper/mock: sawaalon ki poori jaanch admin page aur build.js karte hain.
function validatePaper(slug: string, content: string): string[] {
  const errs: string[] = [];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) errs.push("फ़ाइल का नाम सिर्फ़ अंग्रेज़ी छोटे अक्षर, अंक और - में होना चाहिए।");
  const meta = parseFrontMatter(content);
  if (!meta) return [...errs, "ऊपर --- वाला front matter नहीं मिला।"];
  if (!meta.title) errs.push("title नहीं है।");
  if (!["paper", "mock"].includes(meta.type || "paper")) errs.push("type: paper या mock लिखो।");
  if (!isDate(meta.date ?? "")) errs.push("date गलत है (YYYY-MM-DD)।");
  if (!meta.summary) errs.push("summary नहीं है।");
  return errs;
}

const fromBase64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, "")), (c) => c.charCodeAt(0)));

const toBase64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, false, "सिर्फ़ POST चलेगा।");

  if (!ADMIN_EMAIL || !GH_TOKEN || !GH_REPO) {
    return reply(500, false, "सर्वर की सेटिंग (Secrets) पूरी नहीं हैं: ADMIN_EMAIL, GITHUB_TOKEN, GITHUB_REPO।");
  }

  // 1) Sirf admin
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth, error: authErr } = await sb.auth.getUser(token);
  if (authErr || (auth?.user?.email ?? "").toLowerCase() !== ADMIN_EMAIL) {
    return reply(403, false, "यह काम सिर्फ़ एडमिन कर सकता है।");
  }

  let slug = "", content = "", overwrite = false, action = "save", hide = false, type = "post", pdf = "";
  let telegramUrl = "", whatsappUrl = "", image = "", bannerMode = "";
  let settings: Record<string, unknown> = {};
  try {
    const b = await req.json();
    settings = b ?? {};
    action = String(b?.action ?? "save");
    slug = String(b?.slug ?? "");
    content = String(b?.content ?? "");
    overwrite = b?.overwrite === true;
    hide = b?.hide === true;
    type = Object.hasOwn(DIRS, String(b?.type)) ? String(b.type) : "post";
    pdf = String(b?.pdf ?? "");
    image = String(b?.image ?? "");
    bannerMode = String(b?.bannerMode ?? "").trim().toLowerCase();
    telegramUrl = String(b?.telegramUrl ?? "").trim();
    whatsappUrl = String(b?.whatsappUrl ?? "").trim();
  } catch {
    return reply(400, false, "अनुरोध सही नहीं है।");
  }

  const ghHeaders = {
    Authorization: `Bearer ${GH_TOKEN}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "rojgarpitara-admin",
  };

  const dir = DIRS[type];
  // admin isse pehchanta hai ki naya function deploy hua hai
  if (action === "ping") return reply(200, true, "ok", { v: 4 });

  // ---- Banner: static/banners/<slug>-<time>.jpg ----
  const contentsUrl = (p: string) => `https://api.github.com/repos/${GH_REPO}/contents/${p}`;
  const jsonHeaders = { ...ghHeaders, "Content-Type": "application/json" };
  const readFile = async (p: string) => {
    const r = await fetch(`${contentsUrl(p)}?ref=${encodeURIComponent(GH_BRANCH)}`, { headers: ghHeaders });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`GitHub से जाँच नहीं हो पाई (${r.status})।`);
    return await r.json() as { sha: string; content: string };
  };
  // sirf JPEG (base64 "/9j/" se shuru hota hai), 700 KB tak
  const jpeg = image.startsWith("data:image/jpeg;base64,") ? image.slice(23) : "";
  if (image && (!jpeg.startsWith("/9j/") || jpeg.length > 950_000 || !/^[A-Za-z0-9+/]+=*$/.test(jpeg))) {
    return reply(400, false, "Banner की फ़ोटो सही नहीं है या बहुत बड़ी है।");
  }
  const uploadBanner = async () => {
    const path = `/banners/${slug.slice(0, 80)}-${Date.now()}.jpg`;
    const r = await fetch(contentsUrl(`static${path}`), {
      method: "PUT", headers: jsonHeaders,
      body: JSON.stringify({ message: `Banner: ${slug}`, content: jpeg, branch: GH_BRANCH }),
    });
    if (!r.ok) throw new Error(`Banner upload नहीं हुआ (${r.status})।`);
    return path;
  };
  const bannerLine = (md: string) => md.replace(/\r\n/g, "\n").split("\n---")[0].match(/^banner:\s*(\/banners\/[a-z0-9-]+\.jpg)\s*$/m)?.[1] ?? "";
  const setLine = (md: string, key: string, value: string) => {
    const m = md.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").match(/^(---\n)([\s\S]*?)(\n---\n?[\s\S]*)$/);
    if (!m) return md;
    const lines = m[2].split("\n").filter((l) => !l.startsWith(`${key}:`));
    if (value) lines.push(`${key}: ${value}`);
    return m[1] + lines.join("\n") + m[3];
  };
  const removeOld = async (path: string) => {
    if (!path) return;
    try {
      const f = await readFile(`static${path}`);
      if (f) await fetch(contentsUrl(`static${path}`), { method: "DELETE", headers: jsonHeaders, body: JSON.stringify({ message: `Old banner: ${slug}`, sha: f.sha, branch: GH_BRANCH }) });
    } catch { /* purani tasveer reh bhi jaye to nuksaan nahi */ }
  };

  // ---- PDF: static/pdfs/<slug>-<time>.pdf ----
  const pdfData = pdf.startsWith("data:application/pdf;base64,") ? pdf.slice(28) : "";
  if (pdf && ((type !== "oldpaper" && type !== "update") || !pdfData.startsWith("JVBER") || pdfData.length > MAX_PDF_B64 || !/^[A-Za-z0-9+/]+=*$/.test(pdfData))) {
    return reply(400, false, "PDF सही नहीं है या 8 MB से बड़ी है।");
  }
  const pdfLine = (md: string) => md.replace(/\r\n/g, "\n").split("\n---")[0].match(/^pdf:\s*(\/pdfs\/[a-z0-9-]+\.pdf)\s*$/m)?.[1] ?? "";

  // ---- Edit ke liye poori .md file ----
  if (action === "get") {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return reply(400, false, "slug सही नहीं है।");
    try {
      const file = await readFile(`${dir}/${slug}.md`);
      if (!file) return reply(404, false, "यह पोस्ट GitHub में नहीं मिली।");
      return reply(200, true, "ok", { content: fromBase64(String(file.content)) });
    } catch {
      return reply(502, false, "GitHub तक पहुँच नहीं हो पाई।");
    }
  }

  if (action === "banner") {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return reply(400, false, "slug सही नहीं है।");
    try {
      const file = await readFile(`${dir}/${slug}.md`);
      if (!file) return reply(404, false, "यह पोस्ट GitHub में नहीं मिली।");
      const md = fromBase64(String(file.content));
      const old = bannerLine(md);
      const next = jpeg ? await uploadBanner() : "";
      const p = await fetch(contentsUrl(`${dir}/${slug}.md`), {
        method: "PUT", headers: jsonHeaders,
        body: JSON.stringify({ message: `Update banner: ${slug}`, content: toBase64(setLine(md, "banner", next)), sha: file.sha, branch: GH_BRANCH }),
      });
      if (!p.ok) return reply(502, false, `Banner save नहीं हुआ (${p.status})।`);
      await removeOld(old);
      return reply(200, true, jpeg ? "Banner लग गया ✅ 1-2 मिनट में साइट पर दिखेगा।" : "Banner हटा दिया ✅");
    } catch (e) {
      return reply(502, false, e instanceof Error ? e.message : "GitHub तक पहुँच नहीं हो पाई।");
    }
  }

  // ---- Site settings: site.config.json me ----
  if (action === "get-settings" || action === "save-settings") {
    try {
      const file = await readFile("site.config.json");
      if (!file) return reply(502, false, "site.config.json नहीं मिली।");
      const cfg = JSON.parse(fromBase64(String(file.content)));
      const ad = cfg.adsense ?? {}, slots = ad.slots ?? {};
      if (action === "get-settings") {
        return reply(200, true, "ok", {
          contactEmail: cfg.contactEmail ?? "", telegramUrl: cfg.telegramUrl ?? "", whatsappUrl: cfg.whatsappUrl ?? "", floatingButtons: cfg.floatingButtons !== false, oneSignalAppId: cfg.oneSignalAppId ?? "",
          footerSite: cfg.footerSite ?? "", footerNote: cfg.footerNote ?? "",
          adClient: ad.client ?? "", adTop: slots.top ?? "", adMid: slots.mid ?? "", adBottom: slots.bottom ?? "",
        });
      }
      // jo field bheja hi nahi gaya, uski purani value rehti hai
      const val = (k: string, old: unknown) => typeof settings[k] === "string" ? (settings[k] as string).trim() : String(old ?? "");
      const tg = val("telegramUrl", cfg.telegramUrl), wa = val("whatsappUrl", cfg.whatsappUrl), email = val("contactEmail", cfg.contactEmail);
      const client = val("adClient", ad.client);
      const sl = { top: val("adTop", slots.top), mid: val("adMid", slots.mid), bottom: val("adBottom", slots.bottom) };
      const site = val("footerSite", cfg.footerSite).replace(/\s+/g, " "), note = val("footerNote", cfg.footerNote).replace(/\s+/g, " ");
      if (tg && !/^https:\/\/(t\.me|telegram\.me)\/\S+$/.test(tg)) return reply(400, false, "Telegram लिंक https://t.me/... जैसा होना चाहिए।");
      if (wa && !/^https:\/\/((www\.)?whatsapp\.com\/channel|chat\.whatsapp\.com|wa\.me)\/\S+$/.test(wa)) return reply(400, false, "WhatsApp लिंक https://whatsapp.com/channel/... या https://chat.whatsapp.com/... जैसा होना चाहिए।");
      if (email && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) return reply(400, false, "ईमेल सही नहीं है।");
      if (client && !/^ca-pub-\d{10,20}$/.test(client)) return reply(400, false, "AdSense Publisher ID ca-pub-… (अंक) जैसा होना चाहिए।");
      if (Object.values(sl).some((x) => x && !/^\d{6,20}$/.test(x))) return reply(400, false, "Ad slot ID में सिर्फ़ अंक होते हैं।");
      if (site.length > 80 || note.length > 500) return reply(400, false, "Footer का टेक्स्ट बहुत लंबा है।");
      const osId = val("oneSignalAppId", cfg.oneSignalAppId);
      const floatBtn = typeof settings.floatingButtons === "boolean" ? settings.floatingButtons : cfg.floatingButtons !== false;
      Object.assign(cfg, { contactEmail: email, telegramUrl: tg, whatsappUrl: wa, floatingButtons: floatBtn, oneSignalAppId: osId, footerSite: site, footerNote: note, adsense: { ...ad, client, slots: { ...slots, ...sl } } });
      const p = await fetch(contentsUrl("site.config.json"), {
        method: "PUT", headers: jsonHeaders,
        body: JSON.stringify({ message: "Update site settings", content: toBase64(JSON.stringify(cfg, null, 2) + "\n"), sha: file.sha, branch: GH_BRANCH }),
      });
      if (!p.ok) return reply(502, false, `Save नहीं हुआ (${p.status})।`);
      return reply(200, true, "Save हो गया ✅ 1-2 मिनट में साइट पर दिखेगा।");
    } catch {
      return reply(502, false, "GitHub तक पहुँच नहीं हो पाई।");
    }
  }

  // ---- Footer ke pages: content/pages/<slug>.md ----
  if (action === "get-page" || action === "save-page") {
    if (!["about", "contact", "privacy-policy", "disclaimer", "terms"].includes(slug)) return reply(400, false, "यह page नहीं बदला जा सकता।");
    const path = `content/pages/${slug}.md`;
    try {
      const file = await readFile(path);
      if (!file) return reply(404, false, "यह page GitHub में नहीं मिला।");
      if (action === "get-page") return reply(200, true, "ok", { content: fromBase64(String(file.content)) });
      if (new TextEncoder().encode(content).length > 50_000) return reply(400, false, "Page बहुत बड़ा है।");
      if (!parseFrontMatter(content)?.title) return reply(400, false, "Page का शीर्षक नहीं है।");
      const p = await fetch(contentsUrl(path), {
        method: "PUT", headers: jsonHeaders,
        body: JSON.stringify({ message: `Update page: ${slug}`, content: toBase64(content.replace(/\r\n/g, "\n")), sha: file.sha, branch: GH_BRANCH }),
      });
      if (!p.ok) return reply(502, false, `Page save नहीं हुआ (${p.status})।`);
      return reply(200, true, "Page save हो गया ✅ 1-2 मिनट में साइट पर दिखेगा।");
    } catch {
      return reply(502, false, "GitHub तक पहुँच नहीं हो पाई।");
    }
  }

  // ---- Post sambhalna: list / hide / show / delete ----
  if (action === "list") {
    try {
      const r = await fetch(`https://api.github.com/repos/${GH_REPO}/contents/${dir}?ref=${encodeURIComponent(GH_BRANCH)}`, { headers: ghHeaders });
      if (r.status === 404) return reply(200, true, "ok", { slugs: [] });
      if (!r.ok) return reply(502, false, `GitHub से सूची नहीं मिली (${r.status})।`);
      const files = (await r.json()) as { name: string }[];
      return reply(200, true, "ok", { slugs: files.filter((f) => f.name.endsWith(".md")).map((f) => f.name.slice(0, -3)) });
    } catch {
      return reply(502, false, "GitHub तक पहुँच नहीं हो पाई।");
    }
  }
  if (action === "bump") {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return reply(400, false, "slug सही नहीं है।");
    try {
      const file = await readFile(`${dir}/${slug}.md`);
      if (!file) return reply(404, false, "यह पोस्ट GitHub में नहीं मिली।");
      const todayIst = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      const nextMd = setLine(fromBase64(String(file.content)), "updated", todayIst);
      const p = await fetch(contentsUrl(`${dir}/${slug}.md`), {
        method: "PUT", headers: jsonHeaders,
        body: JSON.stringify({ message: `Bump updated date: ${slug}`, content: toBase64(nextMd), sha: file.sha, branch: GH_BRANCH }),
      });
      if (!p.ok) return reply(502, false, `Bump save नहीं हुआ (${p.status})।`);
      return reply(200, true, `Updated date आज (${todayIst}) कर दी गई ✅`);
    } catch {
      return reply(502, false, "GitHub तक पहुँच नहीं हो पाई।");
    }
  }
  if (action === "hide" || action === "delete") {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return reply(400, false, "slug सही नहीं है।");
    const fileUrl = `https://api.github.com/repos/${GH_REPO}/contents/${dir}/${slug}.md`;
    try {
      const g = await fetch(`${fileUrl}?ref=${encodeURIComponent(GH_BRANCH)}`, { headers: ghHeaders });
      if (g.status === 404) return reply(404, false, "यह पोस्ट GitHub में नहीं मिली।");
      if (!g.ok) return reply(502, false, `GitHub से जाँच नहीं हो पाई (${g.status})।`);
      const file = await g.json();
      if (action === "delete") {
        const d = await fetch(fileUrl, {
          method: "DELETE",
          headers: { ...ghHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ message: `Delete post: ${slug}`, sha: file.sha, branch: GH_BRANCH }),
        });
        if (!d.ok) return reply(502, false, `हट नहीं पाई (${d.status})।`);
        if (type === "oldpaper" || type === "update") await removeOld(pdfLine(fromBase64(String(file.content))));
        return reply(200, true, "पोस्ट हटा दी ✅ साइट दोबारा बन रही है, 1-2 मिनट में दिखना बंद होगी।");
      }
      // hide / show: front matter ki draft line badlo
      const raw = new TextDecoder().decode(Uint8Array.from(atob(String(file.content).replace(/\n/g, "")), (c) => c.charCodeAt(0)));
      const m = raw.replace(/\r\n/g, "\n").match(/^(---\n)([\s\S]*?)(\n---\n?[\s\S]*)$/);
      if (!m) return reply(400, false, "पोस्ट का front matter पढ़ नहीं पाया।");
      const lines = m[2].split("\n").filter((l) => !/^draft\s*:/i.test(l));
      if (hide) lines.push("draft: true");
      const updated = m[1] + lines.join("\n") + m[3];
      const p = await fetch(fileUrl, {
        method: "PUT",
        headers: { ...ghHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ message: `${hide ? "Hide" : "Show"} post: ${slug}`, content: toBase64(updated), sha: file.sha, branch: GH_BRANCH }),
      });
      if (!p.ok) return reply(502, false, `बदलाव save नहीं हुआ (${p.status})।`);
      return reply(200, true, hide ? "पोस्ट छुपा दी ✅ 1-2 मिनट में साइट से हटेगी।" : "पोस्ट फिर दिखाई जा रही है ✅ 1-2 मिनट में live।");
    } catch {
      return reply(502, false, "GitHub तक पहुँच नहीं हो पाई।");
    }
  }
  if (action !== "save") return reply(400, false, "अनजान action।");
  if (new TextEncoder().encode(content).length > (type === "paper" ? MAX_PAPER_BYTES : MAX_BYTES)) return reply(400, false, "फ़ाइल बहुत बड़ी है।");

  // 2) Validate
  const problems = type === "paper" ? validatePaper(slug, content) : type === "post" ? validate(slug, content) : validateExtra(type, slug, content, !!pdfData);
  if (problems.length) return reply(400, false, "पोस्ट में गलती है:\n- " + problems.join("\n- "));

  // 3) Commit to GitHub
  const path = `${dir}/${slug}.md`;
  const url = `https://api.github.com/repos/${GH_REPO}/contents/${path}`;
  const headers = {
    Authorization: `Bearer ${GH_TOKEN}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "rojgarpitara-admin",
  };

  let sha: string | undefined;
  let oldBanner = "", oldPdf = "";
  try {
    const g = await fetch(`${url}?ref=${encodeURIComponent(GH_BRANCH)}`, { headers });
    if (g.status === 200) {
      if (!overwrite) return reply(409, false, "इस नाम की पोस्ट पहले से है। नया नाम (slug) दो, या 'पुरानी पोस्ट बदलनी है' टिक करो।");
      const prev = await g.json();
      sha = prev.sha;
      const prevMd = fromBase64(String(prev.content));
      oldBanner = bannerLine(prevMd);
      oldPdf = pdfLine(prevMd);
      const moved = prevMd.split("\n---")[0].match(/^moved_from:\s*([a-z-]+)\s*$/m)?.[1] ?? "";
      if (moved) content = setLine(content, "moved_from", moved);
      if (oldBanner && !jpeg && bannerMode !== "none" && !bannerLine(content)) content = setLine(content, "banner", oldBanner);
    } else if (g.status !== 404) {
      return reply(502, false, `GitHub से जाँच नहीं हो पाई (${g.status})। GITHUB_REPO और token की permission देखो।`);
    }

    const clearBanner = bannerMode === "none";
    if (clearBanner) {
      content = setLine(content, "banner", "");
      content = setLine(content, "banner_mode", "none");
    } else if (jpeg) {
      content = setLine(content, "banner", await uploadBanner());
      content = setLine(content, "banner_mode", bannerMode === "file" ? "custom" : "auto");
    }
    if (pdfData) {
      const p = `/pdfs/${slug.slice(0, 80)}-${Date.now()}.pdf`;
      const r = await fetch(contentsUrl(`static${p}`), {
        method: "PUT", headers: jsonHeaders,
        body: JSON.stringify({ message: `PDF: ${slug}`, content: pdfData, branch: GH_BRANCH }),
      });
      if (!r.ok) return reply(502, false, `PDF upload नहीं हुई (${r.status})।`);
      content = setLine(content, "pdf", p);
    }

    const put = await fetch(url, {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `${sha ? "Update" : "Add"} post: ${slug}`,
        content: toBase64(content.replace(/\r\n/g, "\n")),
        branch: GH_BRANCH,
        ...(sha ? { sha } : {}),
      }),
    });
    if (!put.ok) {
      const err = await put.json().catch(() => ({}));
      return reply(502, false, `GitHub ने save नहीं किया (${put.status}): ${err.message ?? "अज्ञात गलती"}`);
    }
  } catch {
    return reply(502, false, "GitHub तक पहुँच नहीं हो पाई। थोड़ी देर बाद कोशिश करो।");
  }

  if (jpeg || bannerMode === "none") await removeOld(oldBanner);
  if (oldPdf && oldPdf !== pdfLine(content)) await removeOld(oldPdf);
  return reply(200, true, "Save हो गई ✅ साइट दोबारा बन रही है, 1-2 मिनट में पोस्ट live होगी।", { slug });
});
