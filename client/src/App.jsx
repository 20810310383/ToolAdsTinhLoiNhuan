import { useEffect, useRef, useState } from 'react';
import { api, getViewAs, setViewAs, getViewLead, setViewLead } from './api.js';
import Advisor from './Advisor.jsx';
import Accounts from './Accounts.jsx';
import Care from './Care.jsx';
import Daily from './Daily.jsx';
import PriceSheet from './PriceSheet.jsx';
import Campaigns from './Campaigns.jsx';
import Guide from './Guide.jsx';
import Telegram from './Telegram.jsx';
import Orders from './Orders.jsx';
import Icon from './Icon.jsx';
import PriceTrend from './PriceTrend.jsx';
import PriceGrid from './PriceGrid.jsx';
import Products from './Products.jsx';
import Report from './Report.jsx';
import Setup from './Setup.jsx';
import Users from './Users.jsx';

// [khóa, tên, trang, chỉ chủ web, mô tả]
const TABS = [
  ['setup', 'Cài đặt', Setup, false, 'Nhập các key một lần để số hiện lên Google Sheet của bạn.'],
  ['report', 'Báo cáo', Report, false, 'Chi tiêu, lead và lợi nhuận theo ngày, theo chiến dịch.'],
  ['daily', 'Chi tiêu hàng ngày', Daily, false, 'Bảng mỗi ngày một dòng, mỗi mã sản phẩm có chi tiêu, lead, giá số, hòa vốn; đỏ là lỗ, tím là hơi lỗ.'],
  ['orders', 'Đơn hàng', Orders, false, 'Đơn đặt từ web khách đổ về qua API, dùng để tính lead theo ngày và nhóm quảng cáo.'],
  ['advisor', 'Đề xuất', Advisor, false, 'Chiến dịch nào nên tắt, giữ hay nuôi, dựa trên CTR, CPM, tần suất và lãi lỗ.'],
  ['trend', 'Giá số', PriceTrend, false, 'Biểu đồ biến động giá số theo giờ trong ngày, so với mức hòa vốn.'],
  ['grid', 'Giá số theo giờ', PriceGrid, false, 'Bảng giá số từng giờ 00h-23h theo ngày, tài khoản và mã sản phẩm, tô màu so với hòa vốn.'],
  ['care', 'Care ads', Care, false, 'Bảng chi tiêu, lead, giá số và lợi nhuận theo nhân viên và mã sản phẩm, tự cập nhật 2 phút một lần.'],
  ['pricesheet', 'Giá số (đang thử nghiệm)', PriceSheet, false, 'Bảng giá số từng nhóm quảng cáo: hôm nay, 3 ngày, 7 ngày, kèm cảnh báo CPM, CPC, Ladipage và hòa vốn.'],
  ['accounts', 'Tài khoản ads', Accounts, false, 'Các tài khoản quảng cáo cần thống kê.'],
  ['products', 'Hòa vốn', Products, false, 'Giá hòa vốn mỗi lead của từng mã sản phẩm.'],
  ['campaigns', 'Chiến dịch', Campaigns, false, 'Gán mã sản phẩm cho chiến dịch.'],
  ['telegram', 'Telegram', Telegram, false, 'Nhận thông báo lead mới và tóm tắt cuối ngày về Telegram.'],
  ['users', 'Người dùng', Users, true, 'Tài khoản đăng nhập vào web.'],
  ['guide', 'Hướng dẫn', Guide, false, 'Cách lấy key và sử dụng.'],
];

// Các trang có số lead: đổi nguồn lead ở đây thì cả trang tải lại.
const LEAD_PAGES = ['report', 'daily', 'advisor', 'trend', 'care', 'pricesheet'];

function Login({ onDone }) {
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    try {
      await api('/login', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      onDone();
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <div className="login-page">
      <form className="card login" onSubmit={submit}>
        <span className="logo"><Icon name="logo" /></span>
        <h1>Báo cáo hiệu quả Ads</h1>
        <p className="hint">Đăng nhập để xem số quảng cáo của bạn</p>
        <label>Tên đăng nhập<input name="username" autoComplete="username" required /></label>
        <label>Mật khẩu<input name="password" type="password" autoComplete="current-password" required /></label>
        <button className="primary">Đăng nhập</button>
        {error && <p className="error">{error}</p>}
      </form>
    </div>
  );
}

export default function App() {
  const [me, setMe] = useState(undefined);
  const [tab, setTab] = useState(() => { try { return localStorage.getItem("adsTab") || null; } catch { return null; } });
  const [menu, setMenu] = useState(false);
  const [sub, setSub] = useState(false);
  useEffect(() => {
    if (!sub) return;
    const close = (e) => { if (!e.target.closest?.('.nav-group')) setSub(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [sub]);
  // Lần đầu vào: chưa nhập đủ key thì mở "Cài đặt", đủ rồi thì mở "Báo cáo"
  const load = () => api('/me').then((m) => {
    setMe(m);
    setTab((t) => { const k = t ?? (m.sheet && (m.hasToken || m.token) ? 'report' : 'setup'); try { localStorage.setItem('adsTab', k); } catch {} return k; });
  }, () => setMe(null));
  const [users, setUsers] = useState([]);
  const signOut = () => { setViewAs(''); try { localStorage.removeItem("adsTab"); } catch {} setTab(null); setMe(null); };
  useEffect(() => { load(); }, []);
  // Admin: danh sách người dùng để chọn xem dữ liệu; đang xem mà người đó không còn thì quay về của mình
  const isAdmin = me?.role === 'admin';
  useEffect(() => { if (isAdmin) api('/users').then(setUsers, () => {}); }, [isAdmin]);
  useEffect(() => { if (me && !me.viewing && getViewAs()) setViewAs(''); }, [me]);
  // Token hết hạn/sai: kiểm tra mỗi phút, tự chuyển về Cài đặt (một lần mỗi đợt lỗi)
  const wasBad = useRef(false);
  useEffect(() => {
    const id = setInterval(() => api('/me').then(setMe, () => {}), 60000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const bad = Boolean(me?.tokenError);
    if (bad && !wasBad.current) { try { localStorage.setItem('adsTab', 'setup'); } catch {} setTab('setup'); }
    wasBad.current = bad;
  }, [me]);

  if (me === undefined) return null;
  if (!me) return <Login onDone={load} />;

  const tabs = TABS.filter((t) => !t[3] || me.role === 'admin');
  const [current, title, Page, , about] = tabs.find((t) => t[0] === tab) ?? tabs[0];
  const open = (key) => { try { localStorage.setItem("adsTab", key); } catch {} setTab(key); setMenu(false); setSub(false); window.scrollTo({ top: 0, behavior: 'instant' }); };

  async function changePassword() {
    const password = window.prompt('Mật khẩu mới (ít nhất 8 ký tự):');
    if (!password) return;
    try {
      await api('/me/password', { method: 'PUT', body: { password } });
      signOut();
    } catch (err) {
      window.alert(err.message);
    }
  }

  return (
    <>
      <header>
        <div className="bar">
          <div className="brand"><span className="logo"><Icon name="logo" /></span>Báo cáo Ads</div>
          <button type="button" className="burger" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
            <Icon name={menu ? 'close' : 'menu'} />
          </button>
          <div className={`menu${menu ? ' open' : ''}`}>
            <nav>
              {tabs.filter((t) => !['pricesheet', 'care', 'trend'].includes(t[0])).map(([key, label]) => key === 'trend' ? (
                <div key="price" className="nav-group">
                  <button type="button" title="Giá số" className={current === 'trend' || current === 'pricesheet' ? 'active' : ''} aria-haspopup="true" aria-expanded={sub} onClick={() => setSub(!sub)}><Icon name="trend" /><span className="tl">Giá số</span><span className="caret">▾</span></button>
                  {sub && (
                    <div className="nav-drop">
                      <button type="button" className={current === 'trend' ? 'on' : ''} onClick={() => open('trend')}>Giá số</button>
                      {/* Tạm ẩn: <button type="button" className={current === 'pricesheet' ? 'on' : ''} onClick={() => open('pricesheet')}>Loại đang thử nghiệm</button> */}
                    </div>
                  )}
                </div>
              ) : (
                <button key={key} title={label} className={key === current ? 'active' : ''} onClick={() => open(key)}><Icon name={key} /><span className="tl">{label}</span></button>
              ))}
            </nav>
            <div className="me">
              <span className="avatar">{(me.name || me.username).slice(0, 1)}</span>
              <span className="who">{me.name || me.username}</span>
              <button onClick={changePassword} title="Đổi mật khẩu"><Icon name="key" /><span className="label">Đổi mật khẩu</span></button>
              <button onClick={() => api('/logout', { method: 'POST' }).finally(signOut)} title="Thoát"><Icon name="exit" /><span className="label">Thoát</span></button>
            </div>
          </div>
        </div>
      </header>
      {me.viewing && <div className="view-banner">Đang xem dữ liệu của <b>{me.viewing.name}</b> (chỉ xem, không sửa được). <button type="button" onClick={() => { setViewAs(''); window.location.reload(); }}>Về dữ liệu của tôi</button></div>}
      <main>
        <div className={`page-head${current === 'setup' || current === 'guide' ? ' narrow' : ''}`}>
          <h1>{title}</h1>
          <p>{about}</p>
          {isAdmin && (
            <label className="lead-pick">Xem dữ liệu của
              <select value={me.viewing?.id || ''} title="Chọn người dùng để xem dữ liệu như của chính họ (chỉ xem)" onChange={(e) => { setViewAs(e.target.value); window.location.reload(); }}>
                <option value="">Dữ liệu của tôi</option>
                {users.filter((u) => u.id !== me.id || me.viewing).map((u) => <option key={u.id} value={u.id}>{u.name || u.username}</option>)}
              </select>
            </label>
          )}
          {LEAD_PAGES.includes(current) && (
            <label className="lead-pick">Số lead lấy từ
              <select value={me.viewing ? getViewLead() : me.leadSource || 'meta'} title="Nguồn tính số lead cho các trang báo cáo" onChange={async (e) => { if (me.viewing) { setViewLead(e.target.value); window.location.reload(); return; } try { await api('/me/lead-source', { method: 'PUT', body: { leadSource: e.target.value } }); await load(); } catch (err) { alert(err.message); } }}>
                <option value="meta">Meta (số Meta trả về)</option>
                <option value="orders">Đơn hàng (đếm từ đơn, khuyến nghị)</option>
              </select>
            </label>
          )}
        </div>
        <Page key={LEAD_PAGES.includes(current) ? me.leadSource : current} me={me} reload={load} goTo={open} />
      </main>
    </>
  );
}
