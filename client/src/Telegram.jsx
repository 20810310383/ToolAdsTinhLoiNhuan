import { useEffect, useState } from 'react';
import { api } from './api.js';
import ViewOnly from './ViewOnly.jsx';
import { useList } from './useList.js';
import Pick from './Pick.jsx';

const HOURS = Array.from({ length: 24 }, (_, h) => h);

export default function Telegram({ can }) {
  const edit = can('telegram.edit');
  const products = useList('/products');
  const [form, setForm] = useState(null);
  const [hasToken, setHasToken] = useState(false);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [bad, setBad] = useState(false);

  function load() {
    api('/me/telegram').then((t) => {
      setHasToken(t.hasToken);
      setForm({
        token: '', chatId: t.chatId || '', enabled: !!t.enabled, codes: t.codes || [],
        quietFrom: t.quietFrom ?? '', quietTo: t.quietTo ?? '', summaryHour: t.summaryHour ?? 22, alertOver: t.alertOver !== false, alertNoLead: t.alertNoLead !== false,
      });
    }).catch((e) => { setBad(true); setMessage(e.message); });
  }
  useEffect(load, []);

  if (!form) return <section className="card">{message || 'Đang tải…'}</section>;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggleCode = (c) => setForm((f) => ({
    ...f, codes: f.codes.includes(c) ? f.codes.filter((x) => x !== c) : [...f.codes, c],
  }));
  const body = () => ({
    token: form.token.trim(), chatId: form.chatId.trim(), enabled: form.enabled, codes: form.codes,
    quietFrom: form.quietFrom === '' ? null : Number(form.quietFrom),
    quietTo: form.quietTo === '' ? null : Number(form.quietTo),
    summaryHour: Number(form.summaryHour), alertOver: form.alertOver, alertNoLead: form.alertNoLead,
  });
  async function run(name, job) {
    setBusy(name); setMessage(''); setBad(false);
    try { setMessage(await job()); } catch (e) { setBad(true); setMessage(e.message); }
    setBusy('');
  }
  const save = (e) => {
    e.preventDefault();
    run('save', async () => {
      await api('/me/telegram', { method: 'PUT', body: body() });
      load();
      return 'Đã lưu cài đặt Telegram.';
    });
  };
  const test = () => run('test', async () => {
    await api('/me/telegram/test', { method: 'POST' });
    return 'Đã gửi tin thử, hãy kiểm tra Telegram.';
  });
  const hourOptions = (none) => (
    <>
      <option value="">{none}</option>
      {HOURS.map((h) => <option key={h} value={h}>{h}h</option>)}
    </>
  );

  return (
    <>
      {!edit && <ViewOnly />}
      <form className="card" onSubmit={save}>
        <fieldset className="plain-set" disabled={!edit}>
        <h3 className="card-title">Thông báo Telegram</h3>
        <p className="hint">Báo khi có lead mới (gộp theo phút, theo từng mã sản phẩm) và gửi tóm tắt lãi lỗ cuối ngày. Lead lấy từ đơn hàng (trang tính).</p>
        <div className="tg-grid">
          <label>Bot token
            <input type="password" autoComplete="off" placeholder={hasToken ? 'Đã lưu token (để trống = giữ nguyên)' : '123456789:AAF...'} value={form.token} onChange={set('token')} />
          </label>
          <label>Chat ID
            <input placeholder="123456789 hoặc -1001234567890" value={form.chatId} onChange={set('chatId')} />
          </label>
          <label>Giờ gửi tóm tắt cuối ngày
            <Pick value={form.summaryHour} onChange={set('summaryHour')}>
              <option value={-1}>Tắt</option>
              {HOURS.map((h) => <option key={h} value={h}>{h}h</option>)}
            </Pick>
          </label>
          <label>Không làm phiền từ
            <Pick value={form.quietFrom} onChange={set('quietFrom')}>{hourOptions('Không đặt')}</Pick>
          </label>
          <label>Đến
            <Pick value={form.quietTo} onChange={set('quietTo')}>{hourOptions('Không đặt')}</Pick>
          </label>
        </div>
        <h4 className="tg-sub">Mã sản phẩm cần báo <span className="hint">(không chọn = báo tất cả)</span></h4>
        <div className="tg-codes">
          {products.items.length === 0 && <span className="hint">Chưa có mã sản phẩm nào.</span>}
          {products.items.map((p) => (
            <label key={p.code} className="tg-code">
              <input type="checkbox" checked={form.codes.includes(p.code)} onChange={() => toggleCode(p.code)} /> {p.code}
            </label>
          ))}
        </div>
        <label className="tg-code tg-on">
          <input type="checkbox" checked={form.alertOver} onChange={(e) => setForm((f) => ({ ...f, alertOver: e.target.checked }))} />
          Cảnh báo khi giá số hôm nay vượt hòa vốn (từ 2 lead, nhắc lại sau 3 giờ nếu còn vượt)
        </label>
        <label className="tg-code tg-on">
          <input type="checkbox" checked={form.alertNoLead} onChange={(e) => setForm((f) => ({ ...f, alertNoLead: e.target.checked }))} />
          Cảnh báo nhóm quảng cáo đã chi bằng mức hòa vốn (hoặc 100.000đ nếu chưa có) mà chưa ra lead
        </label>
        <label className="tg-code tg-on">
          <input type="checkbox" checked={form.enabled} onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))} />
          Bật thông báo (lần đầu bật chỉ ghi nhận mốc, không báo lead cũ)
        </label>
        </fieldset>
        <div className="tg-actions">
          {edit && <button className="primary" disabled={!!busy}>{busy === 'save' ? 'Đang lưu…' : 'Lưu cài đặt'}</button>}
          {edit && <button type="button" disabled={!!busy || !hasToken} onClick={test}>{busy === 'test' ? 'Đang gửi…' : 'Gửi tin thử'}</button>}
          {message && <span className={bad ? 'error' : 'hint'}>{message}</span>}
        </div>
      </form>

      <section className="card tg-guide">
        <h3 className="card-title">Cách lấy key Telegram</h3>
        <ol>
          <li><b>Tạo bot, lấy Bot token:</b> trong Telegram tìm <b>@BotFather</b> → gửi <code>/newbot</code> → đặt tên và username (kết thúc bằng <code>bot</code>). BotFather trả về dòng dạng <code>123456789:AAF…</code>, đó là token. Giữ bí mật, đừng gửi cho ai.</li>
          <li><b>Bắt đầu với bot:</b> tìm bot vừa tạo, bấm <b>Start</b> hoặc gửi một tin bất kỳ. Nếu chưa làm bước này bot không nhắn được cho bạn.</li>
          <li><b>Lấy Chat ID cá nhân:</b> nhắn cho <b>@userinfobot</b>, nó trả về <code>Id: 123456789</code>. Hoặc mở <code>https://api.telegram.org/bot&lt;TOKEN&gt;/getUpdates</code> trên trình duyệt (thay &lt;TOKEN&gt;) và tìm <code>"chat":{'{'}"id": …</code>.</li>
          <li><b>Gửi vào nhóm:</b> thêm bot vào nhóm, gửi một tin trong nhóm, rồi mở <code>getUpdates</code> như trên. Chat ID của nhóm là số âm, thường bắt đầu bằng <code>-100…</code>.</li>
          <li><b>Dán vào form phía trên</b>, bấm <b>Lưu cài đặt</b>, rồi bấm <b>Gửi tin thử</b>. Thấy tin về Telegram là xong, sau đó tick <b>Bật thông báo</b> và lưu lại.</li>
        </ol>
      </section>
    </>
  );
}
