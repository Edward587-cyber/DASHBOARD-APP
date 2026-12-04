/**
 * REKAP OTOMATIS untuk menu "Analisis keluhan & gangguan" (DASHBOARD-APP).
 *
 * Dipasang di spreadsheet "REKAP DASHBOARD KELUHAN" (Ekstensi > Apps Script), lalu jalankan pasang() sekali.
 * Setiap ada isian / tempelan / hapus baris di spreadsheet "LAPORAN KELUHAN DAN GANGGUAN MEDIA <tahun>"
 * yang ada di folder Laporan gangguan dan keluhan, rekap dihitung ulang dan ditulis ke spreadsheet ini.
 * Spreadsheet ini hanya berisi angka rekap (tanpa nama, alamat, telepon pelanggan); dashboard membacanya
 * lewat Google Sheets API. Tidak ada pemicu terjadwal: rekap hanya berjalan saat data berubah.
 *
 * Tahun baru (mis. 2027): taruh spreadsheet "LAPORAN KELUHAN DAN GANGGUAN MEDIA 2027" di folder yang sama,
 * lalu jalankan pasang() sekali lagi.
 */
var FOLDER_ID = '16cYhqe1LJtt7G5c4VwS4BReU0oG7av1W';           // APP Ciracas > Laporan gangguan dan keluhan
var POLA_FILE = /^\s*LAPORAN KELUHAN DAN GANGGUAN MEDIA\s+(\d{4})\s*$/i;
var SUMBER = {
  Keluhan: { sheet: /^Daftar Keluhan/i, teks: 'PERMASALAHAN PELAPOR', pulih: 'RECOVERY TIME' },
  Gangguan: { sheet: /^Daftar Gangguan/i, teks: 'KETERANGAN PELAPOR', pulih: 'DURASI RECOVERY TIME' },
};
var LAP = 'Pekerjaan lapangan', ADM = 'Layanan & administrasi', NA = 'Tanpa keterangan';

// ---------------------------------------------------------------- kategori teks laporan
// (sama dengan tools/olah_keluhan.py)
var ATURAN = [
  ['Tagihan, tunggakan & sambung kembali', ADM, /pemutusan|tagih|tunggak|taglis|rekening|\brek\b|lonjak|melunjak|invoice|restitusi|swacam|denda/],
  ['Pasang baru, ubah daya & balik nama', ADM, /pasang baru|\bpb|\bps\b|#ps|\bpd\b|proses pb|ubah nama|\(pb\)|tambah daya|naik daya|naikkan|turun daya|ubah daya|penurunan daya|balik nama|migrasi|pascabayar|listrik sementara|pemasangan|ganti alamat|perubahan nama|berhenti berlangganan|promobangkit/],
  ['Info, promo & lainnya', ADM, /^informasi|undian|promo|diskon|pju|lampu jalan|ev home|charging|\bcsr\b|beda harga|beda daya|^info|mohon info|syarat|verifikasi|jadwal/],
  ['Padam 1 pelanggan', LAP, /tetangga tidak turut|\b1 (rumah|bangunan)|satu rumah|sendiri/],
  ['kWh meter bermasalah', LAP, /periksa|priksa|error|tutup tr|blank|tamper|temper|\bapp\b|kwh|meteran|meter|layar|display|ctt|tombol|segel|sambung langsung/],
  ['MCB / pembatas daya', LAP, /mcb|jepret|jeglek|njegleg|njeglek|pembatas/],
  ['Kabel, tiang & pohon', LAP, /kabel|\bsr\b|jtr|tiang|putus|terkelupas|menjuntai|pohon|ranting|layangan|trafo|gardu|percikan|konslet|korslet|terbakar|api/],
  ['Tegangan tidak normal', LAP, /tegangan|voltase|kedip|naik turun|redup|drop|tidak stabil/],
  ['Padam meluas', LAP, /banyak|beberapa|sederet|deret|\barea\b|lingkungan|sekitar|satu gang|\b\d+ (rumah|bangunan)|meluas|se ?rt|komplek|kampung|wilayah/],
  ['Padam (tanpa rincian)', LAP, /padam|pemadaman|mati lampu|listrik mati|mati listrik|lampu mati|gelap|\bmati\b|tidak menyala/],
  ['Token & transaksi prabayar', ADM, /token|krn|pulsa|stroom|kadaluarsa|reject|prabayar|isi/],
];
function kategori(t) {
  var s = String(t == null ? '' : t).toLowerCase().replace(/\+/g, ' ').trim();
  if (s === '' || s === 'nan' || s === '-' || s === 'test' || s === '.') return [NA, NA];
  if (/token|krn|pulsa|kadaluarsa/.test(s) && !/periksa|error|blank|rusak|mati|tamper|temper|sambung langsung|tagih|tunggak|padam/.test(s)) return ['Token & transaksi prabayar', ADM];
  for (var i = 0; i < ATURAN.length; i++) if (ATURAN[i][2].test(s)) return [ATURAN[i][0], ATURAN[i][1]];
  return ['Lain-lain', ADM];
}

// ---------------------------------------------------------------- bantuan
function jam(s) {
  var m = String(s == null ? '' : s).match(/^\s*(\d+)\s*-\s*(\d+)\s*:\s*(\d+)\s*:\s*(\d+)/);
  return m ? (+m[1]) * 24 + (+m[2]) + (+m[3]) / 60 + (+m[4]) / 3600 : null;
}
function tglLapor(s) {                                         // "dd/mm/yyyy HH:MM:SS" -> {y, m, d}
  var m = String(s == null ? '' : s).match(/^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? { y: +m[3], m: +m[2], d: +m[1] } : null;
}
function median(a) {
  var v = a.filter(function (x) { return x != null; }).sort(function (x, y) { return x - y; });
  if (!v.length) return '';
  var h = Math.floor(v.length / 2);
  return Math.round((v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2) * 100) / 100;
}
function kuantil(a, q) {                                         // interpolasi linear (sama dengan pandas)
  var v = a.filter(function (x) { return x != null; }).sort(function (x, y) { return x - y; });
  if (!v.length) return '';
  var p = (v.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p);
  return Math.round((v[lo] + (v[hi] - v[lo]) * (p - lo)) * 100) / 100;
}
var r1 = function (x) { return Math.round(x * 10) / 10; };
var pad = function (n) { return (n < 10 ? '0' : '') + n; };

// ---------------------------------------------------------------- inti perhitungan (tanpa akses Google, bisa diuji)
// tabel: [{tahun, jenis, nilai: [[...baris tampilan...]]}] -> objek rekap
function hitungRekap(tabel) {
  var B = {}, K = {}, L = {}, R = {}, W = {}, akhir = '', lihatSemua = { Keluhan: {}, Gangguan: {} };
  tabel.forEach(function (t) {
    var v = t.nilai, cfg = SUMBER[t.jenis], hi = -1;
    for (var i = 0; i < Math.min(v.length, 40); i++) {
      if (String(v[i][0]).trim().toUpperCase() === 'NO' && /LAPORAN/i.test(String(v[i][1]))) { hi = i; break; }
    }
    if (hi < 0) throw new Error(t.jenis + ' ' + t.tahun + ': baris judul kolom (NO | NO LAPORAN ...) tidak ditemukan');
    var h = v[hi].map(function (x) { return String(x).trim().toUpperCase(); });
    var c = function (nama) { var i = h.indexOf(nama); if (i < 0) throw new Error(t.jenis + ' ' + t.tahun + ': kolom ' + nama + ' tidak ditemukan'); return i; };
    var cNo = c('NO LAPORAN'), cSt = c('STATUS'), cTgl = c('TGL LAPOR'), cTx = c(cfg.teks), cPl = c(cfg.pulih);
    var lihat = lihatSemua[t.jenis], rk = R[t.tahun + '|' + t.jenis] = R[t.tahun + '|' + t.jenis] || { tahun: t.tahun, jenis: t.jenis, masuk: 0, valid: 0, batal: 0, lap: 0, pulih: [], ganda: 0, awal: '', akhir: '' };
    for (var r = hi + 1; r < v.length; r++) {
      var row = v[r], no = String(row[cNo]).trim();
      if (!/^[KG]\d/.test(no)) continue;
      if (lihat[no]) { rk.ganda++; continue; }                  // baris ganda (nomor laporan sama)
      lihat[no] = 1;
      var d = tglLapor(row[cTgl]); if (!d) continue;
      var ymd = d.y + '-' + pad(d.m) + '-' + pad(d.d);
      if (ymd > akhir) akhir = ymd;
      if (!rk.awal || ymd < rk.awal) rk.awal = ymd; if (ymd > rk.akhir) rk.akhir = ymd;
      var batal = /Batal|Dibatal/.test(String(row[cSt])), kt = kategori(row[cTx]), pl = jam(row[cPl]);
      var bk = d.y + '|' + d.m + '|' + t.jenis;
      var b = B[bk] = B[bk] || { tahun: d.y, bulan: d.m, jenis: t.jenis, masuk: 0, batal: 0, valid: 0, lapangan: 0, pulih: [] };
      b.masuk++; rk.masuk++;
      if (batal) { b.batal++; rk.batal++; continue; }
      b.valid++; rk.valid++; b.pulih.push(pl); rk.pulih.push(pl);
      if (kt[1] === LAP) { b.lapangan++; rk.lap++; var lk = d.y + '|' + d.m + '|' + t.jenis + '|' + kt[0]; L[lk] = (L[lk] || 0) + 1; }
      var kk = d.y + '|' + t.jenis + '|' + kt[0];
      var k = K[kk] = K[kk] || { tahun: d.y, jenis: t.jenis, kategori: kt[0], kelompok: kt[1], laporan: 0, pulih: [] };
      k.laporan++; k.pulih.push(pl);
      if (kt[0] === 'kWh meter bermasalah') { var wk = d.y + '|' + d.m; W[wk] = W[wk] || { tahun: d.y, bulan: d.m, keluhan: 0, gangguan: 0 }; W[wk][t.jenis === 'Keluhan' ? 'keluhan' : 'gangguan']++; }
    }
  });
  var totJenis = {};
  Object.keys(K).forEach(function (kk) { var k = K[kk], j = k.tahun + '|' + k.jenis; totJenis[j] = (totJenis[j] || 0) + k.laporan; });
  var urut = function (a, b) { for (var i = 0; i < a.length; i++) { if (a[i] < b[i]) return -1; if (a[i] > b[i]) return 1; } return 0; };
  return {
    data_sampai: akhir,
    bulanan: [['tahun', 'bulan', 'jenis', 'masuk', 'batal', 'valid', 'lapangan', 'median_pulih_jam']].concat(
      Object.keys(B).map(function (x) { var b = B[x]; return [b.tahun, b.bulan, b.jenis, b.masuk, b.batal, b.valid, b.lapangan, median(b.pulih)]; }).sort(urut)),
    kategori: [['tahun', 'jenis', 'kategori', 'kelompok', 'laporan', 'persen', 'median_pulih_jam']].concat(
      Object.keys(K).map(function (x) { var k = K[x]; return [k.tahun, k.jenis, k.kategori, k.kelompok, k.laporan, r1(100 * k.laporan / totJenis[k.tahun + '|' + k.jenis]), median(k.pulih)]; })
        .sort(function (a, b) { return urut([a[0], a[1], -a[4]], [b[0], b[1], -b[4]]); })),
    lapangan_bulanan: [['tahun', 'bulan', 'jenis', 'kategori', 'laporan']].concat(
      Object.keys(L).map(function (x) { var p = x.split('|'); return [+p[0], +p[1], p[2], p[3], L[x]]; }).sort(urut)),
    ringkasan: [['tahun', 'jenis', 'awal', 'akhir', 'masuk', 'valid', 'persen_batal', 'persen_lapangan', 'median_pulih_jam', 'p90_pulih_jam', 'baris_ganda']].concat(
      Object.keys(R).map(function (x) { var q = R[x]; return [q.tahun, q.jenis, q.awal, q.akhir, q.masuk, q.valid, r1(100 * q.batal / Math.max(1, q.masuk)), r1(100 * q.lap / Math.max(1, q.valid)), median(q.pulih), kuantil(q.pulih, 0.9), q.ganda]; }).sort(urut)),
    kwh_bulanan: [['tahun', 'bulan', 'laporan_kwh_keluhan', 'laporan_kwh_gangguan']].concat(
      Object.keys(W).map(function (x) { var w = W[x]; return [w.tahun, w.bulan, w.keluhan, w.gangguan]; }).sort(urut)),
  };
}

// ---------------------------------------------------------------- Google Sheets
function cariSumber() {
  var out = [], it = DriveApp.getFolderById(FOLDER_ID).getFilesByType(MimeType.GOOGLE_SHEETS);
  while (it.hasNext()) { var f = it.next(), m = f.getName().match(POLA_FILE); if (m) out.push({ id: f.getId(), nama: f.getName(), tahun: +m[1] }); }
  return out.sort(function (a, b) { return a.tahun - b.tahun; });
}
function tulis(ss, nama, aoa) {
  var sh = ss.getSheetByName(nama) || ss.insertSheet(nama);
  sh.clearContents();
  if (!aoa.length) return;
  var rg = sh.getRange(1, 1, aoa.length, aoa[0].length);
  rg.setNumberFormat('@');                                       // teks apa adanya (tanggal tidak diubah Sheets)
  sh.getRange(2, 1, Math.max(1, aoa.length - 1), aoa[0].length).setNumberFormat('General');
  rg.setValues(aoa.map(function (r) { return r.map(function (x) { return x == null ? '' : x; }); }));
  sh.setFrozenRows(1);
}

/** Hitung ulang rekap dari semua spreadsheet sumber dan tulis ke spreadsheet ini. */
function rekapUlang() {
  var ss = SpreadsheetApp.getActive(), sumber = cariSumber(), tabel = [];
  if (!sumber.length) throw new Error('Tidak ada spreadsheet "LAPORAN KELUHAN DAN GANGGUAN MEDIA <tahun>" di folder sumber.');
  sumber.forEach(function (s) {
    var src = SpreadsheetApp.openById(s.id);
    Object.keys(SUMBER).forEach(function (jenis) {
      var sh = src.getSheets().filter(function (x) { return SUMBER[jenis].sheet.test(x.getName()); })[0];
      if (sh) tabel.push({ tahun: s.tahun, jenis: jenis, nilai: sh.getDataRange().getDisplayValues() });
    });
  });
  var h = hitungRekap(tabel);
  ['bulanan', 'kategori', 'lapangan_bulanan', 'ringkasan', 'kwh_bulanan'].forEach(function (n) { tulis(ss, n, h[n]); });
  var info = ss.getSheetByName('info') || ss.insertSheet('info');
  info.clearContents();
  var isi = [['kunci', 'nilai'], ['data_sampai', h.data_sampai],
    ['diperbarui', Utilities.formatDate(new Date(), 'Asia/Jakarta', "yyyy-MM-dd'T'HH:mm:ss")],
    ['sumber', sumber.map(function (s) { return s.nama; }).join(' | ')], ['versi', '2']];
  info.getRange(1, 1, isi.length, 2).setNumberFormat('@').setValues(isi);
  info.setFrozenRows(1);
}

/** Dipanggil otomatis saat isi spreadsheet sumber berubah (isian, tempelan, hapus/tambah baris). */
function saatBerubah(e) {
  var cache = CacheService.getScriptCache(), lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) { cache.put('ulang', '1', 600); return; }   // sedang menghitung: ulangi setelah selesai
  try {
    do { cache.remove('ulang'); rekapUlang(); } while (cache.get('ulang'));
  } finally { lock.releaseLock(); }
}

/** Jalankan SEKALI (dan lagi bila ada spreadsheet tahun baru di folder sumber). */
function pasang() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'saatBerubah') ScriptApp.deleteTrigger(t); });
  cariSumber().forEach(function (s) { ScriptApp.newTrigger('saatBerubah').forSpreadsheet(s.id).onChange().create(); });
  rekapUlang();
  SpreadsheetApp.getActive().toast('Rekap otomatis terpasang untuk ' + cariSumber().length + ' spreadsheet.', 'Rekap keluhan', 8);
}

if (typeof module !== 'undefined') module.exports = { hitungRekap: hitungRekap, kategori: kategori };   // untuk uji di Node
