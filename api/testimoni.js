// Daftar testimoni yang sudah disetujui, untuk ditampilkan di folder "Kata orang-orang tentang saya".
const kv = require('./_kv');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Metode tidak diizinkan.' });
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
  if (!kv.conf()) return res.status(200).json({ items: [] });
  try {
    const kodes = (await kv.cmd(['SMEMBERS', 'invs'])) || [];
    if (!kodes.length) return res.status(200).json({ items: [] });
    const raw = (await kv.cmd(['MGET'].concat(kodes.map(k => 'tes:' + k)))) || [];
    const items = [];
    raw.forEach(v => {
      let t = null;
      try { t = v ? JSON.parse(v) : null; } catch (e) { t = null; }
      if (t && t.status === 'approved') items.push({ nama: t.nama, rel: t.perusahaan ? t.jabatan + ' · ' + t.perusahaan : t.jabatan, t: t.isi, ts: t.ts });
    });
    items.sort((a, b) => a.ts - b.ts);
    return res.status(200).json({ items: items.map(i => ({ nama: i.nama, rel: i.rel, t: i.t })) });
  } catch (e) {
    return res.status(200).json({ items: [] });
  }
};
