/**
 * Dán vào Google Sheet: Tiện ích mở rộng → Apps Script.
 * Cài đặt dự án → Thuộc tính tập lệnh → thêm SHEET_SECRET (giống "Mã bí mật" đã nhập trên web).
 * Triển khai → Ứng dụng web → Thực thi: Tôi, Quyền truy cập: Bất kỳ ai → dán URL vào mục "Google Sheet" trên web (hoặc SHEET_WEBHOOK_URL trong .env).
 */
var HEADERS = ['Ngày', 'Chiến dịch', 'Tk fb ads', 'Mã sản phẩm', 'Chi tiêu', 'Số lead', 'Giá số', 'Hòa vốn', 'Lợi nhuận/lead', 'Tổng lợi nhuận'];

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

// data.mode: 'server' (số cố định, máy chủ tính) hoặc 'formula' (Sheet tự tính bằng công thức).
// Chặn tên chiến dịch bắt đầu bằng = + - @ bị hiểu thành công thức.
function safe(value) {
  return /^[=+\-@]/.test(value) ? "'" + value : value;
}

function blank(value) {
  return value === null || value === undefined ? '' : Math.round(value);
}

function write(data) {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = book.getSheetByName(data.tab) || book.insertSheet(data.tab);
  sheet.clear();
  sheet.setConditionalFormatRules([]);

  var t = data.total;
  var formula = data.mode === 'formula';
  var first = 4;
  var values = data.rows.map(function (r, i) {
    var n = first + i;
    // Chế độ công thức: Giá số, Lãi/lead, Tổng lợi nhuận do Sheet tự tính (sửa Chi tiêu, Lead, Hòa vốn là số tự đổi).
    // Dòng không có Hòa vốn (vd. gộp theo ngày) vẫn dùng số máy chủ đã tính.
    var known = r.breakeven !== null && r.breakeven !== undefined;
    return [r.date, safe(r.campaign), safe(r.account), safe(r.product), blank(r.spend), r.leads,
      formula ? '=IF(F' + n + '>0,E' + n + '/F' + n + ',"")' : blank(r.costPerLead),
      blank(r.breakeven),
      formula && known ? '=IF(AND(G' + n + '<>"",H' + n + '<>""),H' + n + '-G' + n + ',"")' : blank(r.profitPerLead),
      formula && known ? '=IF(AND(H' + n + '<>"",F' + n + '>0),H' + n + '*F' + n + '-E' + n + ',"")' : blank(r.profit)];
  });
  var last = first + values.length - 1;
  var totalRow = last + 1;
  values.push(['TỔNG', '', '', '',
    formula ? '=SUM(E' + first + ':E' + last + ')' : blank(t.spend),
    formula ? '=SUM(F' + first + ':F' + last + ')' : t.leads,
    formula ? '=IF(F' + totalRow + '>0,E' + totalRow + '/F' + totalRow + ',"")' : blank(t.costPerLead),
    '', blank(t.profitPerLead),
    formula ? '=SUM(J' + first + ':J' + last + ')' : blank(t.profit)]);

  sheet.getRange(1, 1, 1, HEADERS.length).merge()
    .setValue('BÁO CÁO HIỆU QUẢ CHIẾN DỊCH ADS  (' + data.from + ' → ' + data.to + ')')
    .setFontSize(15).setFontWeight('bold').setHorizontalAlignment('center')
    .setBackground('#1f3a5f').setFontColor('#ffffff');
  sheet.getRange(2, 1).setValue('Cập nhật: ' + Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm')).setFontStyle('italic');
  sheet.getRange(3, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold').setBackground('#dbe5f1').setWrap(true);

  var body = sheet.getRange(4, 1, values.length, HEADERS.length);
  body.setValues(values);
  sheet.getRange(4, 5, values.length, 1).setNumberFormat('#,##0');
  sheet.getRange(4, 7, values.length, 4).setNumberFormat('#,##0');

  // Tô xanh lãi, đỏ lỗ bằng định dạng có điều kiện để đổi theo số khi bạn sửa trên Sheet.
  var profitCols = sheet.getRange(4, 9, values.length, 2);
  sheet.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenNumberGreaterThanOrEqualTo(0).setBackground('#d9ead3').setRanges([profitCols]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenNumberLessThan(0).setBackground('#f4cccc').setRanges([profitCols]).build()
  ]);
  sheet.getRange(3 + values.length, 1, 1, HEADERS.length).setFontWeight('bold').setBorder(true, null, true, null, null, null);
  sheet.getRange(3, 1, values.length + 1, HEADERS.length).setBorder(true, true, true, true, true, true, '#c0c0c0', SpreadsheetApp.BorderStyle.SOLID);

  sheet.setFrozenRows(3);
  [90, 260, 140, 110, 100, 70, 90, 90, 110, 120].forEach(function (width, i) {
    sheet.setColumnWidth(i + 1, width);
  });
}
