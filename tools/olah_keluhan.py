"""Olah data tab "Analisis Keluhan & Gangguan" (dijalankan di komputer, bukan di browser).

  python3 tools/olah_keluhan.py EIS_2025.xlsx EIS_2026.xlsx FOLDER_KONTRAK [data/keluhan/ringkasan.json]

EIS_2025/2026  : unduhan Google Sheets "LAPORAN KELUHAN DAN GANGGUAN MEDIA <tahun>" (.xlsx) yang berisi
                 sheet "Daftar Keluhan Berdasarkan Medi" dan "Daftar Gangguan Berdasarkan Med" (ekspor EIS).
FOLDER_KONTRAK : folder berisi unduhan .xlsx spreadsheet kontrak penggantian APP; nama file memuat
                 nomor SPJ dan tahun, mis. "0032.Pj_2026 PT ANGGADA PERKASA TEHNIK.xlsx".
                 Kontrak PFK (geser meter) diabaikan.

Hasilnya JSON rekap (tanpa nama/alamat/IDPEL pelanggan). Enkripsi dengan kunci data dashboard:
  python3 tools/kunci_dashboard.py enkrip KUNCI_PEMULIHAN data/keluhan/ringkasan.json data/keluhan/ringkasan.enc
lalu unggah data/keluhan/ringkasan.enc (file .json tidak ikut diunggah, lihat .gitignore).
"""
import glob, json, os, re, sys, warnings
from datetime import datetime
import pandas as pd
import openpyxl

warnings.filterwarnings('ignore')
BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
LAP = 'Pekerjaan lapangan'; ADM = 'Layanan & administrasi'; NA = 'Tanpa keterangan'

# ---------------------------------------------------------------- kategori teks laporan
ATURAN = [
    ('Tagihan, tunggakan & sambung kembali', ADM, r'pemutusan|tagih|tunggak|taglis|rekening|\brek\b|lonjak|melunjak|invoice|restitusi|swacam|denda'),
    ('Pasang baru, ubah daya & balik nama', ADM, r'pasang baru|\bpb|\bps\b|#ps|\bpd\b|proses pb|ubah nama|\(pb\)|tambah daya|naik daya|naikkan|turun daya|ubah daya|penurunan daya|balik nama|migrasi|pascabayar|listrik sementara|pemasangan|ganti alamat|perubahan nama|berhenti berlangganan|promobangkit'),
    ('Info, promo & lainnya', ADM, r'^informasi|undian|promo|diskon|pju|lampu jalan|ev home|charging|\bcsr\b|beda harga|beda daya|^info|mohon info|syarat|verifikasi|jadwal'),
    ('Padam 1 pelanggan', LAP, r'tetangga tidak turut|\b1 (rumah|bangunan)|satu rumah|sendiri'),
    ('kWh meter bermasalah', LAP, r'periksa|priksa|error|tutup tr|blank|tamper|temper|\bapp\b|kwh|meteran|meter|layar|display|ctt|tombol|segel|sambung langsung'),
    ('MCB / pembatas daya', LAP, r'mcb|jepret|jeglek|njegleg|njeglek|pembatas'),
    ('Kabel, tiang & pohon', LAP, r'kabel|\bsr\b|jtr|tiang|putus|terkelupas|menjuntai|pohon|ranting|layangan|trafo|gardu|percikan|konslet|korslet|terbakar|api'),
    ('Tegangan tidak normal', LAP, r'tegangan|voltase|kedip|naik turun|redup|drop|tidak stabil'),
    ('Padam meluas', LAP, r'banyak|beberapa|sederet|deret|\barea\b|lingkungan|sekitar|satu gang|\b\d+ (rumah|bangunan)|meluas|se ?rt|komplek|kampung|wilayah'),
    ('Padam (tanpa rincian)', LAP, r'padam|pemadaman|mati lampu|listrik mati|mati listrik|lampu mati|gelap|\bmati\b|tidak menyala'),
    ('Token & transaksi prabayar', ADM, r'token|krn|pulsa|stroom|kadaluarsa|reject|prabayar|isi'),
]

def kategori(t):
    s = str(t if t is not None else '').lower().replace('+', ' ').strip()
    if s in ('', 'nan', '-', 'test', '.'): return (NA, NA)
    if re.search(r'token|krn|pulsa|kadaluarsa', s) and not re.search(r'periksa|error|blank|rusak|mati|tamper|temper|sambung langsung|tagih|tunggak|padam', s):
        return ('Token & transaksi prabayar', ADM)
    for n, g, r in ATURAN:
        if re.search(r, s): return (n, g)
    return ('Lain-lain', ADM)

# ---------------------------------------------------------------- ekspor EIS
SHEET_EIS = {'Keluhan': ('Daftar Keluhan Berdasarkan Medi', 'PERMASALAHAN PELAPOR', 'RECOVERY TIME'),
             'Gangguan': ('Daftar Gangguan Berdasarkan Med', 'KETERANGAN PELAPOR', 'DURASI RECOVERY TIME')}

def baca_eis(path, sheet):
    raw = pd.read_excel(path, sheet_name=sheet, header=None, dtype=str)
    hi = raw.index[(raw[0].astype(str).str.upper().str.strip() == 'NO') & raw[1].astype(str).str.upper().str.contains('LAPORAN')][0]
    df = raw.copy(); df.columns = [str(c).strip().upper() for c in raw.loc[hi]]
    return df[df['NO LAPORAN'].astype(str).str.match(r'^[KG]\d')]

def jam(s):
    m = re.match(r'\s*(\d+)\s*-\s*(\d+)\s*:\s*(\d+)\s*:\s*(\d+)', str(s))
    return int(m[1]) * 24 + int(m[2]) + int(m[3]) / 60 + int(m[4]) / 3600 if m else None

def olah_eis(files):
    frames, dup = [], {}
    for th, f in files.items():
        for jenis, (sheet, teks, rec) in SHEET_EIS.items():
            df = baca_eis(f, sheet); n0 = len(df)
            df = df.drop_duplicates('NO LAPORAN')        # baris ganda dari ekspor yang tumpang tindih
            dup[(th, jenis)] = n0 - len(df)
            out = pd.DataFrame({'tahun': th, 'jenis': jenis,
                                'tgl': pd.to_datetime(df['TGL LAPOR'], format='%d/%m/%Y %H:%M:%S'),
                                'batal': df['STATUS'].str.contains('Batal|Dibatal', na=False),
                                'teks': df[teks], 'pulih_jam': df[rec].map(jam)})
            k = out['teks'].map(kategori); out['kategori'] = k.str[0]; out['kelompok'] = k.str[1]
            frames.append(out)
    d = pd.concat(frames); d['bulan'] = d.tgl.dt.month
    return d, dup

# ---------------------------------------------------------------- spreadsheet kontrak
KAT = ['PASKA 1 PHASA', 'PRABAYAR 1 PHASA', 'PRABAYAR 3 PHASA', 'PERIKSA']
RUSAK = r'RUSAK|RELAY|KEYPAD|LCD|DISPLAY|TERBAKAR|MACET|BURAM|PECAH|TIDAK BER|ERROR|TOKEN|SERANGGA|BOROS|PETIR|BLANK|PERIKSA|MATI|NOL'
norm = lambda s: re.sub(r'\s+', ' ', str(s)).strip().upper()

def tgl(v):
    if isinstance(v, (pd.Timestamp, datetime)): return pd.Timestamp(v)
    s = str(v).strip()
    if not s or s.lower() in ('nan', 'nat', '-'): return pd.NaT
    if re.match(r'^\d{4}-\d{2}-\d{2}', s): return pd.to_datetime(s[:10], errors='coerce')
    m = re.match(r'^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})', s)
    if m:
        y = int(m[3]); y = y + 2000 if y < 100 else y
        try: return pd.Timestamp(y, int(m[2]), int(m[1]))
        except Exception: return pd.NaT
    return pd.to_datetime(s, errors='coerce', dayfirst=True)

def tarif_rab(path):
    """Harga satuan jasa per pelanggan dari sheet RAB: montage + bongkar + segel + foto."""
    raw = pd.read_excel(path, sheet_name='RAB', header=None, dtype=str)
    harga = {}
    for _, r in raw.iterrows():
        cells = [str(x) for x in r if str(x) != 'nan']
        teks = ' '.join(cells).upper()
        angka = [float(x) for x in cells if re.fullmatch(r'\d+(\.\d+)?', x)]
        if len(angka) < 2: continue
        for kunci, pola in [('m1', r'MENYETEL.*KWH METER 1 PHASE'), ('b1', r'BONGKAR KWH METER 1 PHASE'), ('m3', r'MENYETEL.*3 PHASA'),
                            ('b3', r'BONGKAR KWH METER 3 PHASA'), ('segel', r'PEMASANGAN SEGEL'), ('foto', r'FOTO DOKUMENTASI')]:
            if re.search(pola, teks) and kunci not in harga: harga[kunci] = angka[1]   # [volume, harga satuan, ...]
    return {'1P': harga.get('m1', 0) + harga.get('b1', 0) + harga.get('segel', 0) + harga.get('foto', 0),
            '3P': harga.get('m3', 0) + harga.get('b3', 0) + harga.get('segel', 0) + harga.get('foto', 0)}

def baca_kontrak(path):
    out = []
    for s in openpyxl.load_workbook(path, read_only=True).sheetnames:
        if s.strip().upper() not in KAT: continue
        raw = pd.read_excel(path, sheet_name=s, header=None)
        hi = next((i for i in range(min(10, len(raw))) if any(norm(x) in ('IDPEL', 'ID PELANGGAN', 'ID PEL') for x in raw.iloc[i])), None)
        if hi is None: continue
        h = [norm(x) for x in raw.iloc[hi]]
        ci = next(i for i, x in enumerate(h) if x in ('IDPEL', 'ID PELANGGAN', 'ID PEL'))
        dcol = next((i for i, x in enumerate(h) if x in ('TANGGAL PENGGANTIAN', 'TANGGAL PERIKSA', 'TANGGAL GANTI')), None)
        if dcol is None: dcol = next((i for i, x in enumerate(h) if 'TANGGAL' in x), None)
        icol = next((i for i, x in enumerate(h) if x == 'TANGGAL INPUT' and i != dcol), None)
        acol = next((i for i, x in enumerate(h) if x.startswith('ALASAN')), None)
        kcol = next((i for i, x in enumerate(h) if x.startswith('KETERANGAN') and dcol is not None and i > dcol), None)
        body = raw.iloc[hi + 1:]
        body = body[body[ci].astype(str).str.replace(r'\.0$', '', regex=True).str.fullmatch(r'\d{6,}')]
        for _, r in body.iterrows():
            t = tgl(r[dcol]) if dcol is not None else pd.NaT
            if pd.isna(t) and icol is not None: t = tgl(r[icol])
            al = ' '.join(str(r[c]) for c in (acol, kcol) if c is not None and str(r[c]) != 'nan').upper()
            kel = 'periksa' if s.strip().upper() == 'PERIKSA' else ('ganti_rusak' if re.search(RUSAK, al) else 'ganti_tua')
            out.append({'kategori': s.strip().upper(), 'tanggal': t, 'kel': kel,
                        'fasa': '3P' if '3 PHASA' in s.upper() else '1P'})
    return out

def olah_kontrak(folder):
    rows, kontrak = [], []
    for f in sorted(glob.glob(os.path.join(folder, '*.xlsx'))):
        nama = os.path.splitext(os.path.basename(f))[0]
        if 'PFK' in nama.upper(): continue
        m = re.search(r'(\d{4})\.P[jJ][_/ ]?(20\d\d)\s*(.*)', nama)
        if not m: print('  lewati (nama file tanpa nomor SPJ):', nama); continue
        spj, th, pel = m[1], int(m[2]), re.sub(r'^(KSO\s+)?PT\.?\s*', r'\1', m[3].strip()).title().replace('Kso ', 'KSO ')
        tarif = tarif_rab(f)
        r = pd.DataFrame(baca_kontrak(f))
        r['biaya'] = r.apply(lambda x: tarif[x.fasa] if x.kel != 'periksa' else 0, axis=1)
        r['spj'] = spj; r['tahun_kontrak'] = th
        rows.append(r)
        g = r[r.kel != 'periksa']
        kontrak.append({'kontrak': f'{spj}.Pj/{th} {pel}', 'spj': spj, 'tahun_kontrak': th, 'meter_diganti': int(len(g)),
                        'karena_rusak': int((g.kel == 'ganti_rusak').sum()),
                        'persen_rusak': round(100 * (g.kel == 'ganti_rusak').mean(), 1) if len(g) else 0,
                        'biaya_jasa_rp': int(g.biaya.sum()), 'tarif_1p': tarif['1P'], 'tarif_3p': tarif['3P']})
    g = pd.concat(rows)
    g = g[g.tanggal.notna() & g.tanggal.dt.year.isin([2025, 2026])]
    g['tahun'] = g.tanggal.dt.year; g['bulan'] = g.tanggal.dt.month
    return g, sorted(kontrak, key=lambda r: (r['tahun_kontrak'], r['kontrak']))

# ---------------------------------------------------------------- rekap
def main(eis25, eis26, folder, out='data/keluhan/ringkasan.json'):
    d, dup = olah_eis({2025: eis25, 2026: eis26})
    v = d[~d.batal]
    akhir = d.tgl.max()
    bulanan = []
    for (th, jenis, b), g in d.groupby(['tahun', 'jenis', 'bulan']):
        gv = g[~g.batal]
        bulanan.append({'tahun': int(th), 'bulan': int(b), 'jenis': jenis, 'masuk': len(g), 'batal': int(g.batal.sum()),
                        'valid': len(gv), 'lapangan': int((gv.kelompok == LAP).sum()),
                        'median_pulih_jam': round(float(gv.pulih_jam.median()), 2)})
    kategori_rows = []
    for (th, jenis), g in v.groupby(['tahun', 'jenis']):
        for (kat, kel), h in g.groupby(['kategori', 'kelompok']):
            kategori_rows.append({'tahun': int(th), 'jenis': jenis, 'kategori': kat, 'kelompok': kel, 'laporan': len(h),
                                  'persen': round(100 * len(h) / len(g), 1),
                                  'median_pulih_jam': round(float(h.pulih_jam.median()), 2) if h.pulih_jam.notna().any() else None})
    lap_bulan = [{'tahun': int(th), 'bulan': int(b), 'jenis': j, 'kategori': k, 'laporan': len(g)}
                 for (th, b, j, k), g in v[v.kelompok == LAP].groupby(['tahun', 'bulan', 'jenis', 'kategori'])]
    ringkasan = []
    for (th, jenis), g in d.groupby(['tahun', 'jenis']):
        gv = g[~g.batal]
        ringkasan.append({'tahun': int(th), 'jenis': jenis, 'awal': f'{g.tgl.min():%Y-%m-%d}', 'akhir': f'{g.tgl.max():%Y-%m-%d}',
                          'masuk': len(g), 'valid': len(gv), 'persen_batal': round(100 * g.batal.mean(), 1),
                          'persen_lapangan': round(100 * (gv.kelompok == LAP).mean(), 1),
                          'median_pulih_jam': round(float(gv.pulih_jam.median()), 2),
                          'p90_pulih_jam': round(float(gv.pulih_jam.quantile(.9)), 2), 'baris_ganda': int(dup[(th, jenis)])})
    # penggantian meter vs laporan kWh meter per bulan
    g, kontrak = olah_kontrak(folder)
    kwh = v[v.kategori == 'kWh meter bermasalah'].groupby(['tahun', 'bulan', 'jenis']).size()
    ganti = []
    for (th, b), x in g.groupby(['tahun', 'bulan']):
        ganti.append({'tahun': int(th), 'bulan': int(b),
                      'ganti_rusak': int((x.kel == 'ganti_rusak').sum()), 'ganti_tua': int((x.kel == 'ganti_tua').sum()),
                      'periksa': int((x.kel == 'periksa').sum()), 'biaya_jasa_rp': int(x.biaya.sum()),
                      'laporan_kwh_keluhan': int(kwh.get((th, b, 'Keluhan'), 0)),
                      'laporan_kwh_gangguan': int(kwh.get((th, b, 'Gangguan'), 0))})
    # per kontrak per bulan: agar dashboard bisa mengganti kontrak yang sheet-nya terbaca realtime
    gkb = [{'spj': spj, 'tahun_kontrak': int(tk), 'tahun': int(th), 'bulan': int(b),
            'ganti_rusak': int((x.kel == 'ganti_rusak').sum()), 'ganti_tua': int((x.kel == 'ganti_tua').sum()), 'biaya_jasa_rp': int(x.biaya.sum())}
           for (spj, tk, th, b), x in g[g.kel != 'periksa'].groupby(['spj', 'tahun_kontrak', 'tahun', 'bulan'])]
    data = {'versi': 3, 'ganti_kontrak_bulanan': gkb, 'dibuat': datetime.now().strftime('%Y-%m-%d %H:%M'), 'data_sampai': f'{akhir:%Y-%m-%d}',
            'bulanan': bulanan, 'kategori': kategori_rows, 'lapangan_bulanan': lap_bulan, 'ringkasan': ringkasan,
            'ganti_bulanan': ganti, 'kontrak': kontrak}
    os.makedirs(os.path.dirname(out) or '.', exist_ok=True)
    json.dump(data, open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('Tersimpan', out, '· data sampai', data['data_sampai'], '·', len(kontrak), 'kontrak')

if __name__ == '__main__':
    a = sys.argv[1:]
    if len(a) not in (3, 4): sys.exit(__doc__)
    main(*a)
