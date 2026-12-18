/**
 * Dán vào Google Sheet: Tiện ích mở rộng → Apps Script.
 * Cài đặt dự án → Thuộc tính tập lệnh → thêm SHEET_SECRET (giống "Mã bí mật" đã nhập trên web).
 * Triển khai → Ứng dụng web → Thực thi: Tôi, Quyền truy cập: Bất kỳ ai → dán URL vào mục "Google Sheet" trên web (hoặc SHEET_WEBHOOK_URL trong .env).
 *
 * Trên Sheet: đổi "Từ ngày / Đến ngày" ở hàng 3 thì bảng tự lọc (hàm onEdit bên dưới), dòng TỔNG tính lại theo các dòng đang hiện.
 * Rê chuột vào ô tiêu đề, ô số hoặc dòng TỔNG (góc ô có chấm đen) để xem cách tính.
 */
var HEADERS = ['Ngày', 'Chiến dịch', 'Tk fb ads', 'Mã sản phẩm', 'Chi tiêu', 'Số lead', 'Giá số', 'Hòa vốn', 'Lợi nhuận/lead', 'Tổng lợi nhuận'];
var HEADER_NOTES = [
  'Ngày phát sinh chi tiêu (ngày/tháng/năm).',
  'Tên chiến dịch trên Meta.',
  'Tài khoản quảng cáo của chiến dịch.',
  'Mã sản phẩm nhận từ tên chiến dịch (vd. K255).',
  'Chi tiêu = chi tiêu Meta × hệ số chi tiêu của tài khoản.',
  'Số lead = số sự kiện lead mà tài khoản đã chọn (vd. Hoàn tất đăng ký).',
  'Giá số = Chi tiêu ÷ Số lead. Chưa có lead thì để trống.',
  'Giá hòa vốn của mã sản phẩm (nhập ở phần Sản phẩm trên web).',
  'Lợi nhuận/lead = Hòa vốn − Giá số.',
  'Tổng lợi nhuận = Hòa vốn × Số lead − Chi tiêu. Chưa có lead thì lỗ đúng bằng số tiền đã chi.'
];
var FIRST = 5; // dòng dữ liệu đầu tiên (1 tiêu đề, 2 cập nhật, 3 bộ lọc, 4 tên cột)

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    var secret = PropertiesService.getScriptProperties().getProperty('SHEET_SECRET');
    if (!secret || data.secret !== secret) return reply({ ok: false, error: 'Sai mã bí mật' });
    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      write(data);
    } finally {
      lock.releaseLock();
    }
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  }
}

function reply(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

// Chặn tên chiến dịch bắt đầu bằng = + - @ bị hiểu thành công thức.
function safe(value) {
  return /^[=+\-@]/.test(value) ? "'" + value : value;
}

function blank(value) {
  return value === null || value === undefined ? '' : Math.round(value);
}

// 1234567 → "1.234.567" (dùng trong chú thích khi rê chuột)
function num(value) {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

// '2026-12-18' → ngày thật (để lọc được và hiển thị dd/MM/yyyy); giá trị khác giữ nguyên.
function toDate(value) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : value;
}

function vn(value) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  return m ? m[3] + '/' + m[2] + '/' + m[1] : value;
}

function write(data) {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = book.getSheetByName(data.tab) || book.insertSheet(data.tab);
  sheet.showRows(1, sheet.getMaxRows());
  sheet.showColumns(1, sheet.getMaxColumns());
  sheet.getRange(1, 1, sheet.getMaxRows(), sheet.getMaxColumns()).breakApart().clearNote().clearDataValidations();
  sheet.clear();
  sheet.setConditionalFormatRules([]);

  var t = data.total;
  var formula = data.mode === 'formula';
  var width = HEADERS.length;
  var last = FIRST + data.rows.length - 1;
  var totalRow = last + 1;

  // Cột phụ K, L (ẩn) để dòng TỔNG tính được hòa vốn bình quân theo các dòng đang hiện.
  var values = data.rows.map(function (r, i) {
    var n = FIRST + i;
    // Chế độ công thức: Giá số, Lãi/lead, Tổng lợi nhuận do Sheet tự tính (sửa Chi tiêu, Lead, Hòa vốn là số tự đổi).
    // Dòng không có Hòa vốn (vd. gộp theo ngày) vẫn dùng số máy chủ đã tính.
    var known = r.breakeven !== null && r.breakeven !== undefined;
    return [toDate(r.date), safe(r.campaign), safe(r.account), safe(r.product), blank(r.spend), r.leads,
      formula ? '=IF(F' + n + '>0,E' + n + '/F' + n + ',"")' : blank(r.costPerLead),
      blank(r.breakeven),
      formula && known ? '=IF(AND(G' + n + '<>"",H' + n + '<>""),H' + n + '-G' + n + ',"")' : blank(r.profitPerLead),
      formula && known ? '=IF(AND(H' + n + '<>"",F' + n + '>0),H' + n + '*F' + n + '-E' + n + ',"")' : blank(r.profit),
      '=IF(H' + n + '<>"",H' + n + '*F' + n + ',0)',
      '=IF(H' + n + '<>"",F' + n + ',0)'];
  });

  // Dòng TỔNG luôn dùng SUBTOTAL(109) để chỉ cộng các dòng đang hiện sau khi lọc ngày.
  var range = function (col) { return col + FIRST + ':' + col + last; };
  values.push(['TỔNG', '', '', '',
    '=SUBTOTAL(109,' + range('E') + ')',
    '=SUBTOTAL(109,' + range('F') + ')',
    '=IF(F' + totalRow + '>0,E' + totalRow + '/F' + totalRow + ',"")',
    '=IF(SUBTOTAL(109,' + range('L') + ')>0,SUBTOTAL(109,' + range('K') + ')/SUBTOTAL(109,' + range('L') + '),"")',
    '=IF(AND(G' + totalRow + '<>"",H' + totalRow + '<>""),H' + totalRow + '-G' + totalRow + ',"")',
    '=SUBTOTAL(109,' + range('J') + ')',
    '=SUBTOTAL(109,' + range('K') + ')',
    '=SUBTOTAL(109,' + range('L') + ')']);

  var all = sheet.getRange(1, 1, totalRow, 12);
  all.setFontFamily('Arial').setFontSize(10).setVerticalAlignment('middle');
  sheet.setHiddenGridlines(true);

  // Hàng 1: tiêu đề
  sheet.getRange(1, 1, 1, width).merge()
    .setValue('BÁO CÁO HIỆU QUẢ CHIẾN DỊCH ADS  (' + vn(data.from) + ' → ' + vn(data.to) + ')')
    .setFontSize(15).setFontWeight('bold').setHorizontalAlignment('center')
    .setBackground('#1f3a5f').setFontColor('#ffffff');
  sheet.setRowHeight(1, 42);

  // Hàng 2: thời điểm cập nhật
  sheet.getRange(2, 1, 1, width).merge()
    .setValue('Cập nhật: ' + Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm'))
    .setFontStyle('italic').setFontColor('#5f6b7a');

  // Hàng 3: bộ lọc theo ngày
  var filter = sheet.getRange(3, 1, 1, width).setBackground('#eef3fb');
  sheet.getRange('A3').setValue('Từ ngày').setFontWeight('bold').setHorizontalAlignment('right');
  sheet.getRange('C3').setValue('Đến ngày').setFontWeight('bold').setHorizontalAlignment('right');
  var from = sheet.getRange('B3').setValue(toDate(data.from));
  var to = sheet.getRange('D3').setValue(toDate(data.to));
  [from, to].forEach(function (cell) {
    cell.setNumberFormat('dd/mm/yyyy').setHorizontalAlignment('center').setBackground('#ffffff').setFontWeight('bold')
      .setBorder(true, true, true, true, null, null, '#8aa4cf', SpreadsheetApp.BorderStyle.SOLID)
      .setDataValidation(SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false)
        .setHelpText('Nhập hoặc chọn ngày (ngày/tháng/năm). Xóa trống để không giới hạn.').build());
  });
  sheet.getRange('E3:J3').merge()
    .setValue('← Chọn khoảng ngày, bảng tự lọc và dòng TỔNG tính lại. Xóa trống một ô để bỏ giới hạn.')
    .setFontStyle('italic').setFontColor('#5f6b7a').setHorizontalAlignment('left');
  filter.setNote('');
  sheet.getRange('A3').setNote('Đổi ngày ở ô Từ ngày / Đến ngày để lọc bảng ngay trên Sheet. Các dòng ngoài khoảng sẽ được ẩn.');
  sheet.setRowHeight(3, 30);

  // Hàng 4: tên cột
  sheet.getRange(4, 1, 1, width).setValues([HEADERS]).setFontWeight('bold').setFontColor('#ffffff')
    .setBackground('#2f5597').setHorizontalAlignment('center').setWrap(true).setNotes([HEADER_NOTES]);
  sheet.setRowHeight(4, 34);

  // Thân bảng
  var body = sheet.getRange(FIRST, 1, values.length, 12);
  body.setValues(values);
  sheet.setRowHeights(FIRST, values.length, 28);
  sheet.getRange(FIRST, 1, values.length, 1).setNumberFormat('dd/mm/yyyy').setHorizontalAlignment('center');
  sheet.getRange(FIRST, 4, values.length, 1).setHorizontalAlignment('center');
  sheet.getRange(FIRST, 5, values.length, 6).setNumberFormat('#,##0').setHorizontalAlignment('right');
  sheet.getRange(FIRST, 2, values.length, 2).setWrap(false);

  // Dòng xen kẽ màu cho dễ đọc
  for (var i = 1; i < data.rows.length; i += 2) {
    sheet.getRange(FIRST + i, 1, 1, width).setBackground('#f5f8fc');
  }

  // Chú thích khi rê chuột: cách tính từng ô (số tại thời điểm cập nhật)
  var notes = data.rows.map(function (r) {
    var known = r.breakeven !== null && r.breakeven !== undefined;
    var cpl = r.costPerLead;
    return [
      'Chi tiêu của chiến dịch này = ' + num(r.spend) + ' (đã nhân hệ số chi tiêu của tài khoản).',
      r.leads + ' lead.',
      r.leads > 0 ? num(r.spend) + ' ÷ ' + r.leads + ' lead = ' + num(cpl) : 'Chưa có lead nên chưa tính được giá số.',
      known ? 'Giá hòa vốn của mã ' + r.product + ' = ' + num(r.breakeven) + '.' : 'Chưa khai báo giá hòa vốn cho mã sản phẩm này (vào phần Sản phẩm trên web để nhập).',
      known && r.leads > 0 && cpl !== null && cpl !== undefined ? num(r.breakeven) + ' − ' + num(cpl) + ' = ' + num(r.breakeven - cpl) : '',
      known ? num(r.breakeven) + ' × ' + r.leads + ' lead − ' + num(r.spend) + ' = ' + num(r.profit) : ''
    ];
  });
  notes.push([
    'Tổng chi tiêu các dòng đang hiện.',
    'Tổng lead các dòng đang hiện.',
    'Tổng chi tiêu ÷ Tổng lead = ' + num(t.costPerLead || 0) + ' (lúc cập nhật).',
    'Hòa vốn bình quân theo lead = Σ(Hòa vốn × Lead) ÷ Σ Lead của các dòng có giá hòa vốn.',
    'Hòa vốn bình quân − Giá số tổng.',
    'Cộng Tổng lợi nhuận của các dòng đang hiện. Đổi Từ ngày / Đến ngày để xem theo khoảng khác.'
  ]);
  sheet.getRange(FIRST, 5, values.length, 6).setNotes(notes);
  sheet.getRange(totalRow, 1).setNote('Dòng TỔNG chỉ cộng các dòng đang hiện sau khi lọc ngày.');

  // Tô xanh lãi, đỏ lỗ bằng định dạng có điều kiện để đổi theo số khi bạn sửa trên Sheet.
  var profitCols = sheet.getRange(FIRST, 9, values.length, 2);
  sheet.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenNumberGreaterThan(0).setBackground('#d9ead3').setFontColor('#1e6b2e').setRanges([profitCols]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenNumberLessThan(0).setBackground('#f4cccc').setFontColor('#a61c1c').setRanges([profitCols]).build()
  ]);

  // Dòng TỔNG
  sheet.getRange(totalRow, 1, 1, width).setFontWeight('bold').setBackground('#dbe5f1')
    .setBorder(true, null, null, null, null, null, '#1f3a5f', SpreadsheetApp.BorderStyle.SOLID_MEDIUM);

  sheet.getRange(4, 1, values.length + 1, width)
    .setBorder(true, true, true, true, true, true, '#d0d7e2', SpreadsheetApp.BorderStyle.SOLID);

  sheet.setFrozenRows(4);
  [95, 280, 190, 110, 105, 75, 95, 95, 115, 130, 10, 10].forEach(function (w, i) {
    sheet.setColumnWidth(i + 1, w);
  });
  sheet.hideColumns(11, 2);
}

/** Tự chạy khi sửa ô Từ ngày (B3) hoặc Đến ngày (D3): ẩn các dòng ngoài khoảng ngày. */
function onEdit(e) {
  var cell = e && e.range;
  if (!cell) return;
  var sheet = cell.getSheet();
  if (cell.getRow() !== 3 || (cell.getColumn() !== 2 && cell.getColumn() !== 4)) return;
  if (sheet.getRange('A3').getValue() !== 'Từ ngày') return;

  var count = sheet.getLastRow() - FIRST; // trừ dòng TỔNG
  if (count < 1) return;
  var from = sheet.getRange('B3').getValue();
  var to = sheet.getRange('D3').getValue();
  var dates = sheet.getRange(FIRST, 1, count, 1).getValues();

  sheet.showRows(FIRST, count);
  var start = 0;
  var run = 0;
  for (var i = 0; i <= dates.length; i++) {
    var d = i < dates.length ? dates[i][0] : null;
    var hide = d instanceof Date && ((from instanceof Date && d < from) || (to instanceof Date && d > to));
    if (hide) {
      if (!run) start = i;
      run++;
    } else if (run) {
      sheet.hideRows(FIRST + start, run);
      run = 0;
    }
  }
}
