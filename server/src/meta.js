import { fetchRetry } from './retry.js';

const metaGet = (url, token, timeout, fetchImpl) => fetchRetry(url, { timeout, fetchImpl, service: 'Meta', headers: { Authorization: `Bearer ${token}` } });

/** Gọi Meta Marketing API (chỉ đọc). Token gửi qua header, không nằm trong URL. */
export async function fetchInsights({ actId, since, until, token, version, base, level = 'campaign', fetchImpl = fetch }) {
  const url = new URL(`${base}/${version}/act_${actId}/insights`);
  url.search = new URLSearchParams({
    level,
    time_increment: '1',
    time_range: JSON.stringify({ since, until }),
    fields: (level === 'adset' ? 'adset_id,adset_name,' : '') + 'campaign_id,campaign_name,spend,actions,account_currency,impressions,inline_link_clicks,frequency',
    use_unified_attribution_setting: 'true',
    limit: '500',
  });

  const rows = [];
  let next = url.toString();
  for (let page = 0; next; page += 1) {
    if (page >= 200) throw new Error('Meta trả về quá nhiều trang');
    const link = new URL(next);
    link.searchParams.delete('access_token');
    const res = await metaGet(link.toString(), token, 60000, fetchImpl);
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || body.error) {
      const e = body?.error;
      const hint = e?.code === 190 ? ' (token hết hạn hoặc sai, hãy nhập token mới)' : '';
      throw new Error(e ? `Meta lỗi ${e.code}: ${e.message}${hint}` : `Meta trả về HTTP ${res.status}`);
    }
    for (const r of body.data ?? []) {
      rows.push({
        date: r.date_start,
        campaignId: r.campaign_id,
        campaignName: r.campaign_name,
        currency: r.account_currency || '',
        adsetId: r.adset_id || '',
        adsetName: r.adset_name || '',
        spend: Number(r.spend) || 0,
        impressions: Number(r.impressions) || 0,
        clicks: Number(r.inline_link_clicks) || 0,
        frequency: Number(r.frequency) || 0,
        actions: (r.actions ?? []).map((a) => ({ type: a.action_type, value: Number(a.value) || 0 })),
      });
    }
    next = body.paging?.next;
  }
  return rows;
}

/** Các tài khoản quảng cáo mà token này xem được, để người dùng bấm chọn thay vì gõ ID. */
export async function fetchAdAccounts({ token, version, base, fetchImpl = fetch }) {
  const rows = [];
  let next = `${base}/${version}/me/adaccounts?fields=account_id,name,currency&limit=200`;
  for (let page = 0; next && page < 20; page += 1) {
    const link = new URL(next);
    link.searchParams.delete('access_token');
    const res = await metaGet(link.toString(), token, 60000, fetchImpl);
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || body.error) {
      const e = body?.error;
      const hint = e?.code === 190 ? ' (token hết hạn hoặc sai, hãy dán token mới)' : '';
      throw new Error(e ? `Meta lỗi ${e.code}: ${e.message}${hint}` : `Meta trả về HTTP ${res.status}`);
    }
    for (const a of body.data ?? []) rows.push({ actId: a.account_id, name: a.name || a.account_id, currency: a.currency || '' });
    next = body.paging?.next;
  }
  return rows;
}

/** Tiền tệ của tài khoản quảng cáo, dùng khi tài khoản chưa có số liệu nào; lỗi thì trả rỗng. */
export async function fetchCurrency({ actId, token, version, base, fetchImpl = fetch }) {
  try {
    const res = await fetchImpl(`${base}/${version}/act_${actId}?fields=currency`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
    const body = await res.json();
    return res.ok ? body?.currency || '' : '';
  } catch {
    return '';
  }
}

/** Trạng thái chạy (ACTIVE, PAUSED...) và ngân sách (đơn vị nhỏ nhất của tiền tệ) của chiến dịch hoặc nhóm quảng cáo; lỗi thì ghi log và trả phần đã lấy được, không làm hỏng đồng bộ. */
/** Các lần đổi ngân sách trong nhật ký hoạt động của tài khoản, từ mốc since (giây). Lỗi thì trả phần đã lấy được. */
export async function fetchBudgetActivities({ actId, since, token, version, base, fetchImpl = fetch }) {
  const out = [];
  const warn = (reason) => console.warn(`Không lấy được lịch sử ngân sách của act_${actId}: ${String(reason).replaceAll(token, '***')}`);
  let next = `${base}/${version}/act_${actId}/activities?fields=event_type,event_time,object_id,actor_name,extra_data&category=BUDGET&since=${since}&limit=500`;
  try {
    for (let page = 0; next && page < 10; page += 1) {
      const link = new URL(next);
      link.searchParams.delete('access_token');
      const res = await metaGet(link.toString(), token, 20000, fetchImpl);
      const body = await res.json().catch(() => null);
      if (!res.ok || !body || body.error) {
        warn(body?.error?.message || `HTTP ${res.status}`);
        break;
      }
      out.push(...(body.data ?? []));
      next = body.paging?.next;
    }
  } catch (err) {
    warn(err.message);
  }
  return out;
}

export async function fetchStatuses({ actId, level, token, version, base, fetchImpl = fetch }) {
  const edge = level === 'adset' ? 'adsets' : 'campaigns';
  const map = new Map();
  const warn = (reason) => console.warn(`Không lấy được ngân sách ${edge} của act_${actId}: ${String(reason).replaceAll(token, '***')}`);
  let next = `${base}/${version}/act_${actId}/${edge}?fields=id,name,${level === 'adset' ? 'campaign_id,learning_stage_info,' : ''}effective_status,daily_budget,lifetime_budget&limit=500`;
  try {
    for (let page = 0; next && page < 20; page += 1) {
      const link = new URL(next);
      link.searchParams.delete('access_token');
      const res = await metaGet(link.toString(), token, 60000, fetchImpl);
      const body = await res.json().catch(() => null);
      if (!res.ok || !body || body.error) {
        warn(body?.error?.message || `HTTP ${res.status}`);
        return map;
      }
      for (const r of body.data ?? []) {
        map.set(r.id, {
          name: r.name || '', campaignId: r.campaign_id || '', status: r.effective_status || '',
          daily: Number(r.daily_budget) || 0, lifetime: Number(r.lifetime_budget) || 0,
          ...(r.learning_stage_info && { learning: r.learning_stage_info.status || '', learningConversions: Number(r.learning_stage_info.conversions) || 0 }),
        });
      }
      next = body.paging?.next;
    }
    // Lấy đủ mọi trang: mục nào không có trong này là đã xóa hoặc lưu trữ.
    map.complete = !next;
  } catch (err) {
    warn(err.message);
    return map;
  }
  return map;
}
