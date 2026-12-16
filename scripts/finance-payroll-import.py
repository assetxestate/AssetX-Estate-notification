# -*- coding: utf-8 -*-
"""อ่าน "รายงานจ่ายเงินเดือน" รายเดือนของเจ้าของ (Google Sheets ส่งออกเป็น .xlsx) ให้เป็นยอดรวมรายเดือนสำหรับหน้า /finance

    python -I scripts/finance-payroll-import.py <โฟลเดอร์ที่มี .xlsx (ค้นทุกโฟลเดอร์ย่อย)> <ไฟล์ออก .json> [--booked-through YYYY-MM] [--in-pnl YYYY-MM:YYYY-MM]

เหตุผล: ค่าจ้างพนักงานไม่ได้ลงใน FlowAccount (เจ้าของแจ้ง 14 ธ.ค. 2569) แต่อยู่ในไฟล์แยก หน้า รายได้สุทธิ จึงต้องหักจากไฟล์นี้
กติกา:
- อ่านในเครื่องเท่านั้น ไฟล์ต้นทางมีชื่อพนักงานและเลขบัญชี ห้ามเอาไฟล์ต้นทางและไฟล์ออกเข้า git (วางใน .local/finance/)
- ไฟล์ออกมีแค่ยอดรวมรายเดือน (จำนวนคน · เงินเดือน · OT · เงินได้อื่น · รวมรายได้ · ประกันสังคมส่วนพนักงาน · ภ.ง.ด.1 · หักอื่น · จ่ายสุทธิ)
  ไม่มีชื่อ ตำแหน่ง เลขบัญชี หรือยอดรายคน
- ตัวเลขทุกตัวมาจากไฟล์ ไม่ประมาณ: แถว "รวมเป็นจำนวนเงิน" ต้องเท่าผลบวกของแถวพนักงาน และต้องตรงกับยอดในหัวรายงาน ไม่ตรง = หยุด ไม่เขียนไฟล์
- หน้าเว็บหักค่าจ้างด้วย "จ่ายสุทธิ" (net) ของเดือนนั้น (เจ้าของสั่ง 15 ธ.ค. 2569): ประกันสังคมส่วนพนักงานและ ภ.ง.ด.1 ที่หักไว้ไม่เอามาคิด
  เพราะใบนำส่ง (53012.01 ทั้งส่วนพนักงานและนายจ้าง · ภ.ง.ด.1 ใน 53739) อยู่ใน FlowAccount ทุกเดือนแล้ว · ไฟล์ออกยังเก็บ gross/ปกส./ภ.ง.ด.1 ไว้ให้ดูเทียบ
- --booked-through YYYY-MM = เดือนที่ FlowAccount ลงเงินเดือนไว้แล้วผ่านระบบเงินเดือนของ FlowAccount (ดูจากสมุดรายวัน JV "เงินเดือนค้างจ่าย")
  เดือนเหล่านั้นได้ booked_in_flowaccount=true และ flowaccount_salary=gross เพื่อให้หน้าเว็บไม่นับซ้ำเมื่อหักตามงบกำไรขาดทุน
- --in-pnl YYYY-MM:YYYY-MM (16 ธ.ค. 2569) = เดือนที่งบของ FlowAccount มีค่าใช้จ่ายเงินเดือนครบและถูกต้องแล้ว: โมดูลเงินเดือนลงงวดไว้
  และ JV ปรับปรุงให้ใบนำส่งประกันสังคม/ภ.ง.ด.1 ของงวดนั้นล้างหนี้สินแทนการเป็นค่าใช้จ่ายอนุมัติแล้ว → in_pnl=true
  หน้าเว็บโหมดหักตามงบใช้ยอดในงบตรง ๆ (ไม่หักจากไฟล์ ไม่หักออกจากงบ) · ใส่ธงนี้ก่อน JV ปรับปรุงอนุมัติ = งบยังนับส่วนที่หักไว้ซ้ำ ห้ามทำ
  เดือนในช่วงนี้นับเป็นเดือนที่ลงแล้ว (booked) ด้วยเสมอ
- เดือนที่วันจ่ายยังไม่ถึง (ไฟล์เตรียมล่วงหน้า) ยังอยู่ในไฟล์ออก แต่หน้าเว็บจะนับเฉพาะเดือนที่วันจ่ายผ่านแล้ว
"""
import json
import re
import sys
from datetime import date, datetime
from pathlib import Path

from openpyxl import load_workbook

sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

THAI_MONTHS = {
    'มกราคม': 1, 'กุมภาพันธ์': 2, 'มีนาคม': 3, 'เมษายน': 4, 'พฤษภาคม': 5, 'มิถุนายน': 6,
    'กรกฎาคม': 7, 'สิงหาคม': 8, 'กันยายน': 9, 'ตุลาคม': 10, 'พฤศจิกายน': 11, 'ธันวาคม': 12,
}
NUM_COLS = {  # คอลัมน์ตัวเลขในตารางพนักงาน (ตามหัวตารางของไฟล์)
    'D': 'salary', 'E': 'ot', 'F': 'other_income', 'G': 'gross',
    'H': 'sso_employee', 'I': 'pnd1', 'J': 'other_deductions', 'K': 'deductions', 'L': 'net',
}


THAI_MONTH_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']


def thai_month(ym):
    """'2026-01' → 'ม.ค. 69' (พ.ศ. สองหลัก ตามที่หน้าเว็บใช้)"""
    y, m = int(ym[:4]), int(ym[5:7])
    return f'{THAI_MONTH_SHORT[m - 1]} {(y + 543) % 100:02d}'


def thai_date(iso):
    """'2025-01-30' → '30 ม.ค. 68'"""
    return f'{int(iso[8:10])} {thai_month(iso[:7])}'


def die(msg):
    print(f'หยุด: {msg}', file=sys.stderr)
    sys.exit(1)


def num(v):
    if v is None or v == '':
        return 0.0
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).replace(',', '').strip()
    return float(s) if s else 0.0


def r2(x):
    return round(x + 0.0, 2)


def parse_thai_date(text):
    m = re.search(r'(\d{2})/(\d{2})/(\d{4})', str(text))
    if not m:
        return None
    d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if y > 2400:  # พ.ศ.
        y -= 543
    return date(y, mo, d).isoformat()


def find_cell(ws, pattern):
    """คืน (row, col) ของเซลล์แรกที่ข้อความตรงกับ pattern"""
    rx = re.compile(pattern)
    for row in ws.iter_rows():
        for c in row:
            if isinstance(c.value, str) and rx.search(c.value):
                return c.row, c.column
    return None


def parse_file(path: Path):
    wb = load_workbook(path, data_only=True)
    ws = wb.worksheets[0]
    text_all = ' '.join(str(c.value) for row in ws.iter_rows(max_row=6) for c in row if isinstance(c.value, str))

    def label_value(pattern):
        pos = find_cell(ws, pattern)
        if not pos:
            return None
        row, col = pos
        return ws.cell(row=row, column=col + 1).value

    period_text = label_value(r'ช่วงวันที่')
    pay_text = label_value(r'วันที่จ่ายชำระ')
    dates = re.findall(r'\d{2}/\d{2}/\d{4}', str(period_text or ''))
    period_start = parse_thai_date(dates[0]) if len(dates) >= 1 else None
    period_end = parse_thai_date(dates[1]) if len(dates) >= 2 else None
    pay_date = parse_thai_date(pay_text)
    if not (period_start and period_end and pay_date):
        die(f'{path.name}: อ่านช่วงวันที่/วันที่จ่ายไม่ได้')

    # เดือน = เดือนของช่วงวันที่ (ตัวเลข เชื่อถือได้กว่าชื่อเดือนไทยที่สะกดต่างกันได้ เช่น "กรกฏาคม")
    month = period_start[:7]
    if period_end[:7] != month:
        die(f'{path.name}: ช่วงวันที่คร่อมสองเดือน {period_start} - {period_end}')
    m = re.search(r'ณ\s+เดือน\s+(\S+)\s+(\d{4})', text_all)
    if m and m.group(1) in THAI_MONTHS:
        year = int(m.group(2)) - (543 if int(m.group(2)) > 2400 else 0)
        if f'{year:04d}-{THAI_MONTHS[m.group(1)]:02d}' != month:
            die(f'{path.name}: เดือนในหัวรายงานไม่ตรงช่วงวันที่ {month}')
    fm = re.search(r'(\d{2})[_/](\d{4})', path.stem)  # เดือนในชื่อไฟล์ต้องตรงด้วย
    if fm and f'{int(fm.group(2)):04d}-{int(fm.group(1)):02d}' != month:
        die(f'{path.name}: เดือนในชื่อไฟล์ไม่ตรงช่วงวันที่ {month}')

    header = {
        'net': r2(num(label_value(r'จำนวนเงินชำระพนักงานทั้งหมด'))),
        'sso': r2(num(label_value(r'จำนวนเงินประกันสังคมที่นำส่ง'))),
        'pnd1': r2(num(label_value(r'ภาษีเงินได้ \(ภ\.ง\.ด 1\) ที่ต้องนำส่ง'))),
    }

    # ตารางพนักงาน: หัวตาราง "ชื่อ - นามสกุล" → แถวข้อมูลเริ่มถัดไป 2 แถว จนถึง "รวมเป็นจำนวนเงิน"
    pos = find_cell(ws, r'^ชื่อ\s*-\s*นามสกุล')
    if not pos:
        die(f'{path.name}: ไม่พบหัวตารางพนักงาน')
    head_row = pos[0]
    rows, total_row = [], None
    for r in range(head_row + 2, ws.max_row + 1):
        a = ws.cell(row=r, column=1).value
        if isinstance(a, str) and a.strip().startswith('รวมเป็นจำนวนเงิน'):
            total_row = r
            break
        if a in (None, '') and ws.cell(row=r, column=2).value in (None, ''):
            continue
        rows.append({k: num(ws[f'{col}{r}'].value) for col, k in NUM_COLS.items()})
    if total_row is None:
        die(f'{path.name}: ไม่พบแถวรวมเป็นจำนวนเงิน')
    totals = {k: r2(num(ws[f'{col}{total_row}'].value)) for col, k in NUM_COLS.items()}

    # ด่านตรวจ: ผลบวกรายคน = แถวรวม · แถวรวม = หัวรายงาน · โครงสร้างคอลัมน์สอดคล้อง
    for k in NUM_COLS.values():
        s = r2(sum(x[k] for x in rows))
        if abs(s - totals[k]) > 0.005:
            die(f'{path.name}: ผลบวกรายคนของ {k} = {s} ไม่เท่าแถวรวม {totals[k]}')
    if abs(totals['net'] - header['net']) > 0.005:
        die(f'{path.name}: จ่ายสุทธิในตาราง {totals["net"]} ไม่เท่าหัวรายงาน {header["net"]}')
    if abs(totals['sso_employee'] - header['sso']) > 0.005:
        die(f'{path.name}: ประกันสังคมในตาราง {totals["sso_employee"]} ไม่เท่าหัวรายงาน {header["sso"]}')
    if abs(totals['pnd1'] - header['pnd1']) > 0.005:
        die(f'{path.name}: ภ.ง.ด.1 ในตาราง {totals["pnd1"]} ไม่เท่าหัวรายงาน {header["pnd1"]}')
    if abs((totals['salary'] + totals['ot'] + totals['other_income']) - totals['gross']) > 0.005:
        die(f'{path.name}: เงินเดือน+OT+เงินได้อื่น ไม่เท่ารวมรายได้')
    if abs((totals['sso_employee'] + totals['pnd1'] + totals['other_deductions']) - totals['deductions']) > 0.005:
        die(f'{path.name}: รายการหักรวมไม่ตรง')
    if abs((totals['gross'] - totals['deductions']) - totals['net']) > 0.005:
        die(f'{path.name}: รวมรายได้ − รายการหัก ไม่เท่าจ่ายสุทธิ')

    return {
        'month': month,
        'period_start': period_start,
        'period_end': period_end,
        'pay_date': pay_date,
        'headcount': len(rows),
        **totals,
        'file': path.name,
    }


def main(argv):
    if len(argv) < 2:
        die('ใช้: python -I scripts/finance-payroll-import.py <โฟลเดอร์> <ไฟล์ออก.json> [--booked-through YYYY-MM] [--in-pnl YYYY-MM:YYYY-MM]')
    folder, out = Path(argv[0]), Path(argv[1])
    booked_through = None
    if '--booked-through' in argv:
        booked_through = argv[argv.index('--booked-through') + 1]
        if not re.fullmatch(r'\d{4}-\d{2}', booked_through):
            die('--booked-through ต้องเป็น YYYY-MM')
    in_pnl = None
    if '--in-pnl' in argv:
        raw = argv[argv.index('--in-pnl') + 1]
        m = re.fullmatch(r'(\d{4}-\d{2}):(\d{4}-\d{2})', raw)
        if not m or m.group(1) > m.group(2):
            die('--in-pnl ต้องเป็น YYYY-MM:YYYY-MM (เดือนแรก:เดือนสุดท้าย)')
        in_pnl = {'from': m.group(1), 'to': m.group(2)}
    files = sorted(p for p in folder.rglob('*.xlsx') if not p.name.startswith('~$'))
    if not files:
        die(f'ไม่พบ .xlsx ใน {folder}')
    months = []
    seen = set()
    warnings = []
    for p in files:
        row = parse_file(p)
        if row['month'] in seen:
            die(f'{p.name}: เดือน {row["month"]} ซ้ำกับไฟล์อื่น')
        seen.add(row['month'])
        # วันจ่ายควรอยู่ในเดือนเดียวกับงวด (หรือเดือนถัดไป) — ผิดจากนี้มักเป็นพิมพ์ผิดในไฟล์ต้นทาง เตือนแต่ไม่แก้ให้
        pay_month = row['pay_date'][:7]
        y, mo = int(row['month'][:4]), int(row['month'][5:])
        next_month = f'{y + (1 if mo == 12 else 0):04d}-{(1 if mo == 12 else mo + 1):02d}'
        if pay_month not in (row['month'], next_month):
            # ข้อความสั้น (เจ้าของขอ 15 ธ.ค. 2569) — หน้าเว็บแสดงตรง ๆ ไม่ต้องบอกชื่อไฟล์
            warnings.append(f'{thai_month(row["month"])} วันจ่ายในไฟล์เป็น {thai_date(row["pay_date"])} ไม่ตรงเดือน (ใช้ตามที่เขียน)')
        in_range = bool(in_pnl and in_pnl['from'] <= row['month'] <= in_pnl['to'])
        booked = bool(booked_through and row['month'] <= booked_through) or in_range
        row['booked_in_flowaccount'] = booked
        row['flowaccount_salary'] = row['gross'] if booked else 0.0
        row['in_pnl'] = in_range
        months.append(row)
    months.sort(key=lambda r: r['month'])

    payload = {
        'version': 1,
        'kind': 'payroll',
        'generated_at': datetime.now().astimezone().isoformat(timespec='seconds'),
        'source': 'รายงานจ่ายเงินเดือนรายเดือนของบริษัท (ไฟล์แยกนอก FlowAccount · ส่งออกจาก Google Sheets เป็น xlsx) · ยอดรวมรายเดือน ไม่มีข้อมูลรายคน',
        'expense_basis': 'net',
        'booked_through': booked_through,
        'in_pnl': in_pnl,
        'months': months,
        'warnings': warnings,
        'reported': {
            'months': len(months),
            'gross_total': r2(sum(m['gross'] for m in months)),
            'net_total': r2(sum(m['net'] for m in months)),
        },
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')

    print(f'อ่าน {len(months)} เดือน → {out}')
    print(f'{"เดือน":8} {"คน":>3} {"เงินเดือน":>11} {"OT":>8} {"อื่น":>8} {"รวมรายได้":>11} {"ปกส.":>7} {"ภงด.1":>7} {"จ่ายสุทธิ":>11}  วันจ่าย     FlowAccount')
    for m in months:
        print(f'{m["month"]:8} {m["headcount"]:>3} {m["salary"]:>11,.2f} {m["ot"]:>8,.2f} {m["other_income"]:>8,.2f} {m["gross"]:>11,.2f} {m["sso_employee"]:>7,.2f} {m["pnd1"]:>7,.2f} {m["net"]:>11,.2f}  {m["pay_date"]}  {"ในงบ" if m["in_pnl"] else ("ลงแล้ว" if m["booked_in_flowaccount"] else "-")}')
    print(f'รวมรายได้ทุกเดือน {payload["reported"]["gross_total"]:,.2f} · จ่ายสุทธิ {payload["reported"]["net_total"]:,.2f}')
    if warnings:
        print(f'ข้อสังเกต {len(warnings)} ข้อ (เก็บไว้ในไฟล์ด้วย หน้าเว็บจะแสดง):')
        for w in warnings:
            print(f'  ! {w}')


if __name__ == '__main__':
    main(sys.argv[1:])
