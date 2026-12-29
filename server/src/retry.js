/**
 * Gọi ra ngoài, đứt kết nối (chưa có trả lời) thì thử lại tối đa 3 lần.
 * Chỉ dùng cho lời gọi đọc dữ liệu, gọi lại không sao. Quá giờ thì không thử lại để trang khỏi treo thêm.
 */
export async function fetchRetry(url, { timeout, fetchImpl = fetch, service, ...init }) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeout) });
    } catch (err) {
      const timedOut = err.name === 'TimeoutError';
      if (!timedOut && attempt < 3) {
        await new Promise((r) => setTimeout(r, 1000 * attempt));
        continue;
      }
      const reason = timedOut ? `quá ${timeout / 1000} giây không trả lời` : err.cause?.code || err.cause?.message || err.message;
      throw new Error(`Không kết nối được ${service} (${reason})`, { cause: err });
    }
  }
}
