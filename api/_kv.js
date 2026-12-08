// Pembantu kecil untuk Upstash Redis lewat REST (tanpa paket npm).
// Variabel lingkungan dipasang otomatis oleh integrasi Upstash di Vercel.
// Dua pasang nama didukung: UPSTASH_REDIS_REST_* dan KV_REST_API_*.
const crypto = require('crypto');

function conf() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

// Menjalankan satu perintah Redis, misalnya cmd(['GET','kunci']).
async function cmd(args) {
  const c = conf();
  if (!c) throw new Error('kv-belum-dikonfigurasi');
  const r = await fetch(c.url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(args)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error('kv-gagal');
  return j.result;
}

async function getJson(key) {
  const v = await cmd(['GET', key]);
  if (v == null) return null;
  try { return JSON.parse(v); } catch (e) { return null; }
}

async function setJson(key, obj) {
  return cmd(['SET', key, JSON.stringify(obj)]);
}

function clean(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}

function body(req) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  return b || {};
}

// Perbandingan waktu-konstan untuk kunci admin.
function sameSecret(a, b) {
  const x = crypto.createHash('sha256').update(String(a || '')).digest();
  const y = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(x, y);
}

// Kode undangan: 10 karakter huruf kecil dan angka, acak.
function newCode() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(10);
  let s = '';
  for (let i = 0; i < 10; i++) s += abc[bytes[i] % abc.length];
  return s;
}

const hits = new Map(); // pembatasan sederhana per IP, berlaku selama instance fungsi hidup
function limited(req, name, limit, windowMs) {
  const ip = clean((req.headers['x-forwarded-for'] || '').split(',')[0], 60) || 'x';
  const k = name + ':' + ip, now = Date.now();
  const arr = (hits.get(k) || []).filter(t => now - t < windowMs);
  if (arr.length >= limit) { hits.set(k, arr); return true; }
  arr.push(now); hits.set(k, arr);
  return false;
}

async function email(subject, text, replyTo) {
  const key = process.env.RESEND_API_KEY, to = process.env.TO_EMAIL;
  if (!key || !to) return false;
  try {
    const payload = { from: 'Portofolio Andrew <onboarding@resend.dev>', to: [to], subject, text };
    if (replyTo) payload.reply_to = replyTo;
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return r.ok;
  } catch (e) { return false; }
}

module.exports = { cmd, getJson, setJson, clean, body, sameSecret, newCode, limited, email, conf };
