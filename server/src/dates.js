const vn = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });

export const today = () => vn.format(new Date());

export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const isDate = (s) =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && addDays(s, 0) === s;

/** Chia khoảng ngày thành các đoạn tối đa `size` ngày (tránh Meta từ chối truy vấn quá lớn). */
export function chunks(since, until, size = 30) {
  const out = [];
  for (let from = since; from <= until; from = addDays(from, size)) {
    const to = addDays(from, size - 1);
    out.push({ since: from, until: to < until ? to : until });
  }
  return out;
}
