// Halaman privat pemilik situs: buat undangan, lihat kiriman, setujui, tolak, cabut atau hapus.
// Dilindungi ADMIN_KEY (variabel lingkungan Vercel), dikirim lewat header x-admin-key.
const kv = require('./_kv');

const RE_KODE = /^[a-z0-9]{10}$/;

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Metode tidak diizinkan.' });
  if (!process.env.ADMIN_KEY || !kv.conf()) return res.status(503).json({ error: 'Layanan belum dikonfigurasi.' });

  const sent = req.headers['x-admin-key'];
  if (!kv.sameSecret(sent, process.env.ADMIN_KEY)) {
    // Hanya percobaan yang gagal yang dibatasi, supaya kunci tidak bisa ditebak.
    if (kv.limited(req, 'admin-gagal', 10, 60 * 60 * 1000)) return res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi nanti.' });
    return res.status(401).json({ error: 'Kunci salah.' });
  }

  const b = kv.body(req);
  const act = kv.clean(b.aksi, 20);
  try {
    if (act === 'list') {
      const kodes = (await kv.cmd(['SMEMBERS', 'invs'])) || [];
      if (!kodes.length) return res.status(200).json({ items: [] });
      const invs = await kv.cmd(['MGET'].concat(kodes.map(k => 'inv:' + k)));
      const tes = await kv.cmd(['MGET'].concat(kodes.map(k => 'tes:' + k)));
      const items = kodes.map((k, i) => {
        let inv = null, t = null;
        try { inv = invs[i] ? JSON.parse(invs[i]) : null; } catch (e) {}
        try { t = tes[i] ? JSON.parse(tes[i]) : null; } catch (e) {}
        return inv ? { kode: k, label: inv.label, catatan: inv.catatan || '', status: inv.status, dibuat: inv.dibuat, tes: t } : null;
      }).filter(Boolean).sort((a, c) => c.dibuat - a.dibuat);
      return res.status(200).json({ items });
    }

    if (act === 'buat') {
      const label = kv.clean(b.label, 80);
      const catatan = kv.clean(b.catatan, 80); // catatan pribadi, hanya tampil di halaman admin
      if (label.length < 2) return res.status(400).json({ error: 'Isi nama orang yang diundang.' });
      let kode = '';
      for (let i = 0; i < 5; i++) {
        const c = kv.newCode();
        const ok = await kv.cmd(['SET', 'inv:' + c, JSON.stringify({ label, catatan, status: 'open', dibuat: Date.now() }), 'NX']);
        if (ok === 'OK') { kode = c; break; }
      }
      if (!kode) return res.status(500).json({ error: 'Gagal membuat kode. Coba lagi.' });
      await kv.cmd(['SADD', 'invs', kode]);
      return res.status(200).json({ ok: true, kode, label });
    }

    const kode = kv.clean(b.kode, 20).toLowerCase();
    if (!RE_KODE.test(kode)) return res.status(400).json({ error: 'Kode tidak valid.' });

    if (act === 'setuju' || act === 'tolak') {
      const t = await kv.getJson('tes:' + kode);
      if (!t) return res.status(404).json({ error: 'Belum ada kiriman untuk undangan ini.' });
      t.status = act === 'setuju' ? 'approved' : 'rejected';
      await kv.setJson('tes:' + kode, t);
      return res.status(200).json({ ok: true, status: t.status });
    }

    if (act === 'cabut') {
      const inv = await kv.getJson('inv:' + kode);
      if (!inv) return res.status(404).json({ error: 'Undangan tidak ditemukan.' });
      if (inv.status === 'used') return res.status(409).json({ error: 'Undangan sudah dipakai.' });
      inv.status = 'revoked';
      await kv.setJson('inv:' + kode, inv);
      return res.status(200).json({ ok: true });
    }

    if (act === 'hapus') {
      await kv.cmd(['DEL', 'inv:' + kode, 'tes:' + kode]);
      await kv.cmd(['SREM', 'invs', kode]);
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: 'Aksi tidak dikenal.' });
  } catch (e) {
    return res.status(502).json({ error: 'Gagal memproses. Coba lagi.' });
  }
};
