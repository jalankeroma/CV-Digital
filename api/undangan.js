// Undangan testimoni.
//   GET  /api/undangan?u=KODE   cek kode, kembalikan nama yang diundang
//   POST /api/undangan          kirim testimoni dengan kode (sekali pakai)
// Data di Upstash Redis:
//   inv:KODE  {label, status: open|used|revoked, dibuat}
//   tes:KODE  {nama, jabatan, isi, status: pending|approved|rejected, ts}
const kv = require('./_kv');

const RE_KODE = /^[a-z0-9]{10}$/;

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!kv.conf()) return res.status(503).json({ error: 'Layanan belum dikonfigurasi.' });

  try {
    if (req.method === 'GET') {
      if (kv.limited(req, 'u-get', 30, 60 * 60 * 1000)) return res.status(429).json({ error: 'Terlalu banyak percobaan.' });
      const kode = kv.clean(req.query && req.query.u, 20).toLowerCase();
      if (!RE_KODE.test(kode)) return res.status(404).json({ error: 'Undangan tidak ditemukan.' });
      const inv = await kv.getJson('inv:' + kode);
      if (!inv || inv.status === 'revoked') return res.status(404).json({ error: 'Undangan tidak ditemukan.' });
      if (inv.status === 'used') return res.status(200).json({ status: 'used' });
      return res.status(200).json({ status: 'open', nama: inv.label });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Metode tidak diizinkan.' });

    const b = kv.body(req);
    if (kv.clean(b.web, 50)) return res.status(200).json({ ok: true }); // honeypot: pura-pura sukses
    if (kv.limited(req, 'u-post', 8, 60 * 60 * 1000)) return res.status(429).json({ error: 'Terlalu banyak kiriman. Coba lagi nanti.' });

    const kode = kv.clean(b.u, 20).toLowerCase();
    const nama = kv.clean(b.nama, 80);
    const jabatan = kv.clean(b.jabatan, 120);
    const perusahaan = kv.clean(b.perusahaan, 120);
    const isi = kv.clean(b.isi, 500);
    if (!RE_KODE.test(kode)) return res.status(404).json({ error: 'Undangan tidak ditemukan.' });
    if (nama.length < 2) return res.status(400).json({ error: 'Isi nama Anda.' });
    if (jabatan.length < 2) return res.status(400).json({ error: 'Isi jabatan atau hubungan kerja dengan Andrew.' });
    if (perusahaan.length < 2) return res.status(400).json({ error: 'Isi nama perusahaan.' });
    if (isi.length < 20) return res.status(400).json({ error: 'Testimoni terlalu pendek (minimal 20 karakter).' });
    if (b.setuju !== true) return res.status(400).json({ error: 'Centang persetujuan tampil di situs.' });

    const inv = await kv.getJson('inv:' + kode);
    if (!inv || inv.status === 'revoked') return res.status(404).json({ error: 'Undangan tidak ditemukan.' });
    if (inv.status === 'used') return res.status(409).json({ error: 'Undangan ini sudah dipakai.' });

    // SET ... NX: hanya satu kiriman yang bisa menang untuk satu kode.
    const claimed = await kv.cmd(['SET', 'tes:' + kode, JSON.stringify({ nama, jabatan, perusahaan, isi, status: 'pending', ts: Date.now() }), 'NX']);
    if (claimed !== 'OK') return res.status(409).json({ error: 'Undangan ini sudah dipakai.' });
    await kv.setJson('inv:' + kode, Object.assign({}, inv, { status: 'used' }));

    const host = req.headers['x-forwarded-host'] || req.headers.host || '';
    await kv.email(
      'Testimoni baru menunggu persetujuan',
      'Dari: ' + nama + ' (' + jabatan + ', ' + perusahaan + ')\nUndangan: ' + inv.label + '\n\n' + isi + '\n\nSetujui atau tolak di: https://' + host + '/admin'
    );
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(502).json({ error: 'Gagal memproses. Coba lagi sebentar lagi.' });
  }
};
