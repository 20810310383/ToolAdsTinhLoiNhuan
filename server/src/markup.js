// Phụ phí cộng vào chi tiêu khi tính giá số.
export const MARKUP = { facebook: 1.111, google: 1.125 };

/** platform trống hoặc 'meta' là Facebook. */
export const markupOf = (platform) => (platform === 'google' ? MARKUP.google : MARKUP.facebook);
