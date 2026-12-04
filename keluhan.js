// Tab "Analisis Keluhan & Gangguan": laporan pelanggan dari EIS (keluhan & gangguan media)
// disandingkan dengan realisasi penggantian kWh meter dari spreadsheet kontrak.
// Data rekap disimpan terenkripsi di data/keluhan/ringkasan.enc (dibuat tools/olah_keluhan.py),
// dibuka dengan kunci data yang sama seperti data DIL setelah kata sandi dimasukkan.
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
  const COL = { lap: 'var(--c1)', adm: 'var(--c2)', na: 'var(--cds-chart-muted)', y25: 'var(--c5)', y26: 'var(--c1)', line: 'var(--c3)' };
  const warnaKel = (k) => (k === 'Pekerjaan lapangan' ? COL.lap : k === 'Layanan & administrasi' ? COL.adm : COL.na);

  const S = { d: null, galat: '', tren: 'keluhan', kat: '2026|Gangguan', terakhirLebar: 0 };

  // ---------- tooltip (gaya sama dengan grafik lain) ----------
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
  const svgDi = (el, W, H, label) => d3.select(el).append('svg').attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', label);
  const sumbuY = (svg, y, m, W) => svg.append('g').attr('class', 'kl-ax').attr('transform', `translate(${m.l},0)`)
    .call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat(f0)).call((g) => g.select('.domain').remove());
  const sumbuX = (svg, x, m, H, vals) => svg.append('g').attr('class', 'kl-ax x').attr('transform', `translate(0,${H - m.b})`)
    .call(d3.axisBottom(x).tickValues(vals).tickSize(0).tickPadding(8)).call((g) => g.select('.domain').remove());

  // ---------- angka turunan ----------
  function hitung(d) {
    const akhir = new Date(d.data_sampai + 'T00:00:00');
    let M = akhir.getMonth() + 1;                          // bulan terakhir yang datanya lengkap
    if (akhir.getDate() < new Date(akhir.getFullYear(), M, 0).getDate()) M -= 1;
    const TH = akhir.getFullYear(), TL = TH - 1;
    const b = (th, jenis) => d.bulanan.filter((r) => r.tahun === th && r.jenis === jenis && r.bulan <= M);
    const rk = (th, jenis) => d.ringkasan.find((r) => r.tahun === th && r.jenis === jenis) || {};
    const k25 = sum(b(TL, 'Keluhan'), 'valid'), k26 = sum(b(TH, 'Keluhan'), 'valid'), g26 = sum(b(TH, 'Gangguan'), 'valid');
    const lap26 = sum(b(TH, 'Keluhan'), 'lapangan') + sum(b(TH, 'Gangguan'), 'lapangan');
    // kWh meter: bulan-bulan awal vs 2 bulan terakhir
    const gb = d.ganti_bulanan.filter((r) => r.tahun === TH && r.bulan <= M).sort((a, c) => a.bulan - c.bulan);
    const lapK = (r) => r.laporan_kwh_keluhan + r.laporan_kwh_gangguan, gnt = (r) => r.ganti_rusak + r.ganti_tua;
    const awal = gb.filter((r) => r.bulan <= M - 2), baru = gb.filter((r) => r.bulan > M - 2);
    const rata = (a, f) => (a.length ? sum(a, f) / a.length : 0);
    let kum = 0; const kumulatif = gb.map((r) => (kum += gnt(r)));
    const xs = [], ys = []; gb.forEach((r, i) => { if (i >= 2) { xs.push(kumulatif[i - 2]); ys.push(lapK(r)); } });
    const korelasi = (() => { if (xs.length < 4) return null; const mx = d3.mean(xs), my = d3.mean(ys); const c = d3.sum(xs, (x, i) => (x - mx) * (ys[i] - my)); return c / Math.sqrt(d3.sum(xs, (x) => (x - mx) ** 2) * d3.sum(ys, (y) => (y - my) ** 2)); })();
    const lb = d.lapangan_bulanan.filter((r) => r.tahun === TH && r.bulan <= M);
    const rataKat = (kat, a0, a1) => sum(lb.filter((r) => r.kategori === kat && r.bulan >= a0 && r.bulan <= a1), 'laporan') / Math.max(1, a1 - a0 + 1);
    const topLap = d3.rollups(d.kategori.filter((r) => r.tahun === TH && r.kelompok === 'Pekerjaan lapangan' && r.kategori !== 'Padam (tanpa rincian)'), (v) => sum(v, 'laporan'), (r) => r.kategori).sort((a, c) => c[1] - a[1]);
    const gantiTL = d.ganti_bulanan.filter((r) => r.tahun === TL);
    return {
      TH, TL, M, k25, k26, g26, lap26,
      chg: k25 ? (100 * (k26 - k25)) / k25 : 0,
      pctLap: (100 * lap26) / Math.max(1, k26 + g26),
      rk, gb, lapK, gnt, korelasi,
      kwhAwal: rata(awal, lapK), kwhBaru: rata(baru, lapK),
      p1Awal: rataKat('Padam 1 pelanggan', 1, M - 2), p1Baru: rataKat('Padam 1 pelanggan', M - 1, M),
      ganti: sum(gb, gnt), rusak: sum(gb, 'ganti_rusak'), biaya: sum(gb, 'biaya_jasa_rp'), lapKwh: sum(gb, lapK),
      gantiTL: sum(gantiTL, gnt), biayaTL: sum(gantiTL, 'biaya_jasa_rp'),
      puncak: gb.length ? gb.reduce((a, r) => (gnt(r) > gnt(a) ? r : a), gb[0]) : null,
      topLap,
      periodeAwal: M - 2 >= 1 ? BLN[0] + '–' + BLN[M - 3] : '', periodeBaru: BLN[M - 2] + '–' + BLN[M - 1],
      rentang: 'Jan–' + BLN[M - 1],
    };
  }

  // ---------- ringkasan atas ----------
  function gambarAtas() {
    const d = S.d, A = S.a;
    $('#kl-periode').textContent = 'Data keluhan s.d. ' + new Date(d.data_sampai + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) +
      ' · perbandingan memakai bulan lengkap ' + A.rentang + ' · laporan batal tidak dihitung';
    const take = $('#kl-take'); take.replaceChildren();
    const b = (t) => h('b', null, t);
    take.append('Sepanjang ' + A.rentang + ' ' + A.TH + ', keluhan pelanggan ', b((A.chg < 0 ? 'turun ' : 'naik ') + pct(Math.abs(A.chg))),
      ' dibanding periode yang sama ' + A.TL + '. ', b(pct(A.pctLap)), ' laporan keluhan + gangguan membutuhkan petugas turun ke lapangan, terbanyak untuk ',
      b((A.topLap[0] || ['—'])[0]), ' dan ', b((A.topLap[1] || ['—'])[0]), '.');
    const kpi = (id, val, sub, cls) => { const el = $('#' + id); if (!el) return; el.querySelector('.val').textContent = val; const s = el.querySelector('.sub'); s.replaceChildren(); if (Array.isArray(sub)) s.append(...sub); else s.textContent = sub; if (cls) s.className = 'sub ' + cls; };
    const arah = h('span', A.chg < 0 ? 'ok' : 'bad', (A.chg < 0 ? '▼ ' : '▲ ') + pct(Math.abs(A.chg)));
    kpi('kl-k-kel', f0(A.k26), [arah, ' dibanding ' + f0(A.k25) + ' (' + A.rentang + ' ' + A.TL + ')']);
    kpi('kl-k-ggn', f0(A.g26), 'rata-rata ' + f0(A.g26 / A.M) + ' per bulan');
    kpi('kl-k-lap', pct(A.pctLap), f0(A.lap26) + ' laporan: kWh meter, MCB, kabel, tiang, padam');
    kpi('kl-k-pulih', menit(A.rk(A.TH, 'Gangguan').median_pulih_jam || 0) + ' mnt', 'separuh gangguan pulih lebih cepat dari ini · keluhan: ' + menit(A.rk(A.TH, 'Keluhan').median_pulih_jam || 0) + ' mnt');
    $('#kl-tren-y').textContent = String(A.TH); $('#kl-kwh-y').textContent = String(A.TH); $('#kl-lap-y').textContent = String(A.TH);
  }

  // ---------- 1. tren laporan ----------
  function gambarTren() {
    const el = $('#kl-tren'), A = S.a, d = S.d;
    el.replaceChildren();
    const W = el.clientWidth; if (!W) return;
    const H = 300, m = { t: 22, r: 12, b: 28, l: 48 };
    const t = tip(el);
    const xsLabel = (W < 560 ? BLN.filter((_, i) => i % 2 === 0) : BLN);
    if (S.tren === 'keluhan') {
      legenda($('#kl-tren-leg'), [[COL.y25, String(A.TL)], [COL.y26, String(A.TH)]]);
      $('#kl-tren-cap').textContent = 'Jumlah keluhan sah per bulan. ' + BLN_PANJANG[A.M] + ' ' + A.TH + ' belum ditampilkan karena datanya belum lengkap.';
      const ser = [A.TL, A.TH].map((th) => ({ th, c: th === A.TL ? COL.y25 : COL.y26, pts: d.bulanan.filter((r) => r.jenis === 'Keluhan' && r.tahun === th && (th === A.TL || r.bulan <= A.M)).sort((a, b) => a.bulan - b.bulan) }));
      const x = d3.scalePoint(BLN, [m.l, W - m.r]).padding(0.4);
      const y = d3.scaleLinear([0, d3.max(ser.flatMap((s) => s.pts), (r) => r.valid) * 1.12], [H - m.b, m.t]).nice();
      const svg = svgDi(el, W, H, 'Grafik garis jumlah keluhan per bulan ' + A.TL + ' dan ' + A.TH);
      sumbuY(svg, y, m, W); sumbuX(svg, x, m, H, xsLabel);
      ser.forEach((s) => {
        svg.append('path').attr('d', d3.line().x((r) => x(BLN[r.bulan - 1])).y((r) => y(r.valid))(s.pts)).attr('fill', 'none').style('stroke', s.c).attr('stroke-width', 3);
        svg.append('g').selectAll('circle').data(s.pts).join('circle').attr('cx', (r) => x(BLN[r.bulan - 1])).attr('cy', (r) => y(r.valid)).attr('r', 4).style('fill', s.c).style('stroke', 'var(--color-panel)').attr('stroke-width', 2);
      });
      // angka bulan terakhir tiap tahun: yang lebih tinggi di atas titik, yang lebih rendah di bawah agar tidak bertumpuk
      const ujung = ser.map((s) => s.pts[s.pts.length - 1]).filter(Boolean);
      const maxV = d3.max(ujung, (r) => r.valid);
      ujung.forEach((r) => svg.append('text').attr('class', 'strong').attr('x', x(BLN[r.bulan - 1])).attr('y', y(r.valid) + (r.valid === maxV ? -10 : 18)).attr('text-anchor', 'middle').text(f0(r.valid)));
      svg.append('g').selectAll('rect').data(BLN).join('rect').attr('x', (b) => x(b) - x.step() / 2).attr('width', x.step()).attr('y', m.t).attr('height', H - m.t - m.b).attr('fill', 'transparent')
        .on('pointermove', (ev, b) => { const i = BLN.indexOf(b) + 1; const v = (th) => { const r = d.bulanan.find((r) => r.jenis === 'Keluhan' && r.tahun === th && r.bulan === i && (th === A.TL || i <= A.M)); return r ? f0(r.valid) : 'belum lengkap'; }; t.show(ev, BLN_PANJANG[i - 1], [[COL.y25, String(A.TL), v(A.TL)], [COL.y26, String(A.TH), v(A.TH)]]); })
        .on('pointerleave', () => t.hide());
      const q1 = sum(d.bulanan.filter((r) => r.jenis === 'Keluhan' && r.tahun === A.TL && r.bulan <= 3), 'valid') / 3;
      const sisa = sum(d.bulanan.filter((r) => r.jenis === 'Keluhan' && r.tahun === A.TL && r.bulan > 3), 'valid') / 9;
      $('#kl-tren-arti').textContent = 'Artinya: keluhan ' + A.TH + ' konsisten lebih rendah. Lonjakan Jan–Mar ' + A.TL + ' (rata-rata ' + f0(q1) + ' per bulan, dibanding ' + f0(sisa) + ' di bulan lain) sebagian besar berisi pertanyaan promo, undian dan tambah daya, bukan kerusakan.';
    } else {
      legenda($('#kl-tren-leg'), [[COL.lap, 'Perlu pekerjaan lapangan'], [COL.na, 'Lainnya (tanpa keterangan, info, administrasi)']]);
      $('#kl-tren-cap').textContent = 'Jumlah gangguan sah per bulan ' + A.TH + '. Data gangguan ' + A.TL + ' hanya tersedia untuk Desember, jadi belum bisa dibandingkan antartahun.';
      const rows = d.bulanan.filter((r) => r.jenis === 'Gangguan' && r.tahun === A.TH && r.bulan <= A.M).sort((a, b) => a.bulan - b.bulan);
      const x = d3.scaleBand(rows.map((r) => BLN[r.bulan - 1]), [m.l, W - m.r]).padding(0.25);
      const y = d3.scaleLinear([0, d3.max(rows, (r) => r.valid) * 1.12], [H - m.b, m.t]).nice();
      const svg = svgDi(el, W, H, 'Grafik batang gangguan per bulan ' + A.TH);
      sumbuY(svg, y, m, W); sumbuX(svg, x, m, H, rows.map((r) => BLN[r.bulan - 1]).filter((_, i) => W >= 560 || i % 2 === 0));
      const g = svg.append('g').selectAll('g').data(rows).join('g');
      g.append('rect').attr('x', (r) => x(BLN[r.bulan - 1])).attr('width', x.bandwidth()).attr('y', (r) => y(r.lapangan)).attr('height', (r) => y(0) - y(r.lapangan)).attr('rx', 2).style('fill', COL.lap);
      g.append('rect').attr('x', (r) => x(BLN[r.bulan - 1])).attr('width', x.bandwidth()).attr('y', (r) => y(r.valid)).attr('height', (r) => y(r.lapangan) - y(r.valid)).attr('rx', 2).style('fill', COL.na);
      if (x.bandwidth() >= 30) g.append('text').attr('class', 'strong').attr('x', (r) => x(BLN[r.bulan - 1]) + x.bandwidth() / 2).attr('y', (r) => y(r.valid) - 6).attr('text-anchor', 'middle').text((r) => f0(r.valid));
      g.append('rect').attr('x', (r) => x(BLN[r.bulan - 1])).attr('width', x.bandwidth()).attr('y', m.t).attr('height', H - m.t - m.b).attr('fill', 'transparent')
        .on('pointermove', (ev, r) => t.show(ev, BLN_PANJANG[r.bulan - 1] + ' ' + A.TH, [[null, 'Total', f0(r.valid)], [COL.lap, 'Perlu lapangan', f0(r.lapangan)], [COL.na, 'Lainnya', f0(r.valid - r.lapangan)]]))
        .on('pointerleave', () => t.hide());
      const top = rows.reduce((a, r) => (r.valid > a.valid ? r : a), rows[0]);
      $('#kl-tren-arti').textContent = 'Artinya: rata-rata ' + f0(A.g26 / A.M) + ' gangguan per bulan, tertinggi di ' + BLN_PANJANG[top.bulan - 1] + ' (' + f0(top.valid) + '). Sebagian besar gangguan memerlukan petugas datang ke lokasi.';
    }
  }

  // ---------- 2. masalah terbanyak ----------
  function gambarKategori() {
    const [th, jenis] = S.kat.split('|');
    const rows = S.d.kategori.filter((r) => String(r.tahun) === th && r.jenis === jenis).sort((a, b) => b.laporan - a.laporan);
    const el = $('#kl-kat'); el.replaceChildren();
    const max = d3.max(rows, (r) => r.laporan) || 1;
    rows.forEach((r) => {
      const it = h('div', 'kl-hb'); it.setAttribute('role', 'listitem');
      const top = h('div', 'kl-hb-top');
      top.append(h('span', 'n', r.kategori), h('span', 'v', f0(r.laporan) + ' · ' + pct(r.persen)));
      const tr = h('div', 'kl-hb-tr'); const fl = h('i'); fl.style.width = (100 * r.laporan) / max + '%'; fl.style.background = warnaKel(r.kelompok); tr.append(fl);
      it.append(top, tr); el.append(it);
    });
    const lap = sum(rows.filter((r) => r.kelompok === 'Pekerjaan lapangan'), 'persen');
    const t1 = rows[0];
    $('#kl-kat-arti').textContent = 'Artinya: ' + (t1 ? t1.kategori + ' adalah masalah terbanyak (' + pct(t1.persen) + '). ' : '') + 'Sekitar ' + pct(lap) + ' laporan ' + jenis.toLowerCase() + ' ini menimbulkan biaya lapangan (petugas dan/atau material).' + (th === String(S.a.TL) && jenis === 'Gangguan' ? ' Data ini hanya Desember ' + th + '.' : '');
    const tb = $('#kl-kat-tbl'); tb.replaceChildren();
    rows.forEach((r) => {
      const tr = h('tr');
      [[r.kategori, 'l'], [r.kelompok, 'l'], [f0(r.laporan)], [pct(r.persen)], [r.median_pulih_jam == null ? '—' : menit(r.median_pulih_jam)]].forEach(([v, c]) => tr.append(h('td', c || '', v)));
      tb.append(tr);
    });
  }

  // ---------- 3. kWh meter vs penggantian ----------
  function gambarKwh() {
    const A = S.a, el = $('#kl-kwh');
    const stat = (id, val, sub) => { const e = $('#' + id); if (!e) return; e.querySelector('.n').textContent = val; e.querySelector('small').textContent = sub; };
    stat('kl-s-ganti', f0(A.ganti), 'meter diganti ' + A.rentang + ' ' + A.TH + ' (' + A.TL + ': ' + f0(A.gantiTL) + ')');
    stat('kl-s-biaya', juta(A.biaya), 'biaya jasa ' + A.TH + ', belum PPN (' + A.TL + ': ' + juta(A.biayaTL) + ')');
    stat('kl-s-rusak', pct((100 * A.rusak) / Math.max(1, A.ganti)), 'diganti karena rusak; sisanya program meter tua');
    stat('kl-s-r', A.korelasi == null ? '—' : f2(A.korelasi).replace('-', '−'), A.korelasi != null && A.korelasi <= -0.5 ? 'kuat: makin banyak meter diganti, laporan makin turun (jeda 2 bulan)' : 'hubungan lemah');
    legenda($('#kl-kwh-leg'), [[COL.lap, 'Diganti karena rusak'], ['var(--kl-tua)', 'Diganti karena meter tua'], [COL.line, 'Laporan kWh meter bermasalah', true]]);
    el.replaceChildren();
    const W = el.clientWidth; if (!W) return;
    const H = 320, m = { t: 22, r: 12, b: 28, l: 52 };
    const rows = A.gb;
    const x = d3.scaleBand(rows.map((r) => BLN[r.bulan - 1]), [m.l, W - m.r]).padding(0.25);
    const y = d3.scaleLinear([0, d3.max(rows, (r) => Math.max(A.gnt(r), A.lapK(r))) * 1.12], [H - m.b, m.t]).nice();
    const svg = svgDi(el, W, H, 'Grafik batang meter diganti per bulan dengan garis laporan kWh meter bermasalah, ' + A.TH);
    sumbuY(svg, y, m, W); sumbuX(svg, x, m, H, rows.map((r) => BLN[r.bulan - 1]).filter((_, i) => W >= 560 || i % 2 === 0));
    const g = svg.append('g').selectAll('g').data(rows).join('g');
    g.append('rect').attr('x', (r) => x(BLN[r.bulan - 1])).attr('width', x.bandwidth()).attr('y', (r) => y(r.ganti_rusak)).attr('height', (r) => y(0) - y(r.ganti_rusak)).attr('rx', 2).style('fill', COL.lap);
    g.append('rect').attr('x', (r) => x(BLN[r.bulan - 1])).attr('width', x.bandwidth()).attr('y', (r) => y(A.gnt(r))).attr('height', (r) => y(r.ganti_rusak) - y(A.gnt(r))).attr('rx', 2).style('fill', 'var(--kl-tua)');
    const cx = (r) => x(BLN[r.bulan - 1]) + x.bandwidth() / 2;
    svg.append('path').attr('d', d3.line().x(cx).y((r) => y(A.lapK(r)))(rows)).attr('fill', 'none').style('stroke', COL.line).attr('stroke-width', 3);
    svg.append('g').selectAll('circle').data(rows).join('circle').attr('cx', cx).attr('cy', (r) => y(A.lapK(r))).attr('r', 4).style('fill', COL.line).style('stroke', 'var(--color-panel)').attr('stroke-width', 2);
    const t = tip(el);
    g.append('rect').attr('x', (r) => x(BLN[r.bulan - 1])).attr('width', x.bandwidth()).attr('y', m.t).attr('height', H - m.t - m.b).attr('fill', 'transparent')
      .on('pointermove', (ev, r) => t.show(ev, BLN_PANJANG[r.bulan - 1] + ' ' + A.TH, [[COL.line, 'Laporan kWh meter', f0(A.lapK(r))], [COL.lap, 'Diganti karena rusak', f0(r.ganti_rusak)], ['var(--kl-tua)', 'Diganti karena meter tua', f0(r.ganti_tua)], [null, 'Biaya jasa', 'Rp ' + f0(r.biaya_jasa_rp)]]))
      .on('pointerleave', () => t.hide());
    $('#kl-kwh-arti').textContent = 'Artinya: penggantian memuncak di ' + (A.puncak ? BLN_PANJANG[A.puncak.bulan - 1] : '—') + ' (' + f0(A.puncak ? A.gnt(A.puncak) : 0) + ' meter). Laporan kWh meter bertahan tinggi selama penggantian berjalan, lalu turun dari rata-rata ' + f0(A.kwhAwal) + ' per bulan (' + A.periodeAwal + ') menjadi ' + f0(A.kwhBaru) + ' (' + A.periodeBaru + '). Dampak penggantian baru terasa sekitar 2–3 bulan kemudian.';
    const tb = $('#kl-kon-tbl'); tb.replaceChildren();
    S.d.kontrak.forEach((r) => {
      const tr = h('tr');
      [[r.kontrak, 'l'], [f0(r.meter_diganti)], [pct(r.persen_rusak)], ['Rp ' + f0(r.biaya_jasa_rp)]].forEach(([v, c]) => tr.append(h('td', c || '', v)));
      tb.append(tr);
    });
  }

  // ---------- 4. tren masalah berbiaya lapangan ----------
  function gambarLapangan() {
    const A = S.a, el = $('#kl-lap'); el.replaceChildren();
    const KAT = ['kWh meter bermasalah', 'Padam 1 pelanggan', 'Padam meluas', 'Kabel, tiang & pohon', 'MCB / pembatas daya', 'Tegangan tidak normal'];
    const bulan = d3.range(1, A.M + 1).map((i) => BLN[i - 1]);
    const boxes = KAT.map((k) => { const b = h('div', 'kl-sm'); const pts = bulan.map((nm, i) => { const r = S.d.lapangan_bulanan.find((x) => x.tahun === A.TH && x.bulan === i + 1 && x.kategori === k); return { nm, i: i + 1, v: r ? r.laporan : 0 }; }); const awal = d3.mean(pts.slice(0, -2), (p) => p.v) || 0, akhir = d3.mean(pts.slice(-2), (p) => p.v) || 0; const ch = awal ? (100 * (akhir - awal)) / awal : 0; const top = h('div', 'kl-sm-top'); top.append(h('b', null, k), h('span', Math.abs(ch) < 10 ? 'kl-tag' : ch < 0 ? 'kl-tag ok' : 'kl-tag bad', Math.abs(ch) < 10 ? 'stabil' : (ch < 0 ? '▼ ' : '▲ ') + f0(Math.abs(ch)) + '%')); b.append(top); el.append(b); return { b, k, pts }; });
    boxes.forEach(({ b, k, pts }) => {
      const W = b.clientWidth; if (!W) return;
      const H = 120, m = { t: 18, r: 22, b: 18, l: 22 };
      const x = d3.scalePoint(bulan, [m.l, W - m.r]);
      const y = d3.scaleLinear([0, (d3.max(pts, (p) => p.v) || 1) * 1.2], [H - m.b, m.t]);
      const svg = svgDi(b, W, H, 'Tren bulanan ' + k + ' ' + A.TH);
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
        .on('pointermove', (ev, p) => t.show(ev, BLN_PANJANG[p.i - 1] + ' ' + A.TH, [[COL.lap, k, f0(p.v) + ' laporan']])).on('pointerleave', () => t.hide());
    });
  }

  // ---------- 5. kesimpulan ----------
  function gambarKesimpulan() {
    const A = S.a, ul = $('#kl-simpul'); ul.replaceChildren();
    const rk = A.rk;
    const poin = [
      [A.chg < 0 ? 'ok' : 'bad', 'Keluhan ' + (A.chg < 0 ? 'turun' : 'naik') + ' ' + pct(Math.abs(A.chg)) + '.', 'Dari ' + f0(A.k25) + ' menjadi ' + f0(A.k26) + ' keluhan (' + A.rentang + '). Waktu pemulihan keluhan juga membaik: median ' + menit(rk(A.TL, 'Keluhan').median_pulih_jam || 0) + ' → ' + menit(rk(A.TH, 'Keluhan').median_pulih_jam || 0) + ' menit.'],
      [A.korelasi != null && A.korelasi <= -0.5 ? 'ok' : 'warn', 'Belanja penggantian kWh meter sejalan dengan laporan, dengan jeda 2–3 bulan.', f0(A.ganti) + ' meter diganti (' + juta(A.biaya) + ' jasa). Laporan kWh meter turun dari ' + f0(A.kwhAwal) + ' ke ' + f0(A.kwhBaru) + ' per bulan. Pola ini konsisten dengan dampak penggantian, tetapi datanya baru ' + A.M + ' bulan sehingga belum bisa disebut bukti sebab-akibat.'],
      ['warn', 'Sebagian besar penggantian bersifat pencegahan.', 'Hanya ' + pct((100 * A.rusak) / Math.max(1, A.ganti)) + ' meter diganti karena rusak; sisanya program meter tua. Saran: tetap prioritaskan meter rusak yang dilaporkan pelanggan karena paling cepat menurunkan keluhan.'],
      [A.p1Baru > A.p1Awal * 1.3 ? 'warn' : 'ok', '"Padam 1 pelanggan" ' + (A.p1Baru > A.p1Awal ? 'naik' : 'turun') + ' di ' + A.periodeBaru + '.', 'Rata-rata ' + f0(A.p1Baru) + ' per bulan, dari ' + f0(A.p1Awal) + ' di ' + A.periodeAwal + '. Teksnya seragam ("Tetangga tidak turut padam"), kemungkinan ada perubahan pilihan di formulir lapor. Sebagian laporan kWh meter mungkin hanya berpindah ke kategori ini, jadi perlu dicek.'],
      [(rk(A.TH, 'Keluhan').persen_batal || 0) > 10 ? 'warn' : 'ok', 'Keluhan berstatus batal ' + pct(rk(A.TH, 'Keluhan').persen_batal || 0) + '.', 'Tahun ' + A.TL + ' hanya ' + pct(rk(A.TL, 'Keluhan').persen_batal || 0) + '. Perlu dicek apakah ini laporan ganda; bila ya, ada beban kerja yang tidak tercatat sebagai penyelesaian.'],
      ['info', 'Pos biaya lain belum dibandingkan.', 'Kabel/tiang/pohon, padam meluas dan padam 1 pelanggan perlu disandingkan dengan realisasi pemeliharaan JTR/SR, rabas pohon dan kontrak yantek per bulan.'],
    ];
    poin.forEach(([tone, judul, isi]) => { const li = h('li', 'kl-pt ' + tone); const ic = h('span', 'kl-ic', tone === 'ok' ? '✓' : tone === 'bad' ? '!' : tone === 'warn' ? '!' : 'i'); ic.setAttribute('aria-hidden', 'true'); const tx = h('div'); tx.append(h('b', null, judul), h('p', null, isi)); li.append(ic, tx); ul.append(li); });
  }

  function gambarSemua() {
    if (!S.d) return;
    if ($('#keluhan')?.hidden) return;
    try { gambarAtas(); gambarTren(); gambarKategori(); gambarKwh(); gambarLapangan(); gambarKesimpulan(); } catch (e) { console.error('Analisis keluhan', e); }
  }

  // ---------- kontrol ----------
  const pasangSeg = (sel, key, fn) => document.querySelectorAll(sel + ' button').forEach((b) => b.addEventListener('click', () => {
    S[key] = b.dataset.v;
    document.querySelectorAll(sel + ' button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    fn();
  }));
  pasangSeg('#kl-tren-seg', 'tren', gambarTren);
  pasangSeg('#kl-kat-seg', 'kat', gambarKategori);
  let tunda; window.addEventListener('resize', () => { clearTimeout(tunda); tunda = setTimeout(() => { const w = $('#keluhan')?.clientWidth || 0; if (w !== S.terakhirLebar) { S.terakhirLebar = w; gambarSemua(); } }, 150); });
  window.KELUHAN_GAMBAR = () => requestAnimationFrame(gambarSemua);

  // ---------- muat data ----------
  (async () => {
    try {
      if (!window.DASH_BUKA) throw new Error('Dashboard belum terbuka');
      S.d = await window.DASH_BUKA('data/keluhan/ringkasan.enc?v=' + (window.KELUHAN_VERSI || '1'));
      S.a = hitung(S.d);
      document.querySelectorAll('#keluhan .kl-wait').forEach((e) => e.classList.remove('kl-wait'));
      gambarSemua();
    } catch (e) {
      const b = $('#kl-err'); b.hidden = false;
      const belum = /HTTP 404/.test(e.message);
      b.replaceChildren(h('p', null, belum ? 'Data analisis keluhan belum diunggah.' : 'Data analisis keluhan belum bisa dibuka.'),
        h('p', null, belum ? 'Buat file ringkasan.enc lewat halaman Atur kata sandi (bagian 5), lalu unggah ke folder data/keluhan di GitHub.' : e.message));
      $('#kl-take').textContent = '';
    }
  })();
})();
