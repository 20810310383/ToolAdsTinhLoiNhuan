// Cột "Phân phối" trên bảng báo cáo: trạng thái hiện tại (không theo ngày) của nhóm QC / chiến dịch.
// state: active | learning | limited | issue | processing | off. null = chưa đồng bộ được trạng thái.

const OFF = { PAUSED: '', CAMPAIGN_PAUSED: 'Chiến dịch đang tắt', ADSET_PAUSED: 'Nhóm quảng cáo đang tắt', ARCHIVED: 'Đã lưu trữ', DELETED: 'Đã xóa' };

const learner = (a) => ({ id: a.adsetId, name: a.name || a.adsetId, conversions: a.learningConversions || 0 });

function fromStatus(status) {
  if (!status) return null;
  if (status === 'ACTIVE') return { state: 'active' };
  if (status === 'WITH_ISSUES') return { state: 'issue' };
  if (status === 'IN_PROCESS') return { state: 'processing' };
  return { state: 'off', reason: OFF[status] ?? '' };
}

export function adsetDelivery(adset, campaign) {
  const parent = fromStatus(campaign?.status);
  if (parent?.state === 'off') return { state: 'off', reason: parent.reason || 'Chiến dịch đang tắt' };
  const own = fromStatus(adset?.status);
  if (own?.state !== 'active') return own;
  if (adset.learningStatus === 'LEARNING') return { state: 'learning', adsets: [learner(adset)] };
  if (adset.learningStatus === 'FAIL') return { state: 'limited', adsets: [learner(adset)] };
  return own;
}

// Chiến dịch không có giai đoạn máy học riêng: lấy từ các nhóm QC đang chạy bên trong.
export function campaignDelivery(campaign, adsets = []) {
  const own = fromStatus(campaign?.status);
  if (own && own.state !== 'active') return own;
  const running = adsets.filter((a) => a.status === 'ACTIVE');
  for (const [status, state] of [['LEARNING', 'learning'], ['FAIL', 'limited']]) {
    const hit = running.filter((a) => a.learningStatus === status);
    if (hit.length) return { state, adsets: hit.map(learner) };
  }
  if (own && !running.length && adsets.length && adsets.every((a) => fromStatus(a.status)?.state === 'off')) return { state: 'off', reason: 'Không có nhóm quảng cáo nào đang chạy' };
  return own;
}
