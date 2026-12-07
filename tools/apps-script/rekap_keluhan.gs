/**
 * REKAP OTOMATIS untuk menu "Analisis keluhan & gangguan" (DASHBOARD-APP).
 *
 * Dipasang di spreadsheet "REKAP DASHBOARD KELUHAN" (Ekstensi > Apps Script) atau sebagai proyek tersendiri
 * di script.google.com, lalu jalankan pasang() sekali. ID spreadsheet REKAP tampil di Log eksekusi.
 * Setiap ada isian / tempelan / hapus baris di spreadsheet "LAPORAN KELUHAN DAN GANGGUAN MEDIA <tahun>"
 * di folder Laporan gangguan dan keluhan, rekap dihitung ulang dan ditulis ke spreadsheet ini.
 * Spreadsheet ini hanya berisi angka rekap (tanpa nama, alamat, telepon pelanggan); dashboard membacanya
 * lewat Google Sheets API. Tidak ada pemicu terjadwal: rekap hanya berjalan saat data berubah.
 *
 * Isian manual tidak harus persis ekspor EIS:
 *  - tab mana pun yang namanya memuat "Keluhan" atau "Gangguan" ikut dibaca (boleh tab baru per bulan);
 *  - kolom dikenali dari judulnya, urutan bebas; wajib ada NO LAPORAN dan TGL LAPOR;
 *  - tanggal boleh dd/mm/yyyy (dengan/tanpa jam), dd-mm-yyyy, yyyy-mm-dd, "3 Des 2026", atau sel tanggal Sheets;
 *  - laporan yang sama (NO LAPORAN sama) hanya dihitung sekali;
 *  - baris yang tanggalnya tidak terbaca dicatat di sheet "catatan" dan diberitahukan di dashboard.
 *
 * Unduh data detail dari dashboard (perlu kata sandi): lihat bagian "layanan unduh" di bawah.
 *
 * Tahun baru (mis. 2027): taruh spreadsheet "LAPORAN KELUHAN DAN GANGGUAN MEDIA 2027" di folder yang sama.
 * Spreadsheet itu tersambung otomatis saat rekap berikutnya berjalan (ada perubahan di spreadsheet lain)
 * atau saat spreadsheet REKAP ini dibuka.
 */
var FOLDER_ID = '16cYhqe1LJtt7G5c4VwS4BReU0oG7av1W';           // APP Ciracas > Laporan gangguan dan keluhan
var POLA_FILE = /^\s*LAPORAN KELUHAN DAN GANGGUAN MEDIA\s+(\d{4})\s*$/i;
var KOLOM = {                                                    // judul kolom yang dikenali (huruf besar)
  no: ['NO LAPORAN', 'NOMOR LAPORAN', 'NO. LAPORAN'],
  tgl: ['TGL LAPOR', 'TANGGAL LAPOR', 'TGL LAPORAN', 'TANGGAL LAPORAN', 'WAKTU LAPOR'],
  status: ['STATUS', 'STATUS LAPORAN'],
  teks: { Keluhan: ['PERMASALAHAN PELAPOR', 'PERMASALAHAN', 'KELUHAN', 'KETERANGAN PELAPOR', 'KETERANGAN'],
          Gangguan: ['KETERANGAN PELAPOR', 'KETERANGAN', 'PERMASALAHAN PELAPOR', 'PERMASALAHAN', 'GANGGUAN'] },
  pulih: ['RECOVERY TIME', 'DURASI RECOVERY TIME', 'DURASI RECOVERY', 'DURASI PEMULIHAN', 'DURASI'],
};
var jenisTab = function (nama) {
  var k = /keluhan/i.test(nama), g = /gangguan/i.test(nama);
  return k && !g ? 'Keluhan' : g && !k ? 'Gangguan' : null;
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
var EPOCH = Date.UTC(1899, 11, 30);
function jam(s) {                                                // durasi pemulihan -> jam
  if (s instanceof Date) return (s.getTime() - new Date(1899, 11, 30).getTime()) / 36e5;   // sel durasi Sheets
  var t = String(s == null ? '' : s).trim(), m;
  if ((m = t.match(/^(\d+)\s*-\s*(\d+)\s*:\s*(\d+)\s*:\s*(\d+)/))) return (+m[1]) * 24 + (+m[2]) + (+m[3]) / 60 + (+m[4]) / 3600;   // "d - hh:mm:ss"
  if ((m = t.match(/^(\d+)\s*:\s*(\d+)(?:\s*:\s*(\d+))?$/))) return (+m[1]) + (+m[2]) / 60 + (+(m[3] || 0)) / 3600;                   // "hh:mm(:ss)"
  return null;
}
var BULAN = { JAN: 1, FEB: 2, PEB: 2, MAR: 3, APR: 4, MEI: 5, MAY: 5, JUN: 6, JUL: 7, AGU: 8, AGT: 8, AUG: 8, SEP: 9, OKT: 10, OCT: 10, NOV: 11, NOP: 11, DES: 12, DEC: 12 };
function tglLapor(v) {                                           // -> {y, m, d} atau null
  if (v instanceof Date) { var j = new Date(v.getTime() + 7 * 36e5); return { y: j.getUTCFullYear(), m: j.getUTCMonth() + 1, d: j.getUTCDate() }; }
  var s = String(v == null ? '' : v).trim(), m, y, a, b;
  if (!s) return null;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) { y = +m[1]; a = +m[3]; b = +m[2]; }
  else if ((m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/))) { y = +m[3]; a = +m[1]; b = +m[2]; if (a <= 12 && b > 12) { var x = a; a = b; b = x; } }   // umumnya hari/bulan
  else if ((m = s.match(/^(\d{1,2})[\s\-]+([A-Za-z]{3,})[\s\-,]+(\d{2,4})/)) && BULAN[m[2].slice(0, 3).toUpperCase()]) { y = +m[3]; a = +m[1]; b = BULAN[m[2].slice(0, 3).toUpperCase()]; }
  else if (/^\d{5}(\.\d+)?$/.test(s)) { var t = new Date(EPOCH + Number(s) * 864e5); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }; }
  else return null;
  if (y < 100) y += 2000;
  if (b < 1 || b > 12 || a < 1 || a > 31 || y < 2000 || y > 2100) return null;
  return { y: y, m: b, d: a };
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
  var B = {}, K = {}, L = {}, R = {}, W = {}, akhir = '', lihatSemua = { Keluhan: {}, Gangguan: {} }, gagal = [], nGagal = 0;
  tabel.forEach(function (t) {
    var v = t.nilai, hi = -1, h = [];
    for (var i = 0; i < Math.min(v.length, 40) && hi < 0; i++) {
      var hh = v[i].map(function (x) { return String(x == null ? '' : x).replace(/\s+/g, ' ').trim().toUpperCase(); });
      if (KOLOM.no.some(function (n) { return hh.indexOf(n) >= 0; })) { hi = i; h = hh; }
    }
    if (hi < 0) { gagal.push([t.file || '', t.tab || t.jenis, '', 'judul kolom NO LAPORAN tidak ditemukan; tab dilewati']); return; }
    var c = function (daftar) { for (var i = 0; i < daftar.length; i++) { var j = h.indexOf(daftar[i]); if (j >= 0) return j; } return -1; };
    var cNo = c(KOLOM.no), cSt = c(KOLOM.status), cTgl = c(KOLOM.tgl), cTx = c(KOLOM.teks[t.jenis]), cPl = c(KOLOM.pulih);
    if (cTgl < 0) { gagal.push([t.file || '', t.tab || t.jenis, '', 'kolom TGL LAPOR tidak ditemukan; tab dilewati']); return; }
    var lihat = lihatSemua[t.jenis];
    for (var r = hi + 1; r < v.length; r++) {
      var row = v[r], no = String(row[cNo] == null ? '' : row[cNo]).trim().toUpperCase();
      if (!no || !/\d/.test(no) || KOLOM.no.indexOf(no) >= 0) continue;
      var d = tglLapor(row[cTgl]);
      if (!d) { nGagal++; if (gagal.length < 200) gagal.push([t.file || '', t.tab || t.jenis, r + 1, 'tanggal lapor tidak terbaca: "' + String(row[cTgl]) + '" (' + no + ')']); continue; }
      var ymd = d.y + '-' + pad(d.m) + '-' + pad(d.d);
      if (lihat[no]) { var dup = R[lihat[no]]; if (dup) dup.ganda++; continue; }   // laporan sama sudah dihitung
      var rkKey = d.y + '|' + t.jenis;
      lihat[no] = rkKey;
      var rk = R[rkKey] = R[rkKey] || { tahun: d.y, jenis: t.jenis, masuk: 0, valid: 0, batal: 0, lap: 0, pulih: [], ganda: 0, awal: '', akhir: '' };
      if (ymd > akhir) akhir = ymd;
      if (!rk.awal || ymd < rk.awal) rk.awal = ymd; if (ymd > rk.akhir) rk.akhir = ymd;
      var batal = cSt >= 0 && /Batal|Dibatal/i.test(String(row[cSt])), kt = kategori(cTx >= 0 ? row[cTx] : ''), pl = cPl >= 0 ? jam(row[cPl]) : null;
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
    data_sampai: akhir, baris_tak_terbaca: nGagal,
    catatan: [['file', 'tab', 'baris', 'catatan']].concat(gagal),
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
var NAMA_REKAP = 'REKAP DASHBOARD KELUHAN';
/** Spreadsheet tujuan rekap. Script boleh menempel di spreadsheet REKAP (Ekstensi > Apps Script)
 *  atau berdiri sendiri (script.google.com): bila berdiri sendiri, spreadsheet bernama NAMA_REKAP
 *  dicari di folder sumber (dibuat otomatis bila belum ada). */
function rekapSS() {
  var ss = null;
  try { ss = SpreadsheetApp.getActive(); } catch (e) { ss = null; }
  if (ss) return ss;
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('REKAP_ID');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) { props.deleteProperty('REKAP_ID'); } }
  var folder = DriveApp.getFolderById(FOLDER_ID), it = folder.getFilesByName(NAMA_REKAP);
  if (it.hasNext()) ss = SpreadsheetApp.openById(it.next().getId());
  else { ss = SpreadsheetApp.create(NAMA_REKAP); DriveApp.getFileById(ss.getId()).moveTo(folder); }
  props.setProperty('REKAP_ID', ss.getId());
  return ss;
}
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
  if (aoa.length > 1) sh.getRange(2, 1, aoa.length - 1, aoa[0].length).setNumberFormat('General');
  rg.setValues(aoa.map(function (r) { return r.map(function (x) { return x == null ? '' : x; }); }));
  sh.setFrozenRows(1);
}

/** Pastikan setiap spreadsheet sumber punya pemicu "saat berubah" (spreadsheet tahun baru tersambung otomatis). */
function sambungkan(sumber) {
  var ada = {};
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() !== 'saatBerubah') return;
    var id = t.getTriggerSourceId();
    if (ada[id] || !sumber.some(function (s) { return s.id === id; })) ScriptApp.deleteTrigger(t); else ada[id] = 1;   // buang ganda / file yang sudah tidak ada
  });
  sumber.forEach(function (s) { if (!ada[s.id]) ScriptApp.newTrigger('saatBerubah').forSpreadsheet(s.id).onChange().create(); });
}

/** Hitung ulang rekap dari semua spreadsheet sumber dan tulis ke spreadsheet ini. */
function rekapUlang() {
  var ss = rekapSS(), sumber = cariSumber(), tabel = [];
  if (!sumber.length) throw new Error('Tidak ada spreadsheet "LAPORAN KELUHAN DAN GANGGUAN MEDIA <tahun>" di folder sumber.');
  try { sambungkan(sumber); } catch (e) { console.warn('Pemicu: ' + e.message); }
  sumber.forEach(function (s) {
    SpreadsheetApp.openById(s.id).getSheets().forEach(function (sh) {
      var jenis = jenisTab(sh.getName());
      if (jenis && sh.getLastRow() > 0) tabel.push({ tahun: s.tahun, jenis: jenis, file: s.nama, tab: sh.getName(), nilai: sh.getDataRange().getValues() });
    });
  });
  var h = hitungRekap(tabel);
  ['bulanan', 'kategori', 'lapangan_bulanan', 'ringkasan', 'kwh_bulanan', 'catatan'].forEach(function (n) { tulis(ss, n, h[n]); });
  var info = ss.getSheetByName('info') || ss.insertSheet('info');
  info.clearContents();
  var isi = [['kunci', 'nilai'], ['data_sampai', h.data_sampai],
    ['diperbarui', Utilities.formatDate(new Date(), 'Asia/Jakarta', "yyyy-MM-dd'T'HH:mm:ss")],
    ['baris_tak_terbaca', String(h.baris_tak_terbaca)],
    ['tahun_sumber', sumber.map(function (s) { return s.tahun; }).join(',')],
    ['sumber', sumber.map(function (s) { return s.nama; }).join(' | ')], ['versi', '4'],
    ['detail_url', urlLayanan()]];
  info.getRange(1, 1, isi.length, 2).setNumberFormat('@').setValues(isi);
  info.setFrozenRows(1);
}

/** Dipanggil otomatis saat isi spreadsheet sumber berubah (isian, tempelan, hapus/tambah baris atau tab). */
function saatBerubah(e) {
  var cache = CacheService.getScriptCache(), lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) { cache.put('ulang', '1', 600); return; }   // sedang menghitung: ulangi setelah selesai
  try {
    do { cache.remove('ulang'); rekapUlang(); } while (cache.get('ulang'));
  } finally { lock.releaseLock(); }
}

/** Menu di spreadsheet REKAP. Membuka spreadsheet ini juga menyambungkan spreadsheet tahun baru. */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Rekap keluhan').addItem('Perbarui sekarang', 'saatBerubah').addItem('Pasang / sambungkan ulang', 'pasang').addToUi();
  try { var s = cariSumber(), ada = ScriptApp.getProjectTriggers().map(function (t) { return t.getTriggerSourceId(); });
    if (s.some(function (x) { return ada.indexOf(x.id) < 0; })) saatBerubah(); } catch (e) { /* belum diizinkan: jalankan pasang() */ }
}

/** Jalankan SEKALI setelah script ditempel (mengizinkan akses, memasang pemicu, membuat rekap pertama). */
function pasang() {
  rekapUlang();
  var ss = rekapSS(), pesan = 'Rekap otomatis terpasang untuk ' + cariSumber().length + ' spreadsheet. ID spreadsheet REKAP: ' + ss.getId();
  console.log(pesan + '  (' + ss.getUrl() + ')');
  try { ss.toast(pesan, 'Rekap keluhan', 10); } catch (e) { /* script berdiri sendiri */ }
}

// ---------------------------------------------------------------- layanan unduh data detail (dengan kata sandi)
// Dashboard memanggil URL web app ini (Deploy > New deployment > Web app; Execute as: Me; Who has access: Anyone).
// Kata sandi disimpan di Project Settings > Script properties dengan nama DETAIL_SANDI (tidak ada di kode / GitHub),
// alamat web app (/exec) di Script properties DETAIL_URL.
// Data dibaca langsung dari spreadsheet sumber saat diminta, jadi selalu yang terbaru.
// Alamat web app (berakhiran /exec). Bila dijalankan dari editor, Google memberi alamat uji /dev yang tidak bisa dipakai
// dashboard, jadi alamat /exec diambil dari Script properties DETAIL_URL (salin dari Deploy > Manage deployments).
function urlLayanan() {
  var u = PropertiesService.getScriptProperties().getProperty('DETAIL_URL') || '';
  if (/^https:\/\/script\.google\.com\/.+\/exec\/?$/.test(u.trim())) return u.trim();
  try { var g = ScriptApp.getService().getUrl() || ''; return /\/exec\/?$/.test(g) ? g : ''; } catch (e) { return ''; }
}
function jsonOut(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function doGet() { return jsonOut({ ok: true, layanan: 'unduh detail keluhan & gangguan' }); }

/** Saring baris detail. tabel seperti hitungRekap; q = {jenis, tahun, bulan, kategori, batal}. */
function saringDetail(tabel, q) {
  var kolom = [], ada = {}, isiBaris = [], lihat = { Keluhan: {}, Gangguan: {} };
  tabel.forEach(function (t) {
    if (q.jenis && q.jenis !== 'semua' && q.jenis !== t.jenis) return;
    var v = t.nilai, hi = -1, h = [];
    for (var i = 0; i < Math.min(v.length, 40) && hi < 0; i++) {
      var hh = v[i].map(function (x) { return String(x == null ? '' : x).replace(/\s+/g, ' ').trim().toUpperCase(); });
      if (KOLOM.no.some(function (n) { return hh.indexOf(n) >= 0; })) { hi = i; h = hh; }
    }
    if (hi < 0) return;
    var c = function (daftar) { for (var i = 0; i < daftar.length; i++) { var j = h.indexOf(daftar[i]); if (j >= 0) return j; } return -1; };
    var cNo = c(KOLOM.no), cSt = c(KOLOM.status), cTgl = c(KOLOM.tgl), cTx = c(KOLOM.teks[t.jenis]);
    if (cTgl < 0) return;
    var SAMA = { 'KETERANGAN PELAPOR': 'PERMASALAHAN / KETERANGAN PELAPOR', 'PERMASALAHAN PELAPOR': 'PERMASALAHAN / KETERANGAN PELAPOR',
      'DURASI RESPONSE TIME': 'RESPONSE TIME', 'DURASI RECOVERY TIME': 'RECOVERY TIME', 'NOMOR LAPORAN': 'NO LAPORAN', 'TANGGAL LAPOR': 'TGL LAPOR' };
    var judul = h.map(function (x, j) { return SAMA[x] || x || ('KOLOM ' + (j + 1)); });   // judul seragam huruf besar
    judul.forEach(function (j) { if (!/^NO$/i.test(j) && !ada[j]) { ada[j] = 1; kolom.push(j); } });   // gabungan kolom semua tab
    for (var r = hi + 1; r < v.length; r++) {
      var row = v[r], no = String(row[cNo] == null ? '' : row[cNo]).trim().toUpperCase();
      if (!no || !/\d/.test(no) || KOLOM.no.indexOf(no) >= 0 || lihat[t.jenis][no]) continue;
      var d = tglLapor(row[cTgl]); if (!d) continue;
      lihat[t.jenis][no] = 1;
      if (q.tahun && d.y !== Number(q.tahun)) continue;
      if (q.bulan && d.m !== Number(q.bulan)) continue;
      if (!q.batal && cSt >= 0 && /Batal|Dibatal/i.test(String(row[cSt]))) continue;
      var kt = kategori(cTx >= 0 ? row[cTx] : '');
      if (q.kategori && q.kategori !== 'semua' && q.kategori !== kt[0]) continue;
      // nilai per judul kolom agar keluhan & gangguan bisa disatukan walau urutan kolomnya beda
      var isi = { JENIS: t.jenis, KATEGORI: kt[0], KELOMPOK: kt[1] };
      judul.forEach(function (j, k) { isi[j] = row[k] == null ? '' : String(row[k]); });
      isiBaris.push(isi);
    }
  });
  var semua = ['JENIS', 'KATEGORI', 'KELOMPOK'].concat(kolom);
  return { kolom: semua, baris: isiBaris.map(function (x) { return semua.map(function (j) { return x[j] != null ? x[j] : ''; }); }) };
}

function doPost(e) {
  var q = {};
  try { q = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (x) { return jsonOut({ ok: false, pesan: 'Permintaan tidak valid' }); }
  var props = PropertiesService.getScriptProperties(), sandi = props.getProperty('DETAIL_SANDI'), cache = CacheService.getScriptCache();
  if (!sandi) return jsonOut({ ok: false, pesan: 'Kata sandi data detail belum diatur (Script properties DETAIL_SANDI).' });
  var salah = Number(cache.get('salah') || 0);
  if (salah >= 5) return jsonOut({ ok: false, pesan: 'Terlalu banyak percobaan salah. Coba lagi 10 menit lagi.' });
  if (String(q.sandi || '') !== sandi) { cache.put('salah', String(salah + 1), 600); Utilities.sleep(1500); return jsonOut({ ok: false, pesan: 'Kata sandi salah.' }); }
  cache.remove('salah');
  var tabel = [];
  cariSumber().forEach(function (s) {
    SpreadsheetApp.openById(s.id).getSheets().forEach(function (sh) {
      var jenis = jenisTab(sh.getName());
      if (jenis && sh.getLastRow() > 0) tabel.push({ tahun: s.tahun, jenis: jenis, nilai: sh.getDataRange().getDisplayValues() });
    });
  });
  var hasil = saringDetail(tabel, q);
  if (q.aksi === 'hitung') return jsonOut({ ok: true, jumlah: hasil.baris.length });
  return jsonOut({ ok: true, jumlah: hasil.baris.length, kolom: hasil.kolom, baris: hasil.baris, dibuat: Utilities.formatDate(new Date(), 'Asia/Jakarta', "yyyy-MM-dd'T'HH:mm:ss") });
}

if (typeof module !== 'undefined') module.exports = { hitungRekap: hitungRekap, kategori: kategori, saringDetail: saringDetail };   // untuk uji di Node
