/**
 * Gộp các dòng theo ngày thành 1 dòng cho mỗi nhóm QC, cộng tổng chi tiêu/lead/lợi nhuận.
 * days: dòng từng ngày (đã áp % chỉnh tay). merged: dòng gộp từ server (lấy đánh giá, CTR, CPM...).
 * Mỗi dòng trả về giữ `parts` là các dòng ngày, để sửa % vẫn lưu theo từng ngày.
 */
export function mergeDays(days, merged) {
  const byAdset = new Map();
  for (const r of days) {
    const k = `${r.owner || ''}|${r.adsetId}`; // xem gộp: tách theo người
    if (!byAdset.has(k)) byAdset.set(k, []);
    byAdset.get(k).push(r);
  }
  return merged.map((m) => {
    const parts = byAdset.get(`${m.owner || ''}|${m.adsetId}`) || [];
    const sum = (rows, k) => rows.reduce((a, r) => a + r[k], 0);
    const spend = sum(parts, 'spend');
    const leads = sum(parts, 'leads');
    const known = parts.filter((r) => r.profit !== null);
    const profit = known.length ? sum(known, 'profit') : null;
    const knownLeads = sum(known, 'leads');
    const pcts = new Set(parts.map((r) => r.profitPct));
    return {
      ...m,
      spend,
      leads,
      costPerLead: leads ? spend / leads : null,
      profit,
      profitPerLead: profit !== null && knownLeads ? profit / knownLeads : null,
      profitPct: pcts.size === 1 ? [...pcts][0] : null, // null: các ngày đang đặt % khác nhau
      parts,
    };
  });
}
