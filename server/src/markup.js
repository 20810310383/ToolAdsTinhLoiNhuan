// Phụ phí mặc định theo nền tảng, dùng khi tài khoản không cài "Hệ số chi tiêu" riêng.
export const MARKUP = { facebook: 1.111, google: 1.125 };

/** platform trống hoặc 'meta' là Facebook. */
export const markupOf = (platform) => (platform === 'google' ? MARKUP.google : MARKUP.facebook);

/**
 * Hệ số nhân vào số gốc Meta / Google, chỉ nhân đúng một lần ở nơi đọc số liệu:
 * tài khoản cài hệ số khác 1 thì dùng đúng hệ số đó (1,11 = +11%, tỷ giá USD...),
 * để 1 (mặc định) thì cộng phụ phí nền tảng.
 */
export function factorOf(account) {
  const factor = account.spendFactor || 1;
  return factor === 1 ? markupOf(account.platform) : factor;
}
