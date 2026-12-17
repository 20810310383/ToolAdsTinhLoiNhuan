/** Trang hướng dẫn dùng web. Đổi tên nút, mục ở đâu thì sửa lại chữ ở đây. */

const Ext = ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;

function Section({ id, title, lead, children }) {
  return (
    <section id={id} className="card guide-section">
      <h2>{title}</h2>
      {lead && <p className="lead">{lead}</p>}
      {children}
    </section>
  );
}

const Steps = ({ children }) => <ol className="steps">{children}</ol>;

function Step({ title, children }) {
  return (
    <li>
      <h3>{title}</h3>
      {children}
    </li>
  );
}

function Faq({ q, children }) {
  return (
    <details>
      <summary>{q}</summary>
      {children}
    </details>
  );
}

export default function Guide({ goTo }) {

  const contents = [
    ['bat-dau', 'Bắt đầu nhanh'],
    ['token', 'Lấy token Meta'],
    ['sheet', 'Kết nối Google Sheet'],
    ['doc-so', 'Đọc báo cáo'],
    ['loi', 'Lỗi thường gặp'],
  ];

  return (
    <div className="guide">
      <nav className="card toc" aria-label="Mục lục">
        {contents.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
      </nav>

      <Section id="bat-dau" title="Bắt đầu nhanh" lead="Web này lấy chi tiêu và số lead từ quảng cáo Facebook, rồi tự tính lãi lỗ theo từng ngày và từng chiến dịch. Bạn không phải nhập số bằng tay.">
        <Steps>
          <Step title="Cài đặt một lần">
            <p>Vào mục <b>Cài đặt</b> và làm lần lượt 5 bước: token Meta, tài khoản quảng cáo, giá hòa vốn, Google Sheet, lấy số. Cách lấy token và cài Sheet có ở hai mục bên dưới.</p>
            <button className="primary" onClick={() => goTo('setup')}>Mở mục Cài đặt</button>
          </Step>
          <Step title="Đặt tên chiến dịch có mã sản phẩm">
            <p>Ví dụ “K226 - giày nữ - 15/12” thì hệ thống tự nhận mã <code>K226</code>. Chiến dịch không có mã thì gán tay ở mục <b>Chiến dịch</b>.</p>
          </Step>
          <Step title="Xem lãi lỗ">
            <p>Vào <b>Báo cáo</b>, chọn khoảng ngày (tối đa 3 tháng), bấm <b>Lấy số mới</b>. Ô xanh là lãi, ô đỏ là lỗ. Hệ thống cũng tự cập nhật 3 ngày gần nhất, mặc định 30 phút một lần.</p>
            <p className="tip">Lần đầu hãy so một ngày với Trình quản lý quảng cáo. Số lead lệch thì đổi ô “Tính là 1 lead” ở mục <b>Tài khoản ads</b>.</p>
          </Step>
        </Steps>
      </Section>


      <Section id="token" title="Lấy token Meta" lead="Token giống như chìa khóa để web đọc số quảng cáo của bạn. Chỉ cần quyền đọc (ads_read), web không sửa được chiến dịch.">
        <p className="notice">Meta hay đổi giao diện, nên tên nút trên trang của Meta có thể khác đôi chút.</p>

        <h3 className="way">Cách 1: token dùng lâu dài (nên dùng)</h3>
        <p>Cần là quản trị viên của Trình quản lý doanh nghiệp (Business Manager) chứa tài khoản quảng cáo.</p>
        <Steps>
          <Step title="Tạo ứng dụng (app)">
            <p>Vào <Ext href="https://developers.facebook.com/apps">developers.facebook.com/apps</Ext> → <b>Tạo ứng dụng</b> → loại <b>Doanh nghiệp (Business)</b> → thêm sản phẩm <b>Marketing API</b>.</p>
          </Step>
          <Step title="Tạo người dùng hệ thống">
            <p>Vào <Ext href="https://business.facebook.com/settings">Cài đặt doanh nghiệp</Ext> → <b>Người dùng</b> → <b>Người dùng hệ thống</b> (System Users) → <b>Thêm</b>. Đặt tên, ví dụ “bao-cao-ads”.</p>
          </Step>
          <Step title="Giao quyền cho người dùng hệ thống">
            <p>Chọn người dùng vừa tạo → <b>Gán tài sản</b> (Assign assets):</p>
            <ul>
              <li><b>Tài khoản quảng cáo</b>: tích các tài khoản cần lấy số, quyền xem hiệu quả là đủ.</li>
              <li><b>Ứng dụng</b>: tích app ở bước 1.</li>
            </ul>
          </Step>
          <Step title="Tạo token">
            <p>Bấm <b>Tạo mã mới</b> (Generate new token) → chọn app → thời hạn chọn <b>Không bao giờ hết hạn</b> nếu có → tích quyền <code>ads_read</code> → <b>Tạo</b>.</p>
            <p className="tip">Meta chỉ hiện token một lần. Chép ngay và dán vào web ở bước sau. Nếu chỉ chọn được 60 ngày thì khi hết hạn phải tạo lại.</p>
          </Step>
          <Step title="Dán token vào web">
            <p>Vào <b>Cài đặt</b>, bước 1, dán token vào ô rồi lưu. Web sẽ kiểm tra và hiện các tài khoản quảng cáo đọc được.</p>
            <button className="primary" onClick={() => goTo('setup')}>Mở mục Cài đặt</button>
          </Step>
        </Steps>

        <h3 className="way">Cách 2: token thử nhanh (hết hạn sau khoảng 1–2 giờ)</h3>
        <p>Chỉ dùng để thử xem web có đọc được số không.</p>
        <ol>
          <li>Mở <Ext href="https://developers.facebook.com/tools/explorer">Graph API Explorer</Ext>.</li>
          <li>Chọn app, loại <b>User Token</b>, thêm quyền <code>ads_read</code>.</li>
          <li>Bấm <b>Generate Access Token</b>, đồng ý, chép token và dán vào web.</li>
        </ol>

        <p className="tip">
          Không quản lý được doanh nghiệp chứa tài khoản? Nhờ chủ tài khoản làm Cách 1, hoặc chia sẻ tài khoản quảng cáo cho doanh nghiệp của bạn (quyền đối tác).
          Nếu Meta báo thiếu quyền dù đã làm đủ, mở app → <b>App Review</b> xem có cần duyệt thêm quyền không.
        </p>
        <p className="notice">Token là bí mật như mật khẩu. Đừng gửi qua Zalo, Messenger hay email. Lỡ lộ thì xóa token trên Meta và tạo cái mới.</p>
      </Section>

      <Section id="sheet" title="Kết nối Google Sheet" lead="Không bắt buộc. Cài xong thì số tự chảy vào Sheet của bạn, mở bằng điện thoại cũng xem được. Mỗi người dùng một Sheet riêng.">
        <Steps>
          <Step title="Tạo Sheet và mở Apps Script">
            <p>Vào <Ext href="https://sheets.new">sheets.new</Ext> để tạo Sheet mới → menu <b>Tiện ích mở rộng</b> → <b>Apps Script</b>.</p>
          </Step>
          <Step title="Dán đoạn mã">
            <p>Trên web vào <b>Cài đặt</b>, bước 4, bấm <b>Chép đoạn mã</b> (mã bí mật đã nằm sẵn trong đó). Quay lại Apps Script, xóa hết chữ có sẵn, bấm <code>Ctrl + V</code>, bấm biểu tượng <b>Lưu</b>.</p>
            <button onClick={() => goTo('setup')}>Mở mục Cài đặt</button>
          </Step>
          <Step title="Triển khai thành ứng dụng web">
            <p>Bấm <b>Triển khai</b> → <b>Tùy chọn triển khai mới</b> → bánh răng chọn <b>Ứng dụng web</b>, rồi đặt:</p>
            <table className="guide-table">
              <tbody>
                <tr><th>Thực thi với tư cách</th><td><b>Tôi</b></td></tr>
                <tr><th>Người có quyền truy cập</th><td><b>Bất kỳ ai</b> (chọn khác thì web không gửi số vào được)</td></tr>
              </tbody>
            </table>
            <p>Bấm <b>Triển khai</b>. Google hỏi cấp quyền: chọn tài khoản của bạn. Nếu báo “Google chưa xác minh ứng dụng này”, bấm <b>Nâng cao</b> → <b>Đi tới … (không an toàn)</b> → <b>Cho phép</b>. Cảnh báo này hiện vì đoạn mã do chính bạn tự cài.</p>
          </Step>
          <Step title="Dán URL vào web">
            <p>Chép <b>URL ứng dụng web</b> (kết thúc bằng <code>/exec</code>), dán vào ô URL trên web, rồi bấm <b>Lưu Sheet</b>.</p>
          </Step>
          <Step title="Kiểm tra">
            <p>Vào <b>Báo cáo</b> → <b>Đẩy sang Google Sheet</b>. Mở Sheet sẽ thấy tab <b>Báo cáo</b>.</p>
          </Step>
        </Steps>
        <h3 className="way">Các tab trong Sheet</h3>
        <table className="guide-table">
          <tbody>
            <tr><th>Báo cáo</th><td>Ghi khi bạn bấm “Đẩy sang Google Sheet”, đúng theo bộ lọc đang xem.</td></tr>
            <tr><th>Theo ngày</th><td>Tự cập nhật, mặc định 30 ngày gần nhất.</td></tr>
            <tr><th>Hôm nay</th><td>Tự cập nhật, gộp theo sản phẩm.</td></tr>
          </tbody>
        </table>
        <p className="notice">Ba tab này bị ghi đè mỗi lần cập nhật, đừng gõ tay vào đó. Muốn tính thêm thì tạo tab khác.</p>
      </Section>

      <Section id="doc-so" title="Đọc báo cáo">
        <table className="guide-table">
          <tbody>
            <tr><th>Chi tiêu</th><td>Tiền chạy quảng cáo, đã nhân hệ số chi tiêu.</td></tr>
            <tr><th>Số lead</th><td>Số lần khách làm sự kiện được tính là lead.</td></tr>
            <tr><th>Giá số</th><td>Chi tiêu ÷ số lead. Càng thấp càng tốt.</td></tr>
            <tr><th>Hòa vốn</th><td>Giá một lead tối đa để không lỗ.</td></tr>
            <tr><th>Lãi/lead</th><td>Hòa vốn − giá số.</td></tr>
            <tr><th>Tổng lợi nhuận</th><td>Hòa vốn × số lead − chi tiêu.</td></tr>
          </tbody>
        </table>
        <div className="example">
          <b>Ví dụ:</b> hòa vốn 100.000 đ, chi 1.000.000 đ, được 20 lead. Giá số = 50.000 đ. Lãi/lead = 50.000 đ. Tổng lợi nhuận = 100.000 × 20 − 1.000.000 = <span className="gain">+1.000.000 đ</span>.
        </div>
        <ul>
          <li><b>chưa rõ</b> ở cột Mã SP: chiến dịch chưa có mã hoặc mã chưa khai giá, phần tiền này chưa tính vào lợi nhuận.</li>
          <li>Dấu <b>*</b> cạnh lợi nhuận: dòng đó có một phần chi tiêu chưa rõ hòa vốn.</li>
          <li>Ngày tính theo múi giờ của tài khoản quảng cáo. Số vài ngày gần nhất có thể còn thay đổi do Meta điều chỉnh.</li>
        </ul>
      </Section>

      <Section id="loi" title="Lỗi thường gặp" lead="Bấm vào câu hỏi để xem cách xử lý.">
        <Faq q="Báo cáo trống, không có số">
          <p>Bấm <b>Lấy số mới</b>. Vẫn trống thì kiểm tra khoảng ngày, ô “Tài khoản”, và tài khoản quảng cáo đã được thêm ở mục <b>Cài đặt</b> chưa.</p>
        </Faq>
        <Faq q="Dòng đỏ báo lỗi token hoặc không có quyền">
          <p>Token sai, hết hạn hoặc chưa được giao tài khoản quảng cáo đó. Làm lại mục <a href="#token">Lấy token Meta</a>, nhớ bước giao quyền và tích <code>ads_read</code>.</p>
        </Faq>
        <Faq q="Số lead lệch với Trình quản lý quảng cáo">
          <p>So cùng một ngày và cùng tài khoản. Sau đó đổi ô “Tính là 1 lead” ở mục <b>Tài khoản ads</b> rồi lấy số lại. Nếu dùng sự kiện từ pixel, kiểm tra pixel có ghi nhận khi khách đặt hàng.</p>
        </Faq>
        <Faq q="Không thấy nút “Đẩy sang Google Sheet”">
          <p>Bạn chưa cài Sheet. Làm theo mục <a href="#sheet">Kết nối Google Sheet</a>.</p>
        </Faq>
        <Faq q="Đẩy sang Sheet bị lỗi “Sai mã bí mật”">
          <p>Vào <b>Cài đặt</b> bước 4, bấm <b>Chép đoạn mã</b>, dán đè vào Apps Script, rồi <b>Triển khai</b> → <b>Quản lý các tùy chọn triển khai</b> → bút chì → <b>Phiên bản mới</b> → <b>Triển khai</b>. Cuối cùng dán lại URL trên web và lưu.</p>
        </Faq>
        <Faq q="Đẩy sang Sheet lỗi khác">
          <p>Kiểm tra quyền truy cập là <b>Bất kỳ ai</b> và URL kết thúc bằng <code>/exec</code>. Nếu bạn vừa sửa đoạn mã: <b>Triển khai</b> → <b>Quản lý các tùy chọn triển khai</b> → biểu tượng bút chì → chọn <b>Phiên bản mới</b> → <b>Triển khai</b>.</p>
        </Faq>
        <Faq q="Quên mật khẩu">
          <p>Nhờ người quản lý web đặt lại mật khẩu (mục Người dùng).</p>
        </Faq>
      </Section>
    </div>
  );
}
