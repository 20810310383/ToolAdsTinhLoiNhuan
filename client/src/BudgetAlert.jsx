import { useEffect, useState } from 'react';
import { AlertOutlined, BellOutlined, CheckCircleFilled, CheckOutlined, ExclamationCircleFilled, MailOutlined, SaveOutlined, SendOutlined, TeamOutlined } from '@ant-design/icons';
import { Alert, Button, ConfigProvider, Skeleton, Switch, Tag, message } from 'antd';
import MoneyInput from './MoneyInput.jsx';
import { api, money } from './api.js';
import { THEME } from './theme.js';

const PRESETS = [3000000, 5000000, 10000000, 20000000];
const GOOGLE_PRESETS = [10000000, 20000000, 30000000, 50000000];
const MIN = 1000;
// Số phút giữa hai lần nhắc; 1 = mỗi lần kiểm tra, 0 = chỉ báo một lần. Khớp với REPEATS ở máy chủ.
const REPEATS = [1, 5, 10, 30, 60, 0];
const repeatLabel = (r) => (r === 0 ? 'Không nhắc' : r === 1 ? 'Mỗi lần kiểm tra' : `${r} phút`);

// Cảnh báo hạn mức ngân sách, chỉ admin thấy. Meta và Google Ads mỗi bên một hạn mức, chung cho mọi thành viên.
export default function BudgetAlert({ goTo }) {
  const [saved, setSaved] = useState(null);
  const [limit, setLimit] = useState('');
  const [googleLimit, setGoogleLimit] = useState('');
  const [token, setToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [toast, holder] = message.useMessage();

  useEffect(() => { api('/budget-alert').then((d) => { setSaved(d); setLimit(String(d.limit)); setGoogleLimit(String(d.googleLimit)); setChatId(d.mine.chatId); setEmail(d.mine.email || ''); }).catch((e) => setError(e.status === 404 ? 'Máy chủ đang chạy bản cũ nên chưa có mục này. Hãy khởi động lại máy chủ rồi tải lại trang.' : e.message)); }, []);

  const value = Number(limit) || 0;
  const valid = value >= MIN;
  const applied = saved?.enabled && value === saved.limit;
  const googleValue = Number(googleLimit) || 0;
  const googleValid = googleValue >= MIN;
  const googleApplied = saved?.enabled && googleValue === saved.googleLimit;
  const tgDirty = saved && (token.trim() || chatId.trim() !== saved.mine.chatId || email.trim() !== (saved.mine.email || ''));
  const connected = saved && (((saved.mine.hasToken || token.trim()) && chatId.trim()) || email.trim());
  const tg = { token: token.trim(), chatId: chatId.trim(), email: email.trim() };
  const ready = saved?.admins.filter((a) => a.ready) ?? [];

  // Mỗi phần lưu riêng, nên lưu phần này không làm mất số đang gõ dở ở phần kia.
  async function put(kind, body, done) {
    setBusy(kind);
    try {
      const d = await api('/budget-alert', { method: 'PUT', body });
      setSaved(d);
      toast.success(done(d));
      return d;
    } catch (e) { toast.error(e.message); return null; } finally { setBusy(''); }
  }
  const applyAll = (e) => {
    e.preventDefault();
    if (valid && !applied && !busy) put('limit', { enabled: true, limit: value }, (d) => `Đã áp dụng hạn mức ${money(d.limit)}đ cho tất cả ${d.members} thành viên`);
  };
  const applyGoogle = (e) => {
    e.preventDefault();
    if (googleValid && !googleApplied && !busy) put('google', { enabled: true, googleLimit: googleValue }, (d) => `Đã áp dụng hạn mức Google Ads ${money(d.googleLimit)}đ cho tất cả ${d.members} thành viên`);
  };
  const toggle = (on) => put('switch', { enabled: on }, (d) => (on ? `Đã bật, cảnh báo khi ngân sách vượt ${money(d.limit)}đ (Meta) và ${money(d.googleLimit)}đ (Google Ads)` : 'Đã tắt cảnh báo ngân sách'));
  const pickRepeat = (r) => r !== saved.repeat && put('repeat', { repeat: r }, () => (r ? `Còn vượt thì nhắc lại: ${repeatLabel(r).toLowerCase()}` : 'Mỗi mức ngân sách chỉ báo một lần'));
  async function saveTg() {
    const d = await put('save', tg, () => 'Đã lưu nơi nhận tin của bạn');
    if (d) { setToken(''); setChatId(d.mine.chatId); setEmail(d.mine.email); }
  }
  async function test(platform) {
    setBusy(`test-${platform}`);
    try {
      const d = await api('/budget-alert/test', { method: 'POST', body: { platform, limit: value, googleLimit: googleValue, ...tg } });
      toast.success(`Đã gửi tin mẫu qua ${d.sent.join(' và ')}, mở ra để xem`);
    } catch (e) { toast.error(e.message); }
    setBusy('');
  }

  return (
    <ConfigProvider theme={THEME}>
      {holder}
      <section className="card ba">
        <header className="ba-head">
          <span className="ba-icon"><AlertOutlined /></span>
          <div>
            <h3>Cảnh báo hạn mức ngân sách <Tag color="gold">Chỉ admin</Tag></h3>
            <p>Ngân sách nhóm quảng cáo Meta hoặc chiến dịch Google Ads vượt hạn mức sẽ báo về Telegram và mail của admin, đồng thời hiện đỏ trong báo cáo của nhân viên.</p>
          </div>
          <Switch checked={Boolean(saved?.enabled)} onChange={toggle} loading={busy === 'switch'} disabled={!saved || !!busy} checkedChildren="Bật" unCheckedChildren="Tắt" aria-label="Bật cảnh báo hạn mức ngân sách" />
        </header>

        {error && <Alert type="error" showIcon title={error} />}
        {!saved && !error && <Skeleton active paragraph={{ rows: 2 }} title={false} />}
        {saved && (
          <div className="ba-body">
            <form className="ba-limit" onSubmit={applyAll}>
              <label htmlFor="ba-limit">Meta (Facebook): hạn mức ngân sách cho mỗi nhóm quảng cáo</label>
              <span className="ba-input"><MoneyInput id="ba-limit" value={limit} onChange={setLimit} placeholder="Nhập hạn mức" /><i>đ</i></span>
              <Button type="primary" htmlType="submit" icon={<CheckOutlined />} loading={busy === 'limit'} disabled={!valid || applied || !!busy}>Áp dụng cho tất cả</Button>
              <div className="ba-presets">
                {PRESETS.map((p) => (
                  <button key={p} type="button" className={value === p ? 'on' : ''} aria-pressed={value === p} onClick={() => setLimit(String(p))}>{p / 1000000} triệu</button>
                ))}
              </div>
            </form>
            {!valid && <p className="ba-err">Hạn mức phải từ {money(MIN)}đ trở lên</p>}
            <form className="ba-limit" onSubmit={applyGoogle}>
              <label htmlFor="ba-ggx-limit">Google Ads: hạn mức ngân sách cho mỗi chiến dịch</label>
              <span className="ba-input"><MoneyInput id="ba-ggx-limit" value={googleLimit} onChange={setGoogleLimit} placeholder="Nhập hạn mức" /><i>đ</i></span>
              <Button type="primary" htmlType="submit" icon={<CheckOutlined />} loading={busy === 'google'} disabled={!googleValid || googleApplied || !!busy}>Áp dụng cho tất cả</Button>
              <div className="ba-presets">
                {GOOGLE_PRESETS.map((p) => (
                  <button key={p} type="button" className={googleValue === p ? 'on' : ''} aria-pressed={googleValue === p} onClick={() => setGoogleLimit(String(p))}>{p / 1000000} triệu</button>
                ))}
              </div>
            </form>
            {!googleValid && <p className="ba-err">Hạn mức Google Ads phải từ {money(MIN)}đ trở lên</p>}
            <p className={`ba-now ${saved.enabled ? 'on' : ''}`}>
              <TeamOutlined />
              {saved.enabled
                ? <span>Đang áp dụng <b>{money(saved.limit)}đ</b> (Meta) và <b>{money(saved.googleLimit)}đ</b> (Google Ads) cho tất cả <b>{saved.members}</b> thành viên trong hệ thống</span>
                : <span>Chưa áp dụng cho ai. Nhập hạn mức rồi bấm <b>Áp dụng cho tất cả</b> để bật cảnh báo cho cả {saved.members} thành viên.</span>}
            </p>

            <div className="ba-repeat">
              <span><BellOutlined /> Còn vượt thì nhắc lại</span>
              <div className="ba-presets" role="group" aria-label="Nhịp nhắc lại khi còn vượt hạn mức">
                {REPEATS.map((r) => (
                  <button key={r} type="button" className={saved.repeat === r ? 'on' : ''} aria-pressed={saved.repeat === r} disabled={!!busy} onClick={() => pickRepeat(r)}>{repeatLabel(r)}</button>
                ))}
              </div>
            </div>

            <div className="ba-tg">
              <h4><SendOutlined /> Nơi nhận tin của bạn</h4>
              <label>Bot token
                <input type="password" autoComplete="new-password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={saved.mine.hasToken ? 'Đã lưu, để trống là giữ nguyên' : '123456789:AAF...'} />
              </label>
              <label>Chat ID
                <input value={chatId} onChange={(e) => setChatId(e.target.value)} placeholder="123456789 hoặc -1001234567890" />
              </label>
              <label className="ba-mail"><span><MailOutlined /> Mail nhận cảnh báo</span>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ten@gmail.com, để trống là không gửi mail" />
              </label>
              {!saved.mailReady && <p className="ba-err ba-mail">Máy chủ chưa khai EMAIL_USER và EMAIL_PASS trong file .env nên chưa gửi được mail.</p>}
              <div className="ba-tg-foot">
                <p>Dùng chung với trang Telegram. <button type="button" onClick={() => goTo('telegram')}>Xem cách lấy token và Chat ID</button></p>
                <Button icon={<SendOutlined />} loading={busy === 'test-facebook'} disabled={!valid || !connected || !!busy} onClick={() => test('facebook')}>Gửi thử Meta</Button>
                <Button icon={<SendOutlined />} loading={busy === 'test-google'} disabled={!googleValid || !connected || !!busy} onClick={() => test('google')}>Gửi thử Google Ads</Button>
                <Button type="primary" icon={<SaveOutlined />} loading={busy === 'save'} disabled={!tgDirty || !!busy} onClick={saveTg}>Lưu</Button>
              </div>
            </div>

            <div className="ba-to">
              <span>Người nhận</span>
              {saved.admins.map((a) => (
                <span key={a.id} className={`ba-who ${a.ready ? 'ok' : ''}`} title={a.ready ? `Nhận qua ${[a.telegram && 'Telegram', a.mail && 'mail'].filter(Boolean).join(' và ')}` : 'Chưa có Telegram lẫn mail nên chưa nhận được tin'}>
                  {a.ready ? <CheckCircleFilled /> : <ExclamationCircleFilled />}{a.name || a.username}<small>{a.ready ? [a.telegram && 'Telegram', a.mail && 'mail'].filter(Boolean).join(' + ') : 'chưa có nơi nhận'}</small>
                </span>
              ))}
            </div>
            {!ready.length && (
              <Alert
                type="warning" showIcon title="Chưa admin nào nhận được tin"
                description="Nhập Bot token và Chat ID, hoặc mail nhận cảnh báo ở trên rồi bấm Lưu. Admin khác tự nhập ở tài khoản của họ."
              />
            )}

            <footer className="ba-foot">
              <small>{saved.minutes ? `Tự kiểm tra ${saved.minutes} phút một lần, thấy vượt là gửi ngay` : 'Kiểm tra sau mỗi lần đồng bộ'}. {saved.repeat ? ' Còn vượt thì vẫn nhắc lại cho tới khi hạ ngân sách hoặc tắt.' : ' Mỗi mức ngân sách báo một lần, đổi sang mức khác vẫn vượt thì báo lại.'} Tin gửi cả trong giờ yên lặng.</small>
            </footer>
          </div>
        )}
      </section>
    </ConfigProvider>
  );
}
