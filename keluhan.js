// Tab "Analisis Keluhan & Gangguan": laporan pelanggan dari EIS (keluhan & gangguan media)
// disandingkan dengan realisasi penggantian kWh meter dari spreadsheet kontrak.
// Data rekap disimpan terenkripsi di data/keluhan/ringkasan.enc (dibuat tools/olah_keluhan.py),
// dibuka dengan kunci data yang sama seperti data DIL setelah kata sandi dimasukkan.
// Setiap bagian punya pilihan sendiri: Jenis laporan dan Tahun.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const h = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const BLN_PANJANG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const loc = d3.formatLocale({ decimal: ',', thousands: '.', grouping: [3], currency: ['Rp ', ''] });
  const f0 = loc.format(',.0f'), f1 = loc.format(',.1f'), f2 = loc.format(',.2f');
  const pct = (v) => f1(v) + '%';
  const menit = (jam) => f0(Math.round(jam * 60));
  const juta = (rp) => 'Rp ' + f1(rp / 1e6) + ' jt';
  const sum = (a, f) => a.reduce((s, r) => s + (typeof f === 'function' ? f(r) : +r[f]), 0);
  const COL = { lap: 'var(--c1)', adm: 'var(--c2)', na: 'var(--cds-chart-muted)', thLama: 'var(--c5)', thBaru: 'var(--c1)', line: 'var(--c3)' };
  const warnaKel = (k) => (k === 'Pekerjaan lapangan' ? COL.lap : k === 'Layanan & administrasi' ? COL.adm : COL.na);
  const JENIS_NAMA = { Keluhan: 'keluhan', Gangguan: 'gangguan', semua: 'keluhan + gangguan' };

  // ---------- realtime: penggantian kWh meter dari sheet kontraktor yang sedang dimuat dashboard ----------
  const GANTI_KAT = ['PASKA 1 PHASA', 'PRABAYAR 1 PHASA', 'PRABAYAR 3 PHASA'];
  const RUSAK_RE = /RUSAK|RELAY|KEYPAD|LCD|DISPLAY|TERBAKAR|MACET|BURAM|PECAH|TIDAK BER|ERROR|TOKEN|SERANGGA|BOROS|PETIR|BLANK|PERIKSA|MATI|NOL/;   // sama dengan olah_keluhan.py
  const spjDari = (v) => (String(v || '').match(/\d{3,4}/) || [''])[0].padStart(4, '0');
  dash.calc('kl_ganti_live', {
    title: 'Penggantian kWh meter per kontrak per bulan (sheet kontraktor)',
    fn: (ctx) => {
      const acc = {}, out = [];
      ctx.list.forEach((c) => {
        const spj = spjDari(c.spj);
        out.push({ tipe: 'kontrak', spj, tahun_kontrak: c.tahun });
        (ctx.src[c.id] || []).forEach((r) => {
          if (r.jenis !== 'Meter' || !GANTI_KAT.includes(r.kategori)) return;
          const fasa = /3 PHASA/.test(r.kategori) ? '3P' : '1P', rusak = RUSAK_RE.test(String(r.alasan || '').toUpperCase());
          const k = [spj, r.bulan || '', fasa, rusak].join('|');
          (acc[k] = acc[k] || { tipe: 'ganti', spj, tahun_kontrak: c.tahun, bulan: r.bulan || '', fasa, rusak, jumlah: 0 }).jumlah++;
        });
      });
      return out.concat(Object.values(acc));
    },
  });

  // pilihan tiap bagian (diisi setelah data terbaca)
  const S = { d: null, a: null, lebar: 0, f: { tren: {}, kat: {}, kwh: {}, lap: {} } };

  // ---------- tooltip & legenda (gaya sama dengan grafik lain) ----------
  const tip = (box) => {
    let t = box.querySelector(':scope > .rp-tip');
    if (!t) { t = h('div', 'rp-tip'); t.hidden = true; box.append(t); }
    return {
      show(ev, title, lines) {
        t.replaceChildren(h('div', 't', title));
        lines.forEach(([c, name, val]) => { const l = h('div'); if (c) { const sw = h('span', 'sw'); sw.style.background = c; l.append(sw); } l.append(document.createTextNode(name + ': ' + val)); t.append(l); });
        t.hidden = false;
        const b = box.getBoundingClientRect();
        let x = ev.clientX - b.left + 12, y = ev.clientY - b.top + 12;
        if (x + t.offsetWidth > b.width) x = Math.max(0, ev.clientX - b.left - t.offsetWidth - 12);
        if (y + t.offsetHeight > b.height + 40) y = Math.max(0, ev.clientY - b.top - t.offsetHeight - 12);
        t.style.left = x + 'px'; t.style.top = y + 'px';
      },
      hide() { t.hidden = true; },
    };
  };
  const legenda = (el, items) => {
    if (!el) return;
    el.replaceChildren(...items.map(([c, name, garis]) => { const s = h('span'); const i = h('i', garis ? 'kl-garis' : ''); i.style.background = c; s.append(i, document.createTextNode(name)); return s; }));
  };
  const catatan = (id, teks) => { const el = $('#' + id); if (!el) return; el.textContent = teks || ''; el.hidden = !teks; };
  const svgDi = (el, W, H, label) => d3.select(el).append('svg').attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', label);
  const sumbuY = (svg, y, m, W) => svg.append('g').attr('class', 'kl-ax').attr('transform', `translate(${m.l},0)`)
    .call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat(f0)).call((g) => g.select('.domain').remove());
  const sumbuX = (svg, x, m, H, vals) => svg.append('g').attr('class', 'kl-ax x').attr('transform', `translate(0,${H - m.b})`)
    .call(d3.axisBottom(x).tickValues(vals).tickSize(0).tickPadding(8)).call((g) => g.select('.domain').remove());
  const jarangkan = (vals, W) => (W < 560 ? vals.filter((_, i) => i % 2 === 0) : vals);

  // ---------- bantuan data ----------
  const bulanAkhir = (th) => (th === S.a.TH ? S.a.M : 12);          // bulan terakhir yang datanya lengkap
  const cocokJenis = (r, jenis) => jenis === 'semua' || r.jenis === jenis;
  const bulananDari = (th, jenis) => d3.range(1, bulanAkhir(th) + 1).map((b) => {
    const rs = S.d.bulanan.filter((r) => r.tahun === th && r.bulan === b && cocokJenis(r, jenis));
    return { bulan: b, ada: rs.length > 0, valid: sum(rs, 'valid'), lapangan: sum(rs, 'lapangan') };
  });
  const adaGangguan = (th) => d3.range(1, bulanAkhir(th) + 1).filter((b) => S.d.bulanan.some((r) => r.tahun === th && r.bulan === b && r.jenis === 'Gangguan'));
  const catatanGangguan = (th, jenis) => {
    if (jenis === 'Keluhan') return '';
    const ada = adaGangguan(th);
    if (ada.length >= bulanAkhir(th)) return '';
    return 'Data gangguan ' + th + ' hanya tersedia untuk ' + (ada.length ? ada.map((b) => BLN_PANJANG[b - 1]).join(', ') : 'tidak ada bulan') + (jenis === 'semua' ? '; bulan lain hanya berisi keluhan.' : '.');
  };

  // ---------- angka ringkasan (kartu atas & kesimpulan) ----------
  function hitung(d) {
    const akhir = new Date(d.data_sampai + 'T00:00:00');
    let M = akhir.getMonth() + 1;
    if (akhir.getDate() < new Date(akhir.getFullYear(), M, 0).getDate()) M -= 1;
    const TH = akhir.getFullYear(), TL = TH - 1;
    const tahun = Array.from(new Set(d.bulanan.map((r) => r.tahun))).sort((a, b) => b - a);
    const b = (th, jenis) => d.bulanan.filter((r) => r.tahun === th && r.jenis === jenis && r.bulan <= M);
    const rk = (th, jenis) => d.ringkasan.find((r) => r.tahun === th && r.jenis === jenis) || {};
    const k25 = sum(b(TL, 'Keluhan'), 'valid'), k26 = sum(b(TH, 'Keluhan'), 'valid'), g26 = sum(b(TH, 'Gangguan'), 'valid');
    const lap26 = sum(b(TH, 'Keluhan'), 'lapangan') + sum(b(TH, 'Gangguan'), 'lapangan');
    const topLap = d3.rollups(d.kategori.filter((r) => r.tahun === TH && r.kelompok === 'Pekerjaan lapangan' && r.kategori !== 'Padam (tanpa rincian)'), (v) => sum(v, 'laporan'), (r) => r.kategori).sort((a, c) => c[1] - a[1]);
    return { TH, TL, M, tahun, rk, k25, k26, g26, lap26, topLap, rentang: 'Jan–' + BLN[M - 1],
      chg: k25 ? (100 * (k26 - k25)) / k25 : 0, pctLap: (100 * lap26) / Math.max(1, k26 + g26),
      adaJenisLap: d.lapangan_bulanan.some((r) => r.jenis) };
  }
  // angka bagian kWh meter untuk satu tahun & jenis laporan
  function hitungKwh(th, jenis) {
    const M = bulanAkhir(th);
    const lapK = (r) => (jenis !== 'Gangguan' ? r.laporan_kwh_keluhan : 0) + (jenis !== 'Keluhan' ? r.laporan_kwh_gangguan : 0);
    const gnt = (r) => r.ganti_rusak + r.ganti_tua;
    const gb = d3.range(1, M + 1).map((b) => S.d.ganti_bulanan.find((r) => r.tahun === th && r.bulan === b) || { tahun: th, bulan: b, ganti_rusak: 0, ganti_tua: 0, periksa: 0, biaya_jasa_rp: 0, laporan_kwh_keluhan: 0, laporan_kwh_gangguan: 0 });
    let kum = 0; const kumulatif = gb.map((r) => (kum += gnt(r)));
    const xs = [], ys = []; gb.forEach((r, i) => { if (i >= 2) { xs.push(kumulatif[i - 2]); ys.push(lapK(r)); } });
    const korelasi = (() => { if (xs.length < 4 || !d3.deviation(ys) || !d3.deviation(xs)) return null; const mx = d3.mean(xs), my = d3.mean(ys); const c = d3.sum(xs, (x, i) => (x - mx) * (ys[i] - my)); return c / Math.sqrt(d3.sum(xs, (x) => (x - mx) ** 2) * d3.sum(ys, (y) => (y - my) ** 2)); })();
    const awal = gb.slice(0, -2), baru = gb.slice(-2);
    return { th, M, gb, lapK, gnt, korelasi, ganti: sum(gb, gnt), rusak: sum(gb, 'ganti_rusak'), biaya: sum(gb, 'biaya_jasa_rp'),
      lapAwal: awal.length ? sum(awal, lapK) / awal.length : 0, lapBaru: baru.length ? sum(baru, lapK) / baru.length : 0,
      puncak: gb.reduce((a, r) => (gnt(r) > gnt(a) ? r : a), gb[0]),
      periodeAwal: BLN[0] + '–' + BLN[Math.max(0, M - 3)], periodeBaru: BLN[M - 2] + '–' + BLN[M - 1] };
  }

  // ---------- kartu atas ----------
  function gambarAtas() {
    const d = S.d, A = S.a;
    $('#kl-periode').textContent = 'Data s.d. ' + new Date(d.data_sampai + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) +
      ' · dibandingkan ' + A.rentang + ' · tanpa laporan batal';
    gambarLencana();
    const I = LIVE.aktif && LIVE.info ? LIVE.info : null, war = [];
    if (I && Number(I.baris_tak_terbaca) > 0) war.push(f0(Number(I.baris_tak_terbaca)) + ' baris di spreadsheet keluhan/gangguan tidak terbaca (tanggal lapor kosong/format tidak dikenali) dan tidak dihitung. Rinciannya ada di sheet "catatan" pada spreadsheet REKAP DASHBOARD KELUHAN.');
    const thNow = new Date().getFullYear();
    if (I && I.tahun_sumber && !String(I.tahun_sumber).split(',').map(Number).includes(thNow)) war.push('Spreadsheet "LAPORAN KELUHAN DAN GANGGUAN MEDIA ' + thNow + '" belum ada di folder Laporan gangguan dan keluhan (atau belum tersambung). Setelah dibuat, buka spreadsheet REKAP DASHBOARD KELUHAN sekali agar tersambung otomatis.');
    catatan('kl-warn', war.join(' '));
    const take = $('#kl-take'); take.replaceChildren();
    const b = (t) => h('b', null, t);
    take.append('Sepanjang ' + A.rentang + ' ' + A.TH + ', keluhan pelanggan ', b((A.chg < 0 ? 'turun ' : 'naik ') + pct(Math.abs(A.chg))),
      ' dibanding periode yang sama ' + A.TL + '. ', b(pct(A.pctLap)), ' laporan keluhan + gangguan membutuhkan petugas turun ke lapangan, terbanyak untuk ',
      b((A.topLap[0] || ['—'])[0]), ' dan ', b((A.topLap[1] || ['—'])[0]), '.');
    const kpi = (id, val, sub) => { const el = $('#' + id); if (!el) return; el.querySelector('.val').textContent = val; const s = el.querySelector('.sub'); s.replaceChildren(); if (Array.isArray(sub)) s.append(...sub); else s.textContent = sub; };
    kpi('kl-k-kel', f0(A.k26), [h('span', A.chg < 0 ? 'ok' : 'bad', (A.chg < 0 ? '▼ ' : '▲ ') + pct(Math.abs(A.chg))), ' dibanding ' + f0(A.k25) + ' (' + A.rentang + ' ' + A.TL + ')']);
    kpi('kl-k-ggn', f0(A.g26), 'rata-rata ' + f0(A.g26 / A.M) + ' per bulan · ' + A.rentang + ' ' + A.TH);
    kpi('kl-k-lap', pct(A.pctLap), f0(A.lap26) + ' laporan: kWh meter, MCB, kabel, tiang, padam');
    kpi('kl-k-pulih', menit(A.rk(A.TH, 'Gangguan').median_pulih_jam || 0) + ' mnt', 'separuh gangguan pulih lebih cepat dari ini · keluhan: ' + menit(A.rk(A.TH, 'Keluhan').median_pulih_jam || 0) + ' mnt');
  }

  // ---------- 1. tren laporan ----------
  function gambarTren() {
    const el = $('#kl-tren'), A = S.a, { jenis, th } = S.f.tren;
    el.replaceChildren();
    const W = el.clientWidth; if (!W) return;
    const H = 300, m = { t: 22, r: 12, b: 28, l: 48 };
    const t = tip(el), nama = JENIS_NAMA[jenis];
    if (th === 'banding') {
      catatan('kl-tren-note', catatanGangguan(A.TL, jenis));
      legenda($('#kl-tren-leg'), [[COL.thLama, String(A.TL)], [COL.thBaru, String(A.TH)]]);
      $('#kl-tren-cap').textContent = 'Jumlah ' + nama + ' sah per bulan.' + (A.M < 12 ? ' ' + BLN_PANJANG[A.M] + ' ' + A.TH + ' belum ditampilkan karena datanya belum lengkap.' : '');
      const ser = [A.TL, A.TH].map((y) => ({ y, c: y === A.TL ? COL.thLama : COL.thBaru, pts: bulananDari(y, jenis).filter((p) => p.ada) }));
      const x = d3.scalePoint(BLN, [m.l, W - m.r]).padding(0.4);
      const y = d3.scaleLinear([0, (d3.max(ser.flatMap((s) => s.pts), (p) => p.valid) || 1) * 1.12], [H - m.b, m.t]).nice();
      const svg = svgDi(el, W, H, 'Grafik garis ' + nama + ' per bulan ' + A.TL + ' dan ' + A.TH);
      sumbuY(svg, y, m, W); sumbuX(svg, x, m, H, jarangkan(BLN, W));
      ser.forEach((s) => {
        svg.append('path').attr('d', d3.line().x((p) => x(BLN[p.bulan - 1])).y((p) => y(p.valid))(s.pts)).attr('fill', 'none').style('stroke', s.c).attr('stroke-width', 3);
        svg.append('g').selectAll('circle').data(s.pts).join('circle').attr('cx', (p) => x(BLN[p.bulan - 1])).attr('cy', (p) => y(p.valid)).attr('r', 4).style('fill', s.c).style('stroke', 'var(--color-panel)').attr('stroke-width', 2);
      });
      const ujung = ser.map((s) => s.pts[s.pts.length - 1]).filter(Boolean);
      const maxV = d3.max(ujung, (p) => p.valid);
      ujung.forEach((p) => svg.append('text').attr('class', 'strong').attr('x', x(BLN[p.bulan - 1])).attr('y', y(p.valid) + (p.valid === maxV ? -10 : 18)).attr('text-anchor', 'middle').text(f0(p.valid)));
      svg.append('g').selectAll('rect').data(BLN).join('rect').attr('x', (b) => x(b) - x.step() / 2).attr('width', x.step()).attr('y', m.t).attr('height', H - m.t - m.b).attr('fill', 'transparent')
        .on('pointermove', (ev, b) => { const i = BLN.indexOf(b) + 1; const v = (s) => { const p = s.pts.find((p) => p.bulan === i); return p ? f0(p.valid) : 'tidak ada data'; }; t.show(ev, BLN_PANJANG[i - 1], ser.map((s) => [s.c, String(s.y), v(s)])); })
        .on('pointerleave', () => t.hide());
      // bandingkan hanya bulan yang datanya ada di kedua tahun
      const sama = d3.range(1, A.M + 1).filter((b) => ser.every((s) => s.pts.some((p) => p.bulan === b)));
      const [lama, baru] = ser.map((s) => sum(s.pts.filter((p) => sama.includes(p.bulan)), 'valid'));
      if (sama.length && lama) {
        const ch = (100 * (baru - lama)) / lama;
        let teks = 'Artinya: pada bulan yang datanya ada di kedua tahun (' + (sama.length === 1 ? BLN_PANJANG[sama[0] - 1] : BLN[sama[0] - 1] + '–' + BLN[sama[sama.length - 1] - 1]) + '), ' + nama + ' ' + A.TH + ' ' + (ch < 0 ? 'turun ' : 'naik ') + pct(Math.abs(ch)) + ' dibanding ' + A.TL + ' (' + f0(lama) + ' → ' + f0(baru) + ').';
        if (jenis === 'Keluhan') { const q1 = d3.mean(ser[0].pts.filter((p) => p.bulan <= 3), (p) => p.valid), lain = d3.mean(ser[0].pts.filter((p) => p.bulan > 3), (p) => p.valid); if (q1 > lain * 1.4) teks += ' Lonjakan Jan–Mar ' + A.TL + ' (rata-rata ' + f0(q1) + ' per bulan, dibanding ' + f0(lain) + ') sebagian besar berisi pertanyaan promo, undian dan tambah daya, bukan kerusakan.'; }
        $('#kl-tren-arti').textContent = teks;
      } else $('#kl-tren-arti').textContent = 'Artinya: belum ada bulan yang datanya tersedia di kedua tahun, jadi belum bisa dibandingkan.';
    } else {
      const y0 = Number(th);
      catatan('kl-tren-note', catatanGangguan(y0, jenis));
      legenda($('#kl-tren-leg'), [[COL.lap, 'Perlu pekerjaan lapangan'], [COL.na, 'Lainnya (tanpa keterangan, info, administrasi)']]);
      $('#kl-tren-cap').textContent = 'Jumlah ' + nama + ' sah per bulan ' + y0 + (y0 === A.TH ? ' (s.d. ' + BLN_PANJANG[A.M - 1] + ')' : '') + '.';
      const rows = bulananDari(y0, jenis).filter((p) => p.ada);
      if (!rows.length) { $('#kl-tren-arti').textContent = 'Tidak ada data untuk pilihan ini.'; return; }
      const x = d3.scaleBand(rows.map((r) => BLN[r.bulan - 1]), [m.l, W - m.r]).padding(0.25);
      const y = d3.scaleLinear([0, d3.max(rows, (r) => r.valid) * 1.12], [H - m.b, m.t]).nice();
      const svg = svgDi(el, W, H, 'Grafik batang ' + nama + ' per bulan ' + y0);
      sumbuY(svg, y, m, W); sumbuX(svg, x, m, H, jarangkan(rows.map((r) => BLN[r.bulan - 1]), W));
      const g = svg.append('g').selectAll('g').data(rows).join('g');
      const xb = (r) => x(BLN[r.bulan - 1]);
      g.append('rect').attr('x', xb).attr('width', x.bandwidth()).attr('y', (r) => y(r.lapangan)).attr('height', (r) => y(0) - y(r.lapangan)).attr('rx', 2).style('fill', COL.lap);
      g.append('rect').attr('x', xb).attr('width', x.bandwidth()).attr('y', (r) => y(r.valid)).attr('height', (r) => y(r.lapangan) - y(r.valid)).attr('rx', 2).style('fill', COL.na);
      if (x.bandwidth() >= 30) g.append('text').attr('class', 'strong').attr('x', (r) => xb(r) + x.bandwidth() / 2).attr('y', (r) => y(r.valid) - 6).attr('text-anchor', 'middle').text((r) => f0(r.valid));
      g.append('rect').attr('x', xb).attr('width', x.bandwidth()).attr('y', m.t).attr('height', H - m.t - m.b).attr('fill', 'transparent')
        .on('pointermove', (ev, r) => t.show(ev, BLN_PANJANG[r.bulan - 1] + ' ' + y0, [[null, 'Total', f0(r.valid)], [COL.lap, 'Perlu lapangan', f0(r.lapangan)], [COL.na, 'Lainnya', f0(r.valid - r.lapangan)]]))
        .on('pointerleave', () => t.hide());
      const top = rows.reduce((a, r) => (r.valid > a.valid ? r : a), rows[0]);
      const lapPct = (100 * sum(rows, 'lapangan')) / Math.max(1, sum(rows, 'valid'));
      $('#kl-tren-arti').textContent = 'Artinya: rata-rata ' + f0(sum(rows, 'valid') / rows.length) + ' ' + nama + ' per bulan, tertinggi di ' + BLN_PANJANG[top.bulan - 1] + ' (' + f0(top.valid) + '). ' + pct(lapPct) + ' di antaranya memerlukan petugas datang ke lokasi.';
    }
  }

  // ---------- 2. masalah terbanyak ----------
  function gambarKategori() {
    const { jenis, th } = S.f.kat, y0 = Number(th), nama = JENIS_NAMA[jenis];
    catatan('kl-kat-note', catatanGangguan(y0, jenis));
    const rows = d3.rollups(S.d.kategori.filter((r) => r.tahun === y0 && cocokJenis(r, jenis)), (v) => ({
      kategori: v[0].kategori, kelompok: v[0].kelompok, laporan: sum(v, 'laporan'),
      median_pulih_jam: v.length === 1 ? v[0].median_pulih_jam : null,     // median gabungan tidak bisa dijumlahkan
    }), (r) => r.kategori).map(([, v]) => v).sort((a, b) => b.laporan - a.laporan);
    const total = sum(rows, 'laporan') || 1;
    rows.forEach((r) => { r.persen = (100 * r.laporan) / total; });
    const el = $('#kl-kat'); el.replaceChildren();
    const max = d3.max(rows, (r) => r.laporan) || 1;
    rows.forEach((r) => {
      const it = h('div', 'kl-hb'); it.setAttribute('role', 'listitem');
      const top = h('div', 'kl-hb-top'); top.append(h('span', 'n', r.kategori), h('span', 'v', f0(r.laporan) + ' · ' + pct(r.persen)));
      const tr = h('div', 'kl-hb-tr'); const fl = h('i'); fl.style.width = (100 * r.laporan) / max + '%'; fl.style.background = warnaKel(r.kelompok); tr.append(fl);
      it.append(top, tr); el.append(it);
    });
    const lap = sum(rows.filter((r) => r.kelompok === 'Pekerjaan lapangan'), 'persen');
    $('#kl-kat-arti').textContent = rows.length ? 'Artinya: ' + rows[0].kategori + ' adalah masalah terbanyak (' + pct(rows[0].persen) + ' dari ' + f0(total) + ' ' + nama + ' ' + y0 + '). Sekitar ' + pct(lap) + ' laporan ini menimbulkan biaya lapangan (petugas dan/atau material).' : 'Tidak ada data untuk pilihan ini.';
    const tb = $('#kl-kat-tbl'); tb.replaceChildren();
    rows.forEach((r) => {
      const tr = h('tr');
      [[r.kategori, 'l'], [r.kelompok, 'l'], [f0(r.laporan)], [pct(r.persen)], [r.median_pulih_jam == null ? '—' : menit(r.median_pulih_jam)]].forEach(([v, c]) => tr.append(h('td', c || '', v)));
      tb.append(tr);
    });
  }

  // ---------- 3. kWh meter vs penggantian ----------
  function gambarKwh() {
    const { jenis, th } = S.f.kwh, y0 = Number(th), K = hitungKwh(y0, jenis), nama = JENIS_NAMA[jenis];
    const lain = y0 === S.a.TH ? S.a.TL : S.a.TH, KL = S.a.tahun.includes(lain) ? hitungKwh(lain, jenis) : null;
    catatan('kl-kwh-note', catatanGangguan(y0, jenis));
    const stat = (id, val, sub) => { const e = $('#' + id); if (!e) return; e.querySelector('.n').textContent = val; e.querySelector('small').textContent = sub; };
    const rentang = 'Jan–' + BLN[K.M - 1] + ' ' + y0;
    stat('kl-s-ganti', f0(K.ganti), 'meter diganti ' + rentang + (KL ? ' (' + lain + ': ' + f0(KL.ganti) + ')' : ''));
    stat('kl-s-biaya', juta(K.biaya), 'biaya jasa ' + rentang + ', belum PPN' + (KL ? ' (' + lain + ': ' + juta(KL.biaya) + ')' : ''));
    stat('kl-s-rusak', pct((100 * K.rusak) / Math.max(1, K.ganti)), 'diganti karena rusak; sisanya program meter tua');
    stat('kl-s-r', K.korelasi == null ? '—' : f2(K.korelasi).replace('-', '−'), K.korelasi == null ? 'data belum cukup' : K.korelasi <= -0.5 ? 'kuat: makin banyak meter diganti, laporan makin turun (jeda 2 bulan)' : K.korelasi < -0.3 ? 'sedang: laporan cenderung turun setelah penggantian' : K.korelasi >= 0.5 ? 'searah: laporan dan penggantian naik bersamaan (penggantian mengikuti laporan, dampaknya belum terlihat)' : 'lemah: belum terlihat hubungan yang jelas');
    legenda($('#kl-kwh-leg'), [[COL.lap, 'Diganti karena rusak'], ['var(--kl-tua)', 'Diganti karena meter tua'], [COL.line, 'Laporan kWh meter bermasalah (' + nama + ')', true]]);
    const el = $('#kl-kwh'); el.replaceChildren();
    const W = el.clientWidth;
    if (W) {
      const H = 320, m = { t: 22, r: 12, b: 28, l: 52 };
      const rows = K.gb;
      const x = d3.scaleBand(rows.map((r) => BLN[r.bulan - 1]), [m.l, W - m.r]).padding(0.25);
      const y = d3.scaleLinear([0, (d3.max(rows, (r) => Math.max(K.gnt(r), K.lapK(r))) || 1) * 1.12], [H - m.b, m.t]).nice();
      const svg = svgDi(el, W, H, 'Grafik batang meter diganti per bulan ' + y0 + ' dengan garis laporan kWh meter bermasalah');
      sumbuY(svg, y, m, W); sumbuX(svg, x, m, H, jarangkan(rows.map((r) => BLN[r.bulan - 1]), W));
      const xb = (r) => x(BLN[r.bulan - 1]);
      const g = svg.append('g').selectAll('g').data(rows).join('g');
      g.append('rect').attr('x', xb).attr('width', x.bandwidth()).attr('y', (r) => y(r.ganti_rusak)).attr('height', (r) => y(0) - y(r.ganti_rusak)).attr('rx', 2).style('fill', COL.lap);
      g.append('rect').attr('x', xb).attr('width', x.bandwidth()).attr('y', (r) => y(K.gnt(r))).attr('height', (r) => y(r.ganti_rusak) - y(K.gnt(r))).attr('rx', 2).style('fill', 'var(--kl-tua)');
      const cx = (r) => xb(r) + x.bandwidth() / 2;
      svg.append('path').attr('d', d3.line().x(cx).y((r) => y(K.lapK(r)))(rows)).attr('fill', 'none').style('stroke', COL.line).attr('stroke-width', 3);
      svg.append('g').selectAll('circle').data(rows).join('circle').attr('cx', cx).attr('cy', (r) => y(K.lapK(r))).attr('r', 4).style('fill', COL.line).style('stroke', 'var(--color-panel)').attr('stroke-width', 2);
      const t = tip(el);
      g.append('rect').attr('x', xb).attr('width', x.bandwidth()).attr('y', m.t).attr('height', H - m.t - m.b).attr('fill', 'transparent')
        .on('pointermove', (ev, r) => t.show(ev, BLN_PANJANG[r.bulan - 1] + ' ' + y0, [[COL.line, 'Laporan kWh meter', f0(K.lapK(r))], [COL.lap, 'Diganti karena rusak', f0(r.ganti_rusak)], ['var(--kl-tua)', 'Diganti karena meter tua', f0(r.ganti_tua)], [null, 'Biaya jasa', 'Rp ' + f0(r.biaya_jasa_rp)]]))
        .on('pointerleave', () => t.hide());
    }
    const arah = K.lapBaru < K.lapAwal * 0.9 ? 'turun' : K.lapBaru > K.lapAwal * 1.1 ? 'naik' : 'relatif tetap';
    $('#kl-kwh-arti').textContent = K.ganti
      ? 'Artinya: penggantian memuncak di ' + BLN_PANJANG[K.puncak.bulan - 1] + ' (' + f0(K.gnt(K.puncak)) + ' meter). Laporan kWh meter ' + arah + ' dari rata-rata ' + f0(K.lapAwal) + ' per bulan (' + K.periodeAwal + ') menjadi ' + f0(K.lapBaru) + ' (' + K.periodeBaru + ').' + (K.korelasi != null && K.korelasi <= -0.5 ? ' Dampak penggantian baru terasa sekitar 2–3 bulan kemudian.' : '')
      : 'Belum ada realisasi penggantian tercatat untuk tahun ini.';
    const tb = $('#kl-kon-tbl'); tb.replaceChildren();
    S.d.kontrak.filter((r) => r.tahun_kontrak === y0).forEach((r) => {
      const tr = h('tr');
      [[r.kontrak + (r.realtime ? ' · realtime' : ''), 'l'], [f0(r.meter_diganti)], [pct(r.persen_rusak)], ['Rp ' + f0(r.biaya_jasa_rp)]].forEach(([v, c]) => tr.append(h('td', c || '', v)));
      tb.append(tr);
    });
  }

  // ---------- 4. tren masalah berbiaya lapangan ----------
  function gambarLapangan() {
    const A = S.a, { jenis, th } = S.f.lap, y0 = Number(th), el = $('#kl-lap'); el.replaceChildren();
    catatan('kl-lap-note', !A.adaJenisLap && jenis !== 'semua' ? 'Data yang terpasang belum memisahkan keluhan dan gangguan untuk bagian ini; yang tampil adalah gabungan keduanya.' : catatanGangguan(y0, jenis));
    const KAT = ['kWh meter bermasalah', 'Padam 1 pelanggan', 'Padam meluas', 'Kabel, tiang & pohon', 'MCB / pembatas daya', 'Tegangan tidak normal'];
    const M = bulanAkhir(y0), bulan = d3.range(1, M + 1).map((i) => BLN[i - 1]);
    const baris = S.d.lapangan_bulanan.filter((r) => r.tahun === y0 && (!A.adaJenisLap || cocokJenis(r, jenis)));
    const boxes = KAT.map((k) => {
      const b = h('div', 'kl-sm');
      const pts = bulan.map((nm, i) => ({ nm, i: i + 1, v: sum(baris.filter((x) => x.bulan === i + 1 && x.kategori === k), 'laporan') }));
      const awal = d3.mean(pts.slice(0, -2), (p) => p.v) || 0, akhir = d3.mean(pts.slice(-2), (p) => p.v) || 0;
      const ch = awal ? (100 * (akhir - awal)) / awal : 0;
      const top = h('div', 'kl-sm-top'); top.append(h('b', null, k), h('span', Math.abs(ch) < 10 ? 'kl-tag' : ch < 0 ? 'kl-tag ok' : 'kl-tag bad', Math.abs(ch) < 10 ? 'stabil' : (ch < 0 ? '▼ ' : '▲ ') + f0(Math.abs(ch)) + '%'));
      b.append(top); el.append(b); return { b, k, pts };
    });
    boxes.forEach(({ b, k, pts }) => {
      const W = b.clientWidth; if (!W) return;
      const H = 120, m = { t: 18, r: 22, b: 18, l: 22 };
      const x = d3.scalePoint(bulan, [m.l, W - m.r]);
      const y = d3.scaleLinear([0, (d3.max(pts, (p) => p.v) || 1) * 1.2], [H - m.b, m.t]);
      const svg = svgDi(b, W, H, 'Tren bulanan ' + k + ' ' + y0);
      svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(0)).attr('y2', y(0)).style('stroke', 'var(--cds-chart-axis)');
      svg.append('path').attr('d', d3.area().x((p) => x(p.nm)).y0(y(0)).y1((p) => y(p.v))(pts)).style('fill', COL.lap).style('opacity', 0.1);
      svg.append('path').attr('d', d3.line().x((p) => x(p.nm)).y((p) => y(p.v))(pts)).attr('fill', 'none').style('stroke', COL.lap).attr('stroke-width', 2.5);
      const ujung = [pts[0], pts[pts.length - 1]];
      svg.selectAll('circle').data(ujung).join('circle').attr('cx', (p) => x(p.nm)).attr('cy', (p) => y(p.v)).attr('r', 3.5).style('fill', COL.lap);
      ujung.forEach((p, i) => svg.append('text').attr('class', 'strong').attr('x', x(p.nm)).attr('y', y(p.v) - 7).attr('text-anchor', i ? 'end' : 'start').text(f0(p.v)));
      svg.append('text').attr('x', m.l).attr('y', H - 2).attr('text-anchor', 'start').text(bulan[0]);
      svg.append('text').attr('x', W - m.r).attr('y', H - 2).attr('text-anchor', 'end').text(bulan[bulan.length - 1]);
      const t = tip(b);
      svg.append('g').selectAll('rect').data(pts).join('rect').attr('x', (p) => x(p.nm) - x.step() / 2).attr('width', x.step()).attr('y', 0).attr('height', H).attr('fill', 'transparent')
        .on('pointermove', (ev, p) => t.show(ev, BLN_PANJANG[p.i - 1] + ' ' + y0, [[COL.lap, k, f0(p.v) + ' laporan']])).on('pointerleave', () => t.hide());
    });
  }

  // ---------- 5. kesimpulan (tahun berjalan) ----------
  function gambarKesimpulan() {
    const A = S.a, K = hitungKwh(A.TH, 'semua'), ul = $('#kl-simpul'); ul.replaceChildren();
    const rk = A.rk;
    const p1 = S.d.lapangan_bulanan.filter((r) => r.tahun === A.TH && r.kategori === 'Padam 1 pelanggan' && r.bulan <= A.M);
    const rataP = (a0, a1) => sum(p1.filter((r) => r.bulan >= a0 && r.bulan <= a1), 'laporan') / Math.max(1, a1 - a0 + 1);
    const p1Awal = rataP(1, A.M - 2), p1Baru = rataP(A.M - 1, A.M);
    const pk = (th) => rk(th, 'Keluhan').median_pulih_jam || 0;
    const poin = [
      [A.chg < 0 ? 'ok' : 'bad', 'Keluhan ' + (A.chg < 0 ? 'turun' : 'naik') + ' ' + pct(Math.abs(A.chg)) + '.', 'Dari ' + f0(A.k25) + ' menjadi ' + f0(A.k26) + ' keluhan (' + A.rentang + '). Waktu pemulihan keluhan juga ' + (pk(A.TH) <= pk(A.TL) ? 'membaik' : 'melambat') + ': median ' + menit(pk(A.TL)) + ' → ' + menit(pk(A.TH)) + ' menit.'],
      [K.korelasi != null && K.korelasi <= -0.5 ? 'ok' : 'warn', K.korelasi != null && K.korelasi <= -0.5 ? 'Belanja penggantian kWh meter sejalan dengan laporan, dengan jeda 2–3 bulan.' : 'Keterkaitan penggantian kWh meter dengan laporan belum jelas.', f0(K.ganti) + ' meter diganti (' + juta(K.biaya) + ' jasa). Laporan kWh meter ' + (K.lapBaru < K.lapAwal ? 'turun' : 'naik') + ' dari ' + f0(K.lapAwal) + ' ke ' + f0(K.lapBaru) + ' per bulan. Datanya baru ' + A.M + ' bulan, sehingga belum bisa disebut bukti sebab-akibat.'],
      ['warn', 'Sebagian besar penggantian bersifat pencegahan.', 'Hanya ' + pct((100 * K.rusak) / Math.max(1, K.ganti)) + ' meter diganti karena rusak; sisanya program meter tua. Saran: tetap prioritaskan meter rusak yang dilaporkan pelanggan karena paling cepat menurunkan keluhan.'],
      [p1Baru > p1Awal * 1.3 ? 'warn' : 'ok', '"Padam 1 pelanggan" ' + (p1Baru > p1Awal ? 'naik' : 'turun') + ' di ' + K.periodeBaru + '.', 'Rata-rata ' + f0(p1Baru) + ' per bulan, dari ' + f0(p1Awal) + ' di ' + K.periodeAwal + '. Teksnya seragam ("Tetangga tidak turut padam"), kemungkinan ada perubahan pilihan di formulir lapor. Sebagian laporan kWh meter mungkin hanya berpindah ke kategori ini, jadi perlu dicek.'],
      [(rk(A.TH, 'Keluhan').persen_batal || 0) > 10 ? 'warn' : 'ok', 'Keluhan berstatus batal ' + pct(rk(A.TH, 'Keluhan').persen_batal || 0) + '.', 'Tahun ' + A.TL + ' hanya ' + pct(rk(A.TL, 'Keluhan').persen_batal || 0) + '. Perlu dicek apakah ini laporan ganda; bila ya, ada beban kerja yang tidak tercatat sebagai penyelesaian.'],
      ['info', 'Pos biaya lain belum dibandingkan.', 'Kabel/tiang/pohon, padam meluas dan padam 1 pelanggan perlu disandingkan dengan realisasi pemeliharaan JTR/SR, rabas pohon dan kontrak yantek per bulan.'],
    ];
    poin.forEach(([tone, judul, isi]) => { const li = h('li', 'kl-pt ' + tone); const ic = h('span', 'kl-ic', tone === 'ok' ? '✓' : tone === 'info' ? 'i' : '!'); ic.setAttribute('aria-hidden', 'true'); const tx = h('div'); tx.append(h('b', null, judul), h('p', null, isi)); li.append(ic, tx); ul.append(li); });
  }

  const GAMBAR = { tren: () => gambarTren(), kat: () => gambarKategori(), kwh: () => gambarKwh(), lap: () => gambarLapangan() };
  function gambarSemua() {
    if (!S.d || $('#keluhan')?.hidden) return;
    try { gambarAtas(); Object.values(GAMBAR).forEach((f) => f()); gambarKesimpulan(); } catch (e) { console.error('Analisis keluhan', e); }
  }

  // ---------- dropdown Jenis laporan & Tahun di tiap bagian ----------
  function pasangPilihan() {
    const A = S.a;
    const isi = (sel, opsi, nilai) => { sel.replaceChildren(...opsi.map(([v, t]) => { const o = new Option(t, v); o.selected = v === nilai; return o; })); };
    const thOpsi = A.tahun.map((y) => [String(y), String(y) + (y === A.TH ? ' (s.d. ' + BLN[A.M - 1] + ')' : '')]);
    const jenis3 = [['semua', 'Keluhan + gangguan'], ['Keluhan', 'Keluhan'], ['Gangguan', 'Gangguan']];
    const awal = {
      tren: { jenis: 'Keluhan', th: 'banding', opsiJenis: [['Keluhan', 'Keluhan'], ['Gangguan', 'Gangguan'], ['semua', 'Keluhan + gangguan']], opsiTh: [['banding', A.TL + ' vs ' + A.TH], ...thOpsi] },
      kat: { jenis: 'Gangguan', th: String(A.TH), opsiJenis: [['Gangguan', 'Gangguan'], ['Keluhan', 'Keluhan'], ['semua', 'Keluhan + gangguan']], opsiTh: thOpsi },
      kwh: { jenis: 'semua', th: String(A.TH), opsiJenis: jenis3, opsiTh: thOpsi },
      lap: { jenis: 'semua', th: String(A.TH), opsiJenis: jenis3, opsiTh: thOpsi },
    };
    Object.entries(awal).forEach(([k, o]) => {
      const lama = S.f[k] || {};
      if (lama.jenis && o.opsiJenis.some(([v]) => v === lama.jenis)) o.jenis = lama.jenis;
      if (lama.th && o.opsiTh.some(([v]) => v === lama.th)) o.th = lama.th;
      S.f[k] = { jenis: o.jenis, th: o.th };
      const sj = $('#kl-' + k + '-jenis'), st = $('#kl-' + k + '-th');
      if (!sj || !st) return;
      isi(sj, o.opsiJenis, o.jenis); isi(st, o.opsiTh, o.th);
      sj.onchange = () => { S.f[k].jenis = sj.value; GAMBAR[k](); };
      st.onchange = () => { S.f[k].th = st.value; GAMBAR[k](); };
    });
  }

  // ---------- sumber data ----------
  // 1) data/keluhan/ringkasan.enc : rekap tersimpan (laporan + realisasi penggantian & biaya per kontrak)
  // 2) spreadsheet REKAP DASHBOARD KELUHAN (config.keluhanRekapId): rekap laporan yang dihitung ulang otomatis oleh
  //    Apps Script setiap kali spreadsheet keluhan/gangguan diubah (tools/apps-script/rekap_keluhan.gs).
  //    Bila tersedia, bagian laporan memakai data ini sehingga isian baru langsung tampil.
  const LIVE = { aktif: false, diperbarui: '', dimuat: 0, galat: '' };
  // lencana status sumber data: lampu hijau berkedip = realtime, abu-abu = rekap tersimpan, merah = gagal
  function gambarLencana() {
    const el = $('#kl-live'); if (!el) return;
    const C = window.DASH_CONFIG || {}, jam = (t) => new Date(t).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    let cls = 'mati', teks = 'Data tersimpan', judul = 'Belum tersambung ke spreadsheet rekap';
    if (LIVE.aktif) { cls = 'hidup'; teks = 'Realtime · ' + jam(LIVE.diperbarui); judul = 'Laporan dibaca langsung dari spreadsheet; rekap terakhir diperbarui ' + jam(LIVE.diperbarui) + (GL.n ? '. Penggantian meter realtime dari ' + GL.n + ' kontrak.' : '.'); }
    else if (C.keluhanRekapId && LIVE.galat) { cls = 'galat'; teks = 'Gagal tersambung'; judul = 'Spreadsheet rekap gagal dibaca: ' + LIVE.galat + '. Menampilkan data tersimpan.'; }
    el.className = 'kl-live ' + cls; el.title = judul; el.setAttribute('aria-label', judul);
    el.replaceChildren(h('i', null), document.createTextNode(teks));
  }
  function teksSumber() {
    const C = window.DASH_CONFIG || {};
    const ganti = GL.n ? ' · penggantian meter realtime dari sheet ' + GL.n + ' kontrak' : '';
    if (LIVE.aktif) return 'laporan realtime dari spreadsheet (rekap diperbarui ' + new Date(LIVE.diperbarui).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ')' + ganti;
    if (!C.keluhanRekapId) return 'laporan dari rekap tersimpan (belum tersambung ke spreadsheet)' + ganti;
    return 'laporan dari rekap tersimpan · spreadsheet rekap gagal dibaca: ' + LIVE.galat + ganti;
  }
  async function bacaLive() {
    const C = window.DASH_CONFIG || {};
    if (!C.keluhanRekapId || !C.apiKey || /ISI_API_KEY/.test(C.apiKey)) return null;
    const ranges = ['info', 'bulanan', 'kategori', 'lapangan_bulanan', 'ringkasan', 'kwh_bulanan'];
    const url = 'https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(C.keluhanRekapId) + '/values:batchGet?' +
      ranges.map((r) => 'ranges=' + encodeURIComponent(r)).join('&') + '&valueRenderOption=UNFORMATTED_VALUE&key=' + encodeURIComponent(C.apiKey);
    const res = await fetch(url, { cache: 'no-store' });
    let j = {}; try { j = await res.json(); } catch (e) { /* kosong */ }
    if (!res.ok) throw new Error((j.error && j.error.message) || 'HTTP ' + res.status);
    const tab = (vr) => { const [hd, ...rs] = (vr && vr.values) || []; return (rs || []).map((r) => Object.fromEntries((hd || []).map((k, i) => [k, r[i] === '' || r[i] == null ? null : r[i]]))); };
    const [info, bulanan, kategori, lapangan_bulanan, ringkasan, kwh] = (j.valueRanges || []).map(tab);
    const I = Object.fromEntries((info || []).map((r) => [r.kunci, r.nilai]));
    if (!I.data_sampai || !bulanan || !bulanan.length) throw new Error('rekap masih kosong (jalankan pasang() di Apps Script)');
    return { data_sampai: String(I.data_sampai), diperbarui: String(I.diperbarui || ''), info: I, bulanan, kategori, lapangan_bulanan, ringkasan, kwh };
  }
  function gabung(base, L) {
    if (!L) return base;
    const kosong = (th, b) => ({ tahun: th, bulan: b, ganti_rusak: 0, ganti_tua: 0, periksa: 0, biaya_jasa_rp: 0, laporan_kwh_keluhan: 0, laporan_kwh_gangguan: 0 });
    const ganti = new Map(base.ganti_bulanan.map((r) => [r.tahun + '-' + r.bulan, { ...r, laporan_kwh_keluhan: 0, laporan_kwh_gangguan: 0 }]));
    L.kwh.forEach((r) => { const k = r.tahun + '-' + r.bulan; const g = ganti.get(k) || kosong(r.tahun, r.bulan); g.laporan_kwh_keluhan = r.laporan_kwh_keluhan || 0; g.laporan_kwh_gangguan = r.laporan_kwh_gangguan || 0; ganti.set(k, g); });
    return { ...base, data_sampai: L.data_sampai, bulanan: L.bulanan, kategori: L.kategori, lapangan_bulanan: L.lapangan_bulanan, ringkasan: L.ringkasan,
      ganti_bulanan: Array.from(ganti.values()).sort((a, b) => a.tahun - b.tahun || a.bulan - b.bulan) };
  }
  // Kontrak yang sheet-nya sedang terbaca dashboard menggantikan angka tersimpan kontrak itu (per bulan & per kontrak).
  const GL = { n: 0, sig: '' };
  function gabungGanti(d) {
    const g = dash.data('kl_ganti_live');
    if (g.status !== 'ok' || !Array.isArray(d.ganti_kontrak_bulanan)) return { d, n: 0 };
    const liveSpj = new Set(g.data.filter((r) => r.tipe === 'kontrak').map((r) => r.spj));
    if (!liveSpj.size) return { d, n: 0 };
    const tahunData = d.bulanan.map((r) => r.tahun), thMin = Math.min(...tahunData), thMax = Math.max(...tahunData);
    const tarif = (spj, tk, fasa) => {
      const f = fasa === '3P' ? 'tarif_3p' : 'tarif_1p', k = d.kontrak.find((x) => x.spj === spj);
      return (k && k[f]) || d3.median(d.kontrak.filter((x) => x.tahun_kontrak === tk && x[f] > 10000), (x) => x[f]) || d3.median(d.kontrak, (x) => x[f]) || 0;
    };
    const per = new Map(), add = (th, b, ru, tu, bi) => { const k = th + '-' + b, a = per.get(k) || { ru: 0, tu: 0, bi: 0 }; a.ru += ru; a.tu += tu; a.bi += bi; per.set(k, a); };
    d.ganti_kontrak_bulanan.filter((r) => !liveSpj.has(r.spj)).forEach((r) => add(r.tahun, r.bulan, r.ganti_rusak, r.ganti_tua, r.biaya_jasa_rp));
    const kon = new Map(Array.from(liveSpj, (spj) => [spj, { n: 0, rusak: 0, biaya: 0 }]));
    g.data.filter((r) => r.tipe === 'ganti').forEach((r) => {
      const t = tarif(r.spj, r.tahun_kontrak, r.fasa), K = kon.get(r.spj);
      K.n += r.jumlah; if (r.rusak) K.rusak += r.jumlah; K.biaya += t * r.jumlah;
      const m = /^(\d{4})-(\d{2})/.exec(r.bulan); if (!m || +m[1] < thMin || +m[1] > thMax) return;
      add(+m[1], +m[2], r.rusak ? r.jumlah : 0, r.rusak ? 0 : r.jumlah, t * r.jumlah);
    });
    const gb = new Map(d.ganti_bulanan.map((r) => [r.tahun + '-' + r.bulan, { ...r, ganti_rusak: 0, ganti_tua: 0, biaya_jasa_rp: 0 }]));
    per.forEach((a, k) => {
      const [th, b] = k.split('-').map(Number);
      const r = gb.get(k) || { tahun: th, bulan: b, periksa: 0, laporan_kwh_keluhan: 0, laporan_kwh_gangguan: 0 };
      r.ganti_rusak = a.ru; r.ganti_tua = a.tu; r.biaya_jasa_rp = Math.round(a.bi); gb.set(k, r);
    });
    const kontrak = d.kontrak.map((k) => { const K = kon.get(k.spj); return K ? { ...k, meter_diganti: K.n, karena_rusak: K.rusak, persen_rusak: K.n ? Math.round(1000 * K.rusak / K.n) / 10 : 0, biaya_jasa_rp: Math.round(K.biaya), realtime: true } : k; });
    return { d: { ...d, ganti_bulanan: Array.from(gb.values()).sort((a, b) => a.tahun - b.tahun || a.bulan - b.bulan), kontrak }, n: liveSpj.size };
  }
  function susun() {
    const G = gabungGanti(gabung(S.base, S.L));
    GL.n = G.n; S.d = G.d; S.a = hitung(S.d); pasangPilihan(); isiPilihanUnduh();
  }
  async function segarkan() {
    let L = null;
    try { L = await bacaLive(); LIVE.galat = ''; } catch (e) { LIVE.galat = e.message; console.warn('Rekap keluhan realtime:', e.message); }
    LIVE.dimuat = Date.now();
    const berubah = !!L !== LIVE.aktif || (L && L.diperbarui !== LIVE.diperbarui);
    LIVE.aktif = !!L; if (L) { LIVE.diperbarui = L.diperbarui; LIVE.info = L.info; }
    S.L = L;
    if (!berubah && S.d) return false;
    susun();
    return true;
  }

  // ---------- unduh data detail (per laporan; lewat layanan Apps Script dengan kata sandi) ----------
  const DL = { sibuk: false };
  const dlEl = (id) => $('#kl-dl-' + id);
  function isiPilihanUnduh() {
    const sj = dlEl('jenis'), st = dlEl('th'), sb = dlEl('bln'), sk = dlEl('kat');
    if (!sj || !S.d) return;
    const isi = (sel, opsi) => { const lama = sel.value; sel.replaceChildren(...opsi.map(([v, t]) => new Option(t, v))); if (opsi.some(([v]) => v === lama)) sel.value = lama; };
    isi(st, S.a.tahun.map((y) => [String(y), String(y)]));
    const th = Number(st.value), jenis = sj.value;
    const bln = Array.from(new Set(S.d.bulanan.filter((r) => r.tahun === th && cocokJenis(r, jenis)).map((r) => r.bulan))).sort((a, b) => a - b);
    isi(sb, [['', 'Semua bulan']].concat(bln.map((b) => [String(b), BLN_PANJANG[b - 1]])));
    const kat = d3.rollups(S.d.kategori.filter((r) => r.tahun === th && cocokJenis(r, jenis)), (v) => sum(v, 'laporan'), (r) => r.kategori).sort((a, b) => b[1] - a[1]);
    isi(sk, [['semua', 'Semua kategori · ' + f0(sum(kat, (k) => k[1]))]].concat(kat.map(([k, n]) => [k, k + ' · ' + f0(n)])));
  }
  const infoDl = (t) => { const el = dlEl('info'); if (el) el.textContent = t; };
  async function mintaDetail(aksi) {
    const url = LIVE.info && LIVE.info.detail_url;
    if (url && /\/dev\/?$/.test(url)) throw new Error('Alamat layanan unduh masih versi uji (/dev). Di Apps Script: salin Web app URL (berakhiran /exec) dari Deploy → Manage deployments, simpan di Script properties sebagai DETAIL_URL, lalu jalankan pasang sekali lagi.');
    if (!url || !/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) throw new Error('Layanan unduh belum aktif. Deploy web app di Apps Script rekap dan isi Script properties DETAIL_URL (lihat README), lalu jalankan pasang sekali lagi.');
    const sandi = dlEl('sandi').value;
    if (!sandi) { dlEl('sandi').focus(); throw new Error('Masukkan kata sandi data detail.'); }
    const q = { aksi, sandi, jenis: dlEl('jenis').value, tahun: Number(dlEl('th').value) || '', bulan: Number(dlEl('bln').value) || '', kategori: dlEl('kat').value, batal: dlEl('batal').checked };
    let res;
    try { res = await fetch(url, { method: 'POST', body: JSON.stringify(q) }); }          // text/plain: tanpa preflight
    catch (e) { throw new Error('Layanan unduh tidak bisa dihubungi. Pastikan web app di-deploy dengan "Who has access: Anyone" dan alamatnya berakhiran /exec.'); }
    let j; try { j = await res.json(); } catch (e) { throw new Error('Layanan unduh tidak memberi jawaban yang benar (HTTP ' + res.status + '). Pastikan web app di-deploy dengan akses "Anyone".'); }
    if (!j.ok) throw new Error(j.pesan || 'Gagal mengambil data.');
    return j;
  }
  const ketPilihan = () => {
    const kat = dlEl('kat').value, b = dlEl('bln').value;
    return [JENIS_NAMA[dlEl('jenis').value], (b ? BLN_PANJANG[b - 1] + ' ' : '') + dlEl('th').value, kat === 'semua' ? 'semua kategori' : kat].join(' · ') + (dlEl('batal').checked ? ' · termasuk batal' : '');
  };
  async function jalankanDl(fn) {
    if (DL.sibuk) return;
    DL.sibuk = true; document.querySelectorAll('#kl-unduh button').forEach((x) => { x.disabled = true; });
    infoDl('Mengambil data langsung dari spreadsheet… (bisa 20–40 detik)');
    try { await fn(); } catch (e) { infoDl(e.message); } finally { DL.sibuk = false; document.querySelectorAll('#kl-unduh button').forEach((x) => { x.disabled = false; }); }
  }
  const jamKini = () => new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  const stempel = () => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '-' + z(d.getHours()) + z(d.getMinutes()); };
  const namaFileDl = (ext) => ['Laporan', dlEl('jenis').value === 'semua' ? 'Keluhan-Gangguan' : dlEl('jenis').value, dlEl('th').value + (dlEl('bln').value ? '-' + String(dlEl('bln').value).padStart(2, '0') : ''),
    dlEl('kat').value === 'semua' ? 'semua-kategori' : dlEl('kat').value, 'diunduh-' + stempel()].join('_').replace(/[^A-Za-z0-9_-]+/g, '-') + '.' + ext;
  const simpanBlob = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); };
  async function unduhDl(fmt) {
    const j = await mintaDetail('data');
    if (!j.jumlah) { infoDl('Tidak ada laporan untuk pilihan ini (' + ketPilihan() + ').'); return; }
    if (fmt === 'csv') {
      const esc = (v) => { const t = String(v ?? ''); return /[",\n;]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
      const csv = [j.kolom].concat(j.baris).map((r) => r.map(esc).join(',')).join('\r\n');
      simpanBlob(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }), namaFileDl('csv'));
    } else {
      if (!window.XLSX) { infoDl('Menyiapkan Excel…'); await new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; sc.onload = ok; sc.onerror = () => no(new Error('Gagal memuat pustaka Excel')); document.head.append(sc); }); }
      const ws = XLSX.utils.aoa_to_sheet([j.kolom].concat(j.baris));
      ws['!cols'] = j.kolom.map((k) => ({ wch: /PERMASALAHAN|KETERANGAN PELAPOR/.test(k) ? 60 : /ALAMAT/.test(k) ? 30 : Math.max(10, Math.min(24, k.length + 2)) }));
      ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: j.baris.length, c: j.kolom.length - 1 } }) };
      ws['!freeze'] = { xSplit: 0, ySplit: 1 };
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Detail');
      const ket = XLSX.utils.aoa_to_sheet([['Keterangan unduhan'], [], ['Diunduh', new Date().toLocaleString('id-ID')], ['Pilihan', ketPilihan()], ['Jumlah baris', j.jumlah],
        ['Sumber', 'Spreadsheet LAPORAN KELUHAN DAN GANGGUAN MEDIA (dibaca langsung saat diunduh)'], ['Kategori', 'Dikelompokkan otomatis dari teks permasalahan/keterangan pelapor (perkiraan)'], ['Perhatian', 'Berisi data pelanggan. Jangan disebarkan di luar keperluan dinas.']]);
      ket['!cols'] = [{ wch: 14 }, { wch: 90 }];
      XLSX.utils.book_append_sheet(wb, ket, 'Keterangan');
      simpanBlob(new Blob([XLSX.write(wb, { bookType: 'xlsx', type: 'array' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), namaFileDl('xlsx'));
    }
    infoDl(f0(j.jumlah) + ' baris diunduh (' + ketPilihan() + ') · data spreadsheet pukul ' + jamKini());
  }
  (() => {
    ['jenis', 'th'].forEach((k) => dlEl(k)?.addEventListener('change', () => { isiPilihanUnduh(); infoDl('Tekan "Buka & hitung baris" untuk melihat jumlah baris.'); }));
    ['bln', 'kat', 'batal'].forEach((k) => dlEl(k)?.addEventListener('change', () => infoDl('Tekan "Buka & hitung baris" untuk melihat jumlah baris.')));
    dlEl('hitung')?.addEventListener('click', () => jalankanDl(async () => { const j = await mintaDetail('hitung'); infoDl(f0(j.jumlah) + ' baris siap diunduh (' + ketPilihan() + ') · data spreadsheet pukul ' + jamKini()); }));
    document.querySelectorAll('#kl-unduh button[data-kl-fmt]').forEach((b) => b.addEventListener('click', () => jalankanDl(() => unduhDl(b.dataset.klFmt))));
    dlEl('sandi')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') dlEl('hitung').click(); });
  })();

  let tunda; window.addEventListener('resize', () => { clearTimeout(tunda); tunda = setTimeout(() => { const w = $('#keluhan')?.clientWidth || 0; if (w !== S.lebar) { S.lebar = w; gambarSemua(); } }, 150); });

  // ---------- muat data ----------
  (async () => {
    try {
      if (!window.DASH_BUKA) throw new Error('Dashboard belum terbuka');
      S.base = await window.DASH_BUKA('data/keluhan/ringkasan.enc?v=' + (window.KELUHAN_VERSI || '1'));
      await segarkan();
      document.querySelectorAll('#keluhan .kl-wait').forEach((e) => e.classList.remove('kl-wait'));
      gambarSemua();
      // cek ulang spreadsheet rekap: berkala (ikut interval muat ulang dashboard) dan saat tab dibuka
      const C = window.DASH_CONFIG || {};
      const cek = async () => { if (await segarkan()) gambarSemua(); else if (!$('#keluhan')?.hidden) gambarAtas(); };
      // sheet kontraktor dimuat ulang oleh dashboard (awal & berkala): susun ulang bagian penggantian
      dash.onData(() => {
        const g = dash.data('kl_ganti_live'), sig = g.status + ':' + d3.sum(g.data || [], (r) => r.jumlah || 0) + ':' + (g.data || []).length;
        if (!S.base || sig === GL.sig) return;
        GL.sig = sig; susun(); gambarSemua();
      });
      setInterval(() => { if (!document.hidden) cek(); }, Math.max(1, C.refreshMinutes || 10) * 60000);
      window.KELUHAN_GAMBAR = () => { requestAnimationFrame(gambarSemua); if (Date.now() - LIVE.dimuat > 60000) cek(); };
    } catch (e) {
      const b = $('#kl-err'); b.hidden = false;
      const belum = /HTTP 404/.test(e.message);
      b.replaceChildren(h('p', null, belum ? 'Data analisis keluhan belum diunggah.' : 'Data analisis keluhan belum bisa dibuka.'),
        h('p', null, belum ? 'Buat file ringkasan.enc lewat halaman Atur kata sandi (bagian 5), lalu unggah ke folder data/keluhan di GitHub.' : e.message));
      $('#kl-take').textContent = '';
    }
  })();
})();
