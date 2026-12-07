"""Peta IDPEL -> jenis/fasa, tahun buat & merk meter LAMA (dari DIL awal, cadangan DIL akhir).

Dipakai dashboard untuk sumber tanpa kolom kategori/meter lama (sheet FSO Yantek).
Hasil: data/dil/pelanggan.enc (terenkripsi kunci data dashboard; env DASH_KUNCI).
  DASH_KUNCI=... python3 tools/peta_pelanggan.py DIL_awal.xlsx DIL_akhir.xlsx
"""
import os, re, sys
from python_calamine import CalamineWorkbook
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kunci_dashboard import enkrip, kunci_dari

DAYA_3F = {6600, 10600, 13200, 16500, 23000, 33000}
KNOWN = ['SMART', 'ITRON', 'HEXING', 'MELCOINDA', 'METBELOSA', 'WASION', 'OTHO', 'SANXING', 'LANDIS', 'GLOMET', 'EDMI', 'SCHLUMBERGER', 'FUJI', 'STAR',
         'INHEMETER', 'HOLLEY', 'KAIFA', 'LINYANG', 'CONLOG', 'ACTARIS', 'ELSTER', 'MITSUBISHI', 'MIZUMI', 'BRANSTEN', 'TRIO', 'SMAR']


def merk(m):
    t = re.sub(r'\s+', ' ', re.sub(r'[^A-Z0-9 ]', ' ', str(m or '').upper())).strip()
    if not t or t.replace(' ', '').isdigit():
        return 'Tidak terbaca'
    flat = t.replace(' ', '')
    for k in KNOWN:
        if flat.startswith(k):
            return 'SMART METER' if k in ('SMART', 'SMAR') else k
    return t.split(' ')[0]


def baca(p):
    wb = CalamineWorkbook.from_path(p)
    it = wb.get_sheet_by_name(wb.sheet_names[0]).iter_rows()
    h = next(it)
    ix = [h.index(c) for c in ('IDPEL', 'JENISLAYANAN', 'DAYA', 'TAHUN_BUAT_METER_KWH', 'MERK_METER_KWH')]
    out = {}
    for r in it:
        try:
            i = int(str(r[ix[0]]).split('.')[0].strip())
        except ValueError:
            continue
        out[i] = [r[k] for k in ix[1:]]
    return out


def main(f_awal, f_akhir):
    peta = baca(f_akhir)
    peta.update(baca(f_awal))  # meter lama: utamakan DIL awal
    ids = sorted(peta)
    merks = {}
    jf, th, mk, deltas, prev = [], [], [], [], 0
    for i in ids:
        j, d, t, m = peta[i]
        try:
            d = int(float(d))
        except (TypeError, ValueError):
            d = 0
        f = '3' if d in DAYA_3F or d > 11000 else '1'
        jf.append(('K' if str(j).upper().startswith('PASKA') else 'R') + f)
        try:
            t = int(float(t))
        except (TypeError, ValueError):
            t = 0
        th.append(chr(48 + t - 1950) if 1950 <= t <= 2030 else '!')
        nm = merk(m)
        if nm not in merks and len(merks) < 70:
            merks[nm] = len(merks)
        mk.append(chr(48 + merks.get(nm, merks.setdefault('LAINNYA', len(merks)) if len(merks) < 71 else 0)))
        deltas.append(format(i - prev, 'x')); prev = i
    data = {'id': ','.join(deltas), 'jf': ''.join(jf), 'th': ''.join(th), 'mk': ''.join(mk), 'merk': list(merks)}
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'dil', 'pelanggan.enc')
    enkrip(kunci_dari(os.environ['DASH_KUNCI']), data, out)
    print('Tersimpan', os.path.normpath(out), len(ids), 'IDPEL,', os.path.getsize(out), 'byte')


if __name__ == '__main__':
    main(*sys.argv[1:3])
