// Supabase Edge Function: telegram-post
// Admin page ke button dabane par chalta hai.
//  1) Sirf admin email ko allow karta hai
//  2) Check karta hai ki post website par sach me LIVE hai (posts.json + page 200)
//  3) Double-post rokta hai (telegram_posts table me slug unique)
//  4) Achhe format me message + usi post ka poora clickable link Telegram par bhejta hai
//
// Secrets (Dashboard -> Edge Functions -> Secrets):
//   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, ADMIN_EMAIL, SITE_URL
// (SUPABASE_URL aur SUPABASE_SERVICE_ROLE_KEY Supabase khud deta hai.)
//
// Deploy karte waqt "Verify JWT" OFF rakho: hum token khud neeche verify kar rahe hain.

import { createClient } from "npm:@supabase/supabase-js@2";

const SITE_URL = (Deno.env.get("SITE_URL") ?? "").replace(/\/+$/, "");
const ADMIN_EMAIL = (Deno.env.get("ADMIN_EMAIL") ?? "").trim().toLowerCase();
const BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const CHAT_ID = Deno.env.get("TELEGRAM_CHAT_ID") ?? "";

const cors = {
  "Access-Control-Allow-Origin": "*", // suraksha login token se hai; domain alag hone par button na atke
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const reply = (status: number, ok: boolean, message: string) =>
  new Response(JSON.stringify({ ok, message }), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const escHtml = (s: string) =>
  String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const MONTHS = ["जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"];
const fmtDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

type PostItem = {
  slug: string;
  key?: string;
  kind?: string;
  exam?: string;
  year?: string;
  questions?: number;
  duration?: number;
  examdate?: string;
  hasMock?: boolean;
  title: string;
  section?: string;
  sectionName: string;
  url: string;
  lastdate: string | null;
  org?: string;
  vacancies?: string;
  benefit?: string;
  summary?: string;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, false, "सिर्फ़ POST चलेगा।");

  if (!SITE_URL || !ADMIN_EMAIL || !BOT_TOKEN || !CHAT_ID) {
    return reply(500, false, "सर्वर की सेटिंग (Secrets) पूरी नहीं हैं: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, ADMIN_EMAIL, SITE_URL।");
  }

  const sb = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // 1) Sirf admin
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth, error: authErr } = await sb.auth.getUser(token);
  const email = (auth?.user?.email ?? "").toLowerCase();
  if (authErr || !email || email !== ADMIN_EMAIL) {
    return reply(403, false, "यह काम सिर्फ़ एडमिन कर सकता है।");
  }

  // slug
  let slug = "", customText = "";
  try {
    const body = await req.json();
    slug = String(body?.slug ?? "");
    customText = String(body?.customText ?? "").trim();
  } catch { /* neeche handle */ }
  if (!/^((paper|mock|admit|old|update):)?[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return reply(400, false, "पोस्ट का नाम (slug) सही नहीं है।");

  // 2) Live check: posts.json me hai aur page 200 de raha hai
  const bust = `?t=${Date.now()}`;
  let post: PostItem | undefined;
  try {
    const list = await fetch(`${SITE_URL}/posts.json${bust}`, { headers: { "Cache-Control": "no-cache" } });
    if (!list.ok) return reply(409, false, `वेबसाइट अभी नहीं खुल रही (${list.status})। DNS या डिप्लॉय जाँचो।`);
    const posts: PostItem[] = await list.json();
    post = posts.find((p) => (p.key ?? p.slug) === slug);
  } catch {
    return reply(409, false, "वेबसाइट तक पहुँच नहीं हो पाई। थोड़ी देर बाद कोशिश करो।");
  }
  if (!post) return reply(409, false, "यह पोस्ट अभी वेबसाइट पर लाइव नहीं हुई। 1-2 मिनट रुककर दोबारा बटन दबाओ (GitHub को डिप्लॉय करने में समय लगता है)।");

  // Exact post URL ek hi line mein (bina kisi space/linebreak ke)
  const postPath = String(post.url || "").trim();
  const fullUrl = `${SITE_URL}${postPath.startsWith("/") ? "" : "/"}${postPath}`;

  try {
    const page = await fetch(`${fullUrl}${bust}`, { headers: { "Cache-Control": "no-cache" } });
    if (page.status !== 200) return reply(409, false, `पोस्ट का पेज अभी नहीं खुल रहा (${page.status})। थोड़ी देर बाद कोशिश करो।`);
  } catch {
    return reply(409, false, "पोस्ट का पेज जाँच नहीं पाया। थोड़ी देर बाद कोशिश करो।");
  }

  // ek paper pehle "mock:" naam se ja chuka ho to dobara nahi
  if (slug.startsWith("paper:")) {
    const { data: m } = await sb.from("telegram_posts").select("status").eq("slug", "mock:" + slug.slice(6)).maybeSingle();
    if (m?.status === "sent") return reply(409, false, "यह पेपर (Mock Test के साथ) पहले ही Telegram पर जा चुका है।");
  }

  // 3) Double-post se bachav: pehle slug "claim" karo
  const claim = () => sb.from("telegram_posts").insert({ slug, title: post!.title, status: "sending" });
  let { error: insErr } = await claim();
  if (insErr) {
    if (insErr.code !== "23505") return reply(500, false, "डेटाबेस में लिखने में दिक्कत: " + insErr.message);
    const { data: row } = await sb.from("telegram_posts").select("status,created_at").eq("slug", slug).maybeSingle();
    if (row?.status === "sent") return reply(409, false, "यह पोस्ट पहले ही Telegram पर भेजी जा चुकी है।");
    const ageSec = row ? (Date.now() - new Date(row.created_at).getTime()) / 1000 : 0;
    if (row && ageSec < 120) return reply(409, false, "यह पोस्ट अभी भेजी जा रही है। 1-2 मिनट बाद देखो।");
    // purani अटकी हुई "sending" entry: हटाकर दोबारा कोशिश
    await sb.from("telegram_posts").delete().eq("slug", slug).eq("status", "sending");
    ({ error: insErr } = await claim());
    if (insErr) return reply(500, false, "डेटाबेस में लिखने में दिक्कत: " + insErr.message);
  }

  // 4) Chhota message: heading, zaroori baatein, ek hi link
  const icon = post.kind === "mock" ? "📝" : post.kind === "paper" ? "🧠" : post.kind === "admit" ? "🎫" : post.kind === "old" ? "📚" : post.kind === "update" ? "📰" : "📢";
  const lines = [`${icon} <b>${escHtml(post.title)}</b>`, ``];
  if (post.kind === "paper" || post.kind === "mock") {
    if (post.exam) lines.push(`🎯 परीक्षा: ${escHtml(post.exam)}${post.year ? " " + escHtml(String(post.year)) : ""}`);
    if (post.questions) lines.push(`❓ सवाल: ${post.questions}`);
    if (post.kind === "mock" && post.duration) lines.push(`⏱ समय: ${post.duration} मिनट`);
    if (post.hasMock) lines.push(`📝 इसी पेज से Mock Test भी दे सकते हैं`);
  } else if (post.kind === "admit" || post.kind === "old") {
    if (post.org) lines.push(`🏢 विभाग: ${escHtml(post.org)}`);
    if (post.exam) lines.push(`🎯 परीक्षा: ${escHtml(post.exam)}${post.year ? " " + escHtml(String(post.year)) : ""}`);
    if (post.examdate) lines.push(`📅 परीक्षा तिथि: ${escHtml(/^\d{4}-\d{2}-\d{2}$/.test(post.examdate) ? fmtDate(post.examdate) : post.examdate)}`);
  } else if (post.kind === "update") {
    if (post.summary) lines.push(escHtml(post.summary));
  } else {
    if (post.org) lines.push(`🏢 विभाग: ${escHtml(post.org)}`);
    if (post.vacancies) lines.push(`🔢 कुल पद: ${escHtml(String(post.vacancies))}`);
    if (post.lastdate) lines.push(`📅 अंतिम तिथि: ${escHtml(fmtDate(post.lastdate))}`);
  }
  const cta = post.kind === "mock" ? "अभी टेस्ट दो" : post.kind === "paper" ? "सवाल और उत्तर देखें" : post.kind === "admit" ? "Admit Card डाउनलोड करें" : post.kind === "old" ? "PDF पढ़ें / डाउनलोड करें" : "पूरी जानकारी देखें";
  if (lines[lines.length - 1] !== ``) lines.push(``);
  lines.push(`👉 <b>${cta}:</b>`);
  lines.push(escHtml(fullUrl));

  const text = customText || lines.join("\n");

  try {
    const tg = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: CHAT_ID,
        text,
        parse_mode: "HTML",
        link_preview_options: { url: fullUrl, prefer_large_media: true },
      }),
    });
    const res = await tg.json();
    if (!res.ok) {
      await sb.from("telegram_posts").delete().eq("slug", slug);
      return reply(502, false, `Telegram ने मना किया: ${res.description ?? tg.status}. (बॉट चैनल में एडमिन है? CHAT_ID सही है?)`);
    }
    await sb.from("telegram_posts").update({
      status: "sent",
      message_id: res.result?.message_id ?? null,
      sent_at: new Date().toISOString(),
    }).eq("slug", slug);
    return reply(200, true, "Telegram पर भेज दिया ✅");
  } catch {
    await sb.from("telegram_posts").delete().eq("slug", slug);
    return reply(502, false, "Telegram तक पहुँच नहीं हो पाई। दोबारा कोशिश करो।");
  }
});
