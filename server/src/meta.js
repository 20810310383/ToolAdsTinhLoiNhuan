/** Gọi Meta Marketing API (chỉ đọc). Token gửi qua header, không nằm trong URL. */
export async function fetchInsights({ actId, since, until, token, version, base, fetchImpl = fetch }) {
  const url = new URL(`${base}/${version}/act_${actId}/insights`);
  url.search = new URLSearchParams({
    level: 'campaign',
    time_increment: '1',
    time_range: JSON.stringify({ since, until }),
    fields: 'campaign_id,campaign_name,spend,actions,account_currency',
    use_unified_attribution_setting: 'true',
    limit: '500',
  });

  const rows = [];
  let next = url.toString();
  for (let page = 0; next; page += 1) {
    if (page >= 200) throw new Error('Meta trả về quá nhiều trang');
    const link = new URL(next);
    link.searchParams.delete('access_token');
    const res = await fetchImpl(link.toString(), {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(60000),
    });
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
        spend: Number(r.spend) || 0,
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
    const res = await fetchImpl(link.toString(), {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(60000),
    });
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
