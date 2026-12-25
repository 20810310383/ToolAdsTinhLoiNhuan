import { useEffect, useRef, useState } from 'react';
import { DownOutlined, EditOutlined, EyeOutlined, FunnelPlotOutlined, LockOutlined, RollbackOutlined, UserOutlined } from '@ant-design/icons';
import { Button, ConfigProvider, Result, Select, Tag, message } from 'antd';
import ViewPicker from './ViewPicker.jsx';
import { api, getViewAs, getViewSel, setViewAs, setViewSel } from './api.js';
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
import Summary from './Summary.jsx';
import BudgetEffect from './BudgetEffect.jsx';
import PasswordModal from './PasswordModal.jsx';
import { HIDDEN_PAGES } from './pages.js';
import Setup from './Setup.jsx';
import Teams from './Teams.jsx';
import { THEME } from './theme.js';
import Users from './Users.jsx';
import StickyHead from './StickyHead';

// [khóa, tên, trang, vai trò được vào (null: theo quyền "khóa.view"), mô tả]
const TABS = [
  ['setup', 'Cài đặt', Setup, false, 'Nhập các key một lần để số hiện lên Google Sheet của bạn.'],
  ['report', 'Báo cáo', Report, false, 'Chi tiêu, lead và lợi nhuận theo ngày, theo chiến dịch.'],
  ['summary', 'Tổng hợp mã', Summary, false, 'Lợi nhuận, số lead, giá số của từng mã sản phẩm theo ngày.'],
  ['budgeteffect', 'Hiệu quả đổi ngân sách', BudgetEffect, false, 'Giá số trước và sau mỗi lần tăng / giảm ngân sách.'],
  ['daily', 'Chi tiêu hàng ngày', Daily, false, 'Bảng mỗi ngày một dòng, mỗi mã sản phẩm có chi tiêu, lead, giá số, hòa vốn; đỏ là lỗ, tím là hơi lỗ.'],
  ['orders', 'Đơn hàng', Orders, false, 'Đơn đặt từ web khách đổ về qua API, dùng để tính lead theo ngày và nhóm quảng cáo.'],
  ['trend', 'Giá số', PriceTrend, false, 'Biểu đồ biến động giá số theo giờ trong ngày, so với mức hòa vốn.'],
  ['grid', 'Giá số theo giờ', PriceGrid, false, 'Bảng giá số từng giờ 00h-23h theo ngày, tài khoản và mã sản phẩm, tô màu so với hòa vốn.'],
  ['care', 'Care ads', Care, false, 'Bảng chi tiêu, lead, giá số và lợi nhuận theo nhân viên và mã sản phẩm, tự cập nhật 2 phút một lần.'],
  ['pricesheet', 'Giá số (đang thử nghiệm)', PriceSheet, false, 'Bảng giá số từng nhóm quảng cáo: hôm nay, 3 ngày, 7 ngày, kèm cảnh báo CPM, CPC, Ladipage và hòa vốn.'],
  ['accounts', 'Tài khoản ads', Accounts, false, 'Các tài khoản quảng cáo cần thống kê.'],
  ['products', 'Hòa vốn', Products, false, 'Giá hòa vốn mỗi lead của từng mã sản phẩm.'],
  ['campaigns', 'Chiến dịch', Campaigns, false, 'Gán mã sản phẩm cho chiến dịch.'],
  ['telegram', 'Telegram', Telegram, false, 'Nhận thông báo lead mới và tóm tắt cuối ngày về Telegram.'],
  ['teams', 'Team', Teams, ['admin', 'leader'], 'Gom nhân viên MKT thành team để leader theo dõi số của họ.'],
  ['users', 'Người dùng', Users, ['admin'], 'Tài khoản đăng nhập, vai trò và quyền vào từng trang.'],
  ['guide', 'Hướng dẫn', Guide, false, 'Cách lấy key và sử dụng.'],
];

// Các trang có số lead: đổi nguồn lead ở đây thì cả trang tải lại.
// Trang không có quyền riêng thì đi theo quyền của trang khác.
const PERM_OF = { budgeteffect: 'report', summary: 'report' };
const MERGE_PAGES = ['report', 'summary']; // trang xem gộp được nhiều người
const LEAD_PAGES = ['report', 'summary', 'budgeteffect', 'daily', 'trend', 'care', 'pricesheet'];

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

const LEAD_SOURCES = [{ value: 'meta', label: 'Lead Meta trả về' }, { value: 'orders', label: 'Lead trang tính' }];

// Danh sách chọn "Xem dữ liệu của", gom theo team; admin có thêm những người chưa vào team.
function viewOptions({ teams, people }, me) {
  const option = (p) => ({ value: p.id, label: p.name });
  const size = (t) => new Set([...t.members, ...(t.leader ? [t.leader] : [])].map((p) => p.id)).size;
  const others = (list) => list.filter((p) => p.id !== me.self.id);
  const groups = teams.map((t) => ({ label: t.name, options: others(t.members).map(option) }));
  if (me.role === 'admin') groups.push({ label: teams.length ? 'Ngoài team' : 'Người dùng', options: others(people.filter((p) => !p.team)).map(option) });
  const whole = teams.filter((t) => t.members.length).map((t) => ({ value: `team:${t.id}`, label: t.name, kind: 'team', sub: `Cả team · ${size(t)} người` }));
  if (whole.length) groups.unshift({ label: 'Theo team', options: whole });
  return [{ value: 'me', label: 'Tôi', kind: 'me', sub: me.self.name }, ...groups.filter((g) => g.options.length)];
}

const isPerson = (v) => v !== 'me' && !v.startsWith('team:');

// Mục đang chọn khi mở web: đang xem 1 người thì là người đó, không thì lấy lựa chọn đã nhớ.
function readSel() {
  const one = getViewAs();
  if (one) return [one];
  const saved = getViewSel();
  return !saved || (saved.length === 1 && isPerson(saved[0])) ? ['me'] : saved;
}

// Quy lựa chọn ra tham số gộp báo cáo: '' = không gộp, 'all' = tất cả, 'id,id' = các người được chọn.
function ownersOf(sel, options, teams, me) {
  if (!sel.length) return me.role === 'admin' && options.length > 1 ? 'all' : '';
  const known = new Set(options.flatMap((o) => (o.options ?? [o]).map((p) => p.value)));
  const valid = sel.filter((v) => known.has(v));
  if (valid.length < 2 && !valid[0]?.startsWith('team:')) return '';
  const ids = valid.flatMap((v) => {
    if (v === 'me') return [me.self.id];
    if (isPerson(v)) return [v];
    const t = teams.find((x) => `team:${x.id}` === v);
    return [...t.members.map((p) => p.id), ...(t.leader ? [t.leader.id] : [])];
  });
  return [...new Set(ids)].join(',');
}

// Đổi người đang xem rồi tải lại web để mọi trang lấy đúng dữ liệu.
function viewAs(id, tab) {
  setViewAs(id);
  setViewSel([id || 'me']);
  if (tab) { try { localStorage.setItem('adsTab', tab); } catch {} }
  window.location.reload();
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
    setStamp((n) => n + 1);
    setTab((t) => { const k = t ?? (m.hasToken || m.token ? 'report' : 'setup'); try { localStorage.setItem('adsTab', k); } catch {} return k; });
  }, () => setMe(null));
  const [stamp, setStamp] = useState(0);
  const [team, setTeam] = useState({ teams: [], people: [] });
  const [pwOpen, setPwOpen] = useState(false);
  const [teamReady, setTeamReady] = useState(false);
  const [sel, setSel] = useState(readSel);
  const [draft, setDraft] = useState(null); // đang chọn dở trong danh sách, đóng lại mới áp dụng
  const picking = useRef(false);
  const signOut = () => { setViewAs(''); setViewSel(null); setSel(['me']); setTeamReady(false); try { localStorage.removeItem("adsTab"); } catch {} setTab(null); setMe(null); };
  useEffect(() => { load(); }, []);
  // Admin, leader: danh sách người để chọn xem dữ liệu; không còn được xem người đó thì quay về của mình
  const manager = me?.role === 'admin' || me?.role === 'leader';
  useEffect(() => { if (manager) api('/teams').then(setTeam, () => {}).finally(() => setTeamReady(true)); }, [manager, stamp]);
  useEffect(() => {
    if (!me || me.viewing || !getViewAs()) return;
    message.warning('Bạn không còn quyền xem dữ liệu của người này. Đang quay về dữ liệu của bạn.');
    setTimeout(() => viewAs(''), 1500);
  }, [me]);
  // Token hết hạn/sai: kiểm tra mỗi phút, tự chuyển về Cài đặt (một lần mỗi đợt lỗi)
  const wasBad = useRef(false);
  useEffect(() => {
    const id = setInterval(() => api('/me').then(setMe, () => {}), 60000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const bad = Boolean(me?.tokenError) && !me.readOnly && (me.role === 'admin' || (me.permissions ?? []).includes('setup.edit'));
    if (bad && !wasBad.current) { try { localStorage.setItem('adsTab', 'setup'); } catch {} setTab('setup'); }
    wasBad.current = bad;
  }, [me]);

  if (me === undefined) return null;
  if (!me) return <Login onDone={load} />;

  const perms = me.permissions ?? [];
  const can = (...keys) => me.role === 'admin' || keys.some((k) => perms.includes(k));
  const tabs = TABS.filter((t) => (t[3] ? t[3].includes(me.role) : me.role === 'admin' || perms.includes(`${PERM_OF[t[0]] || t[0]}.view`)));
  if (!tabs.length) return (
    <ConfigProvider theme={THEME}>
      <Result className="no-access" icon={<LockOutlined />} title="Tài khoản chưa được cấp trang nào" subTitle="Nhờ admin mở quyền ở trang Người dùng, rồi tải lại trang này."
        extra={[<Button key="r" type="primary" onClick={() => window.location.reload()}>Tải lại</Button>, <Button key="x" onClick={() => api('/logout', { method: 'POST' }).finally(signOut)}>Đăng xuất</Button>]} />
    </ConfigProvider>
  );
  const [current, title, Page, , about] = tabs.find((t) => t[0] === tab) ?? tabs[0];
  const open = (key) => { try { localStorage.setItem("adsTab", key); } catch {} setTab(key); setMenu(false); setSub(false); window.scrollTo({ top: 0, behavior: 'instant' }); };

  const myName = me.self?.name || me.self?.username || me.name || me.username;
  const options = manager ? viewOptions(team, me) : [];
  const showView = options.length > 1 && !['users', 'teams', 'guide'].includes(current);
  const owners = manager && teamReady ? ownersOf(sel, options, team.teams, me) : '';
  const waiting = manager && !teamReady && MERGE_PAGES.includes(current) && (getViewSel()?.length ?? 1) !== 1;
  const showLead = LEAD_PAGES.includes(current) && can('orders.settings', 'report.edit') && !(owners && MERGE_PAGES.includes(current));
  // Chọn đúng 1 người khác thì xem như người đó (tải lại web); còn lại gộp ngay trên trang Báo cáo.
  const applySel = (next) => {
    setViewSel(next);
    const one = next.length === 1 && isPerson(next[0]) ? next[0] : '';
    if (one !== getViewAs()) { setViewAs(one); window.location.reload(); return; }
    setSel(next);
  };
  const changeLeadSource = async (leadSource) => {
    try { await api('/me/lead-source', { method: 'PUT', body: { leadSource } }); await load(); } catch (err) { message.error(err.message); }
  };
  // Người đang xem luôn có tên trong ô chọn, kể cả lúc danh sách chưa tải xong.
  if (me.viewing && !options.some((o) => o.options?.some((p) => p.value === me.viewing.id))) options.push({ value: me.viewing.id, label: me.viewing.name });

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
              {tabs.filter((t) => !HIDDEN_PAGES.includes(t[0])).map(([key, label]) => key === 'trend' ? (
                <div key="price" className="nav-group">
                  <button type="button" title="Giá số" className={current === 'trend' || current === 'pricesheet' ? 'active' : ''} aria-haspopup="true" aria-expanded={sub} onClick={() => setSub(!sub)}><Icon name="trend" /><span className="tl">Giá số</span><span className="caret"><DownOutlined /></span></button>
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
              <span className="avatar">{myName.slice(0, 1)}</span>
              <span className="who">{myName}</span>
              <button onClick={() => setPwOpen(true)} title="Đổi mật khẩu"><Icon name="key" /><span className="label">Đổi mật khẩu</span></button>
              <button onClick={() => api('/logout', { method: 'POST' }).finally(signOut)} title="Thoát"><Icon name="exit" /><span className="label">Thoát</span></button>
            </div>
          </div>
        </div>
      </header>
      {pwOpen && <ConfigProvider theme={THEME}><PasswordModal onClose={() => setPwOpen(false)} onDone={() => { setPwOpen(false); signOut(); }} /></ConfigProvider>}
      {me.viewing && (
        <div className="view-banner">
          <span><EyeOutlined /> Đang xem dữ liệu của <b>{me.viewing.name}</b></span>
          {me.readOnly ? <Tag icon={<LockOutlined />}>Chỉ xem</Tag> : <Tag color="orange" icon={<EditOutlined />}>Sửa được, thay đổi sẽ lưu vào tài khoản này</Tag>}
          <Button size="small" icon={<RollbackOutlined />} onClick={() => viewAs('')}>Về dữ liệu của tôi</Button>
        </div>
      )}
      <main>
        {owners && !MERGE_PAGES.includes(current) && <p className="notice">Xem gộp nhiều người chỉ áp dụng cho trang Báo cáo và Tổng hợp mã, trang này đang hiện dữ liệu của bạn.</p>}
        <div className={`page-head${current === 'setup' || current === 'guide' ? ' narrow' : ''}`}>
          <div className="page-title">
            <h1>{title}</h1>
            <p>{about}</p>
          </div>
          {(showView || showLead) && (
            <ConfigProvider theme={THEME}>
              <div className="page-picks">
                {showView && (
                  <ViewPicker placeholder={me.role === 'admin' ? 'Tất cả mọi người' : 'Tôi'} value={draft ?? sel} options={options}
                    onChange={(v) => (picking.current ? setDraft(v) : applySel(v))}
                    onOpenChange={(o) => { picking.current = o; if (!o && draft) { setDraft(null); applySel(draft); } }} />
                )}
                {showLead && (
                  <Select className="page-pick" aria-label="Số lead lấy từ" prefix={<span className="pick-label"><FunnelPlotOutlined /> Số lead từ</span>} value={me.leadSource || 'meta'} options={LEAD_SOURCES} onChange={changeLeadSource} popupMatchSelectWidth={260} placement="bottomRight" />
                )}
              </div>
            </ConfigProvider>
          )}
        </div>
        {!waiting && <Page key={LEAD_PAGES.includes(current) ? `${me.leadSource}|${MERGE_PAGES.includes(current) ? owners : ''}` : current} owners={owners} me={me} reload={load} goTo={open} can={can} viewAs={(id) => viewAs(id, 'report')} />}
        <StickyHead />
      </main>
    </>
  );
}
