// Menerima kiriman formulir studi kasus dan meneruskannya ke email pemilik situs lewat Resend.
// Variabel lingkungan (diisi di dashboard Vercel, bukan di kode):
//   RESEND_API_KEY  kunci API dari resend.com
//   TO_EMAIL        email tujuan (email Andrew)
const hits = new Map(); // pembatasan sederhana per IP (berlaku selama instance fungsi hidup)
const LIMIT = 5, WINDOW = 60 * 60 * 1000;

function clean(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Metode tidak diizinkan.' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};

  // Honeypot: kolom tersembunyi yang hanya diisi bot. Pura-pura sukses.
  if (clean(body.web, 50)) return res.status(200).json({ ok: true });

  const kasus = clean(body.kasus, 400);
  const kontak = clean(body.kontak, 120);
  if (kasus.length < 20) return res.status(400).json({ error: 'Kasus terlalu pendek.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(kontak)) return res.status(400).json({ error: 'Email tidak valid.' });

  const ip = clean((req.headers['x-forwarded-for'] || '').split(',')[0], 60) || 'x';
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < WINDOW);
  if (arr.length >= LIMIT) return res.status(429).json({ error: 'Terlalu banyak kiriman. Coba lagi nanti.' });
  arr.push(now); hits.set(ip, arr);

  const key = process.env.RESEND_API_KEY, to = process.env.TO_EMAIL;
  if (!key || !to) return res.status(500).json({ error: 'Layanan belum dikonfigurasi.' });

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'Portofolio Andrew <onboarding@resend.dev>',
        to: [to],
        reply_to: kontak,
        subject: 'Studi kasus dari portofolio',
        text: 'Kasus:\n\n' + kasus + '\n\nBalas ke: ' + kontak
      })
    });
    if (!r.ok) return res.status(502).json({ error: 'Gagal mengirim.' });
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(502).json({ error: 'Gagal mengirim.' });
  }
};
