import { useEffect, useMemo, useRef, useState } from 'react';
import { CloseOutlined, CompassOutlined, CrownOutlined, DeleteOutlined, EditOutlined, EyeOutlined, InfoCircleOutlined, KeyOutlined, LockOutlined, MoreOutlined, NotificationOutlined, PlusOutlined, PoweroffOutlined, SaveOutlined, SearchOutlined, ShoppingCartOutlined, TableOutlined, TeamOutlined, UndoOutlined } from '@ant-design/icons';
import { Button, Checkbox, ConfigProvider, Dropdown, Input, Modal, Segmented, Select, Switch, Tag, Tooltip, message } from 'antd';
import { searchBy } from './Pick.jsx';
import Icon from './Icon.jsx';
import SheetForm from './SheetForm.jsx';
import TokenForm from './TokenForm.jsx';
import { api } from './api.js';
import { HIDDEN_PAGES } from './pages.js';
import { THEME } from './theme.js';
import { useList } from './useList.js';

const ROLE_INFO = {
  admin: { label: 'Admin', desc: 'Toàn quyền, quản lý người dùng và phân quyền', icon: <CrownOutlined /> },
  leader: { label: 'Leader', desc: 'Quản lý đội, dùng đủ mọi trang và chức năng', icon: <CompassOutlined /> },
  nhanvienmkt: { label: 'Nhân viên MKT', desc: 'Chạy ads, xem báo cáo, sửa sản phẩm / chiến dịch', icon: <NotificationOutlined /> },
  sale: { label: 'Sale', desc: 'Chỉ xem đơn hàng và hướng dẫn', icon: <ShoppingCartOutlined /> },
};
const ROLE_ORDER = ['admin', 'leader', 'nhanvienmkt', 'sale'];

// Mô tả ngắn hiện ở cột chức năng để biết màn hình đó dùng làm gì.
const PAGE_INFO = {
  setup: 'Kết nối Meta, token, tài khoản ads và mã sản phẩm.',
  report: 'Lãi lỗ theo sản phẩm, chiến dịch và đề xuất tắt / tăng / giữ.',
  daily: 'Chi tiêu quảng cáo theo từng ngày.',
  orders: 'Danh sách lead và đơn hàng nhận về.',
  trend: 'Diễn biến giá số theo thời gian.',
  grid: 'Giá số chia theo từng khung giờ.',
  care: 'Theo dõi các chiến dịch cần chăm.',
  pricesheet: 'Bảng giá số bản thử nghiệm.',
  accounts: 'Các tài khoản quảng cáo đang theo dõi.',
  products: 'Mã sản phẩm, giá vốn và điểm hòa vốn.',
  campaigns: 'Chiến dịch và sản phẩm được gán.',
  telegram: 'Thông báo tự động qua Telegram.',
  guide: 'Tài liệu hướng dẫn sử dụng.',
};

const initial = (u) => (u.name || u.username || '?').trim().slice(0, 1);
const nameOf = (u) => u.name || u.username;
const CLEAN = { role: null, reset: false, patch: {} }; // chưa bấm gì
const sameSet = (a, b) => a.length === b.length && a.every((k) => b.includes(k));
const allKeys = (pages) => pages.flatMap((p) => Object.keys(p.actions).map((a) => `${p.key}.${a}`));

function RolePicker({ value, onChange, roles }) {
  return (
    <div className="ur-roles">
      {ROLE_ORDER.map((r) => (
        <button type="button" key={r} disabled={!roles.includes(r)} className={`ur-role ${r} ${value === r ? 'on' : ''}`} onClick={() => onChange(r)}>
          <span className="ur-role-ico">{ROLE_INFO[r].icon}</span>
          <b>{ROLE_INFO[r].label}</b>
          <small>{ROLE_INFO[r].desc}</small>
        </button>
      ))}
    </div>
  );
}

/**
 * Khung chỉnh quyền: cột màn hình (bật / tắt) và cột chức năng của màn hình đang chọn.
 * `group` = null: chỉnh một người. Có `group` = { title, sub, onRemove, onClear }: chỉnh chung cho mọi người trong `users`;
 * chỉ những ô được bấm mới đổi, các quyền khác của từng người giữ nguyên.
 */
function Editor({ users, group, catalog, selfId, menu, onSaved, pageKey, setPageKey, dirtyRef }) {
  const [edit, setEdit] = useState(CLEAN);
  const [saving, setSaving] = useState(false);
  const user = users[0];
  const count = users.length;
  const preset = (r) => (catalog.presets[r] ?? []).filter((k) => !k.startsWith('users.'));
  const savedOf = (u) => u.permissions.filter((k) => k !== 'users.view');
  const role = edit.role ?? user.role;
  const roleOf = (u) => (group ? u.role : role);
  const lock = !group && role === 'admin';
  const everything = allKeys(catalog.pages);
  // Quyền của từng người sau khi áp các ô vừa bấm.
  const keysOf = (u) => {
    if (lock) return everything;
    const base = edit.reset ? preset(roleOf(u)) : savedOf(u);
    return [...new Set([...base.filter((k) => edit.patch[k] !== false), ...Object.keys(edit.patch).filter((k) => edit.patch[k])])];
  };
  const rows = users.map((u) => {
    const keys = keysOf(u);
    return {
      user: u, keys,
      custom: !lock && !sameSet(keys, preset(roleOf(u))),
      changed: roleOf(u) !== u.role || (!lock && !sameSet(keys, savedOf(u))),
      // Danh sách quyền rỗng được máy chủ hiểu là "theo vai trò", nên không cho lưu khi tắt hết.
      none: !lock && !catalog.pages.some((p) => keys.includes(`${p.key}.view`)),
    };
  });
  const changed = rows.filter((r) => r.changed);
  const dirty = changed.length > 0;
  const custom = rows.some((r) => r.custom);
  const empty = rows.filter((r) => r.none);
  const isSelf = !group && user.id === selfId;

  useEffect(() => { dirtyRef.current = dirty; return () => { dirtyRef.current = false; }; }, [dirty, dirtyRef]);

  const num = (k) => rows.filter((r) => r.keys.includes(k)).length;
  const has = (k) => num(k) === count; // cả nhóm đều có
  const mixed = (k) => num(k) > 0 && num(k) < count;
  const total = catalog.pages.length;
  const viewCount = catalog.pages.filter((p) => has(`${p.key}.view`)).length;

  const actsOf = (p) => Object.keys(p.actions).filter((a) => a !== 'view');
  const change = (list, on) => setEdit((s) => ({ ...s, patch: { ...s.patch, ...Object.fromEntries(list.map((k) => [k, on])) } }));
  const setView = (p, on) => {
    setPageKey(p.key);
    change(on ? [`${p.key}.view`] : Object.keys(p.actions).map((a) => `${p.key}.${a}`), on);
  };
  const setActs = (p, acts, on) => change([...(on ? [`${p.key}.view`] : []), ...acts.map((a) => `${p.key}.${a}`)], on);

  async function saveOne() {
    try {
      await api(`/users/${user.id}/role`, { method: 'PUT', body: { role, permissions: rows[0].custom ? rows[0].keys : [] } });
      message.success('Đã lưu phân quyền');
      return true;
    } catch (e) { message.error(e.message); return false; }
  }
  async function saveGroup() {
    const results = await Promise.allSettled(changed.map((r) => api(`/users/${r.user.id}/permissions`, { method: 'PUT', body: { permissions: r.custom ? r.keys : [] } })));
    const failed = changed.filter((_, i) => results[i].status === 'rejected');
    if (!failed.length) { message.success(`Đã lưu phân quyền cho ${changed.length} người`); return true; }
    const why = results.find((r) => r.status === 'rejected').reason.message;
    message.error(`Đã lưu ${changed.length - failed.length}/${changed.length} người. Chưa lưu được cho ${failed.map((r) => nameOf(r.user)).join(', ')}: ${why}`, 6);
    return false;
  }
  async function save() {
    setSaving(true);
    const ok = await (group ? saveGroup() : saveOne());
    if (ok || group) await onSaved();
    // Lưu lỗi thì giữ nguyên các ô vừa bấm để bấm Lưu lại; ai đã lưu xong tự hết "chưa lưu".
    if (ok) setEdit(CLEAN);
    setSaving(false);
  }

  const page = catalog.pages.find((p) => p.key === pageKey) ?? catalog.pages[0];
  const acts = actsOf(page);
  const viewKey = `${page.key}.view`;
  const pageOn = has(viewKey);
  const picked = acts.filter((a) => has(`${page.key}.${a}`)).length;
  const someAct = acts.some((a) => num(`${page.key}.${a}`) > 0);

  const pageState = (p) => {
    const view = `${p.key}.view`;
    if (mixed(view)) return `${num(view)}/${count} người đang bật`;
    if (!has(view)) return 'Đang tắt';
    const list = actsOf(p);
    if (!list.length) return 'Chỉ xem';
    if (list.some((a) => mixed(`${p.key}.${a}`))) return 'Chức năng khác nhau';
    return `${list.filter((a) => has(`${p.key}.${a}`)).length}/${list.length} chức năng`;
  };

  let note = `Đang dùng quyền mặc định của ${ROLE_INFO[role]?.label ?? role}`;
  if (empty.length) note = group ? `Cần bật ít nhất 1 màn hình cho ${empty.map((r) => nameOf(r.user)).join(', ')}` : 'Cần bật ít nhất 1 màn hình';
  else if (dirty) note = group ? `Thay đổi chưa lưu cho ${changed.length} người` : 'Có thay đổi chưa lưu';
  else if (group) note = count > 1 && everything.some(mixed) ? 'Những người này đang có quyền khác nhau, chỉ ô bạn bấm mới thay đổi' : 'Bấm bật / tắt để đổi quyền cho tất cả người đang chọn';
  else if (lock) note = 'Admin luôn có toàn quyền';
  else if (custom) note = 'Quyền đã chỉnh riêng cho người này';

  return (
    <>
      {group ? (
        <header className="pq-head">
          <span className="mini-avatar big pq-team-av"><TeamOutlined /></span>
          <div className="pq-who">
            <h3>{group.title}</h3>
            <small>{group.sub}</small>
          </div>
          <Button icon={<CloseOutlined />} disabled={saving} onClick={group.onClear}>Bỏ chọn</Button>
          <div className="pq-tags">
            {users.map((u) => <Tag key={u.id} closable={!saving} onClose={(e) => { e.preventDefault(); group.onRemove(u.id); }}>{nameOf(u)}</Tag>)}
          </div>
        </header>
      ) : (
        <header className="pq-head">
          <span className={`mini-avatar big ur-av ${role}`}>{initial(user)}</span>
          <div className="pq-who">
            <h3>{nameOf(user)}</h3>
            <small>@{user.username}{isSelf ? ' · Tài khoản của bạn' : ''}</small>
          </div>
          <div className="pq-role">
            <span>Vai trò</span>
            <Tooltip title={isSelf ? 'Bạn không thể đổi vai trò của chính mình' : ''}>
              <Segmented
                value={role} disabled={isSelf}
                onChange={(r) => setEdit({ role: r, reset: r !== user.role, patch: {} })}
                options={ROLE_ORDER.map((r) => ({ value: r, label: ROLE_INFO[r].label, icon: ROLE_INFO[r].icon }))}
              />
            </Tooltip>
          </div>
          <Dropdown menu={menu} trigger={['click']} placement="bottomRight"><Button icon={<MoreOutlined />} aria-label="Quản lý tài khoản" title="Quản lý tài khoản" /></Dropdown>
        </header>
      )}

      <section className="pq-col pq-pages">
        <div className="pq-col-head">
          <h4>Màn hình <span className="pq-count">{viewCount}/{total}</span></h4>
          {!lock && <Button type="link" size="small" disabled={saving} onClick={() => (viewCount === total ? change(everything, false) : change(catalog.pages.map((p) => `${p.key}.view`), true))}>{viewCount === total ? 'Tắt hết' : 'Bật hết'}</Button>}
        </div>
        <ul className="pq-scroll">
          {catalog.pages.map((p) => {
            const on = has(`${p.key}.view`);
            return (
              <li key={p.key} className={`pq-page ${on ? 'on' : ''} ${mixed(`${p.key}.view`) ? 'mixed' : ''} ${p.key === page.key ? 'sel' : ''}`}>
                <button type="button" className="pq-page-btn" aria-pressed={p.key === page.key} onClick={() => setPageKey(p.key)}>
                  <span className="pq-ico"><Icon name={p.key} /></span>
                  <span className="pq-page-txt"><b>{p.label}</b><small>{pageState(p)}</small></span>
                </button>
                <Switch checked={on} disabled={lock || saving} onChange={(v) => setView(p, v)} aria-label={`Cho vào ${p.label}`} />
              </li>
            );
          })}
        </ul>
      </section>

      <section className="pq-col pq-acts">
        <div className="pq-col-head">
          <h4>Chức năng {acts.length > 0 && <span className="pq-count">{picked}/{acts.length}</span>}</h4>
          {acts.length > 1 && (
            <Checkbox disabled={lock || saving || !pageOn} checked={picked === acts.length} indeterminate={someAct && picked < acts.length} onChange={(e) => setActs(page, acts, e.target.checked)}>Chọn tất cả</Checkbox>
          )}
        </div>
        <div className="pq-scroll">
          <div className="pq-page-info">
            <span className="pq-ico lg"><Icon name={page.key} /></span>
            <div><b>{page.label}</b><p>{PAGE_INFO[page.key]}</p></div>
          </div>
          {!pageOn && (
            <div className="pq-off">
              <PoweroffOutlined />
              <span>{mixed(viewKey) ? `Chỉ ${rows.filter((r) => r.keys.includes(viewKey)).map((r) => nameOf(r.user)).join(', ')} vào được màn hình này.` : 'Màn hình này đang tắt, người dùng không vào được.'}</span>
              <Button size="small" type="primary" disabled={saving} onClick={() => setView(page, true)}>{mixed(viewKey) ? 'Bật cho tất cả' : 'Bật'}</Button>
            </div>
          )}
          <div className="pq-act-list">
            {acts.map((a) => {
              const k = `${page.key}.${a}`;
              return (
                <Checkbox key={a} className={`pq-act ${has(k) ? 'on' : ''}`} disabled={lock || saving || !pageOn} checked={has(k)} indeterminate={mixed(k)} onChange={(e) => setActs(page, [a], e.target.checked)}>
                  {page.actions[a]}{mixed(k) && <small>{num(k)}/{count} người có</small>}
                </Checkbox>
              );
            })}
          </div>
          {pageOn && <p className="pq-hint">{acts.length ? <><InfoCircleOutlined /> Không tích ô nào thì người dùng chỉ xem được màn hình này.</> : <><EyeOutlined /> Màn hình này chỉ để xem, không có chức năng nào cần phân quyền.</>}</p>}
        </div>
      </section>

      <footer className={`pq-foot ${dirty ? 'dirty' : ''}`}>
        <span className="pq-note">{note}</span>
        {!lock && custom && <Button type="text" disabled={saving} onClick={() => setEdit((s) => ({ ...s, reset: true, patch: {} }))}>Về mặc định vai trò</Button>}
        <Button icon={<UndoOutlined />} disabled={!dirty || saving} onClick={() => setEdit(CLEAN)}>Hoàn tác</Button>
        <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty || empty.length > 0} onClick={save}>{group && dirty ? `Lưu cho ${changed.length} người` : 'Lưu phân quyền'}</Button>
      </footer>
    </>
  );
}

function AddModal({ onClose, onDone }) {
  const [f, setF] = useState({ username: '', name: '', password: '', role: 'nhanvienmkt' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try { await api('/users', { method: 'POST', body: f }); message.success(`Đã thêm ${f.username}`); onDone(); } catch (err) { message.error(err.message); } finally { setBusy(false); }
  }
  return (
    <Modal open title="Thêm người dùng" onCancel={onClose} footer={null} width={640} destroyOnHidden>
      <form className="ur-form" onSubmit={submit}>
        <div className="ur-grid">
          <label>Tên đăng nhập<input value={f.username} onChange={set('username')} required autoComplete="off" /></label>
          <label>Họ tên<input value={f.name} onChange={set('name')} /></label>
          <label className="wide">Mật khẩu (ít nhất 8 ký tự)<input type="password" minLength="8" value={f.password} onChange={set('password')} required autoComplete="new-password" /></label>
        </div>
        <h4 className="ur-h">Vai trò</h4>
        <RolePicker value={f.role} onChange={(role) => setF({ ...f, role })} roles={ROLE_ORDER} />
        <p className="ur-tip">Quyền từng trang theo mặc định của vai trò; sau khi tạo bạn chỉnh tiếp từng màn hình và chức năng.</p>
        <div className="ur-modal-foot"><button type="button" className="ghost" onClick={onClose}>Hủy</button><button className="primary" disabled={busy}>{busy ? 'Đang thêm…' : 'Thêm người dùng'}</button></div>
      </form>
    </Modal>
  );
}

function FieldModal({ kind, user, onClose, onDone }) {
  const isName = kind === 'name';
  const [v, setV] = useState(isName ? user.name || '' : '');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/users/${user.id}/${isName ? 'name' : 'password'}`, { method: 'PUT', body: isName ? { name: v.trim() } : { password: v } });
      message.success(isName ? 'Đã đổi tên' : 'Đã đặt mật khẩu mới');
      onDone();
    } catch (err) { message.error(err.message); } finally { setBusy(false); }
  }
  return (
    <Modal open title={isName ? `Sửa tên của ${user.username}` : `Đặt mật khẩu cho ${user.username}`} onCancel={onClose} footer={null} width={420} destroyOnHidden>
      <form className="ur-form" onSubmit={submit}>
        <label>{isName ? 'Họ tên' : 'Mật khẩu mới (ít nhất 8 ký tự)'}
          <input autoFocus value={v} onChange={(e) => setV(e.target.value)} type={isName ? 'text' : 'password'} minLength={isName ? undefined : 8} required autoComplete="new-password" />
        </label>
        <div className="ur-modal-foot"><button type="button" className="ghost" onClick={onClose}>Hủy</button><button className="primary" disabled={busy}>Lưu</button></div>
      </form>
    </Modal>
  );
}

export default function Users({ me, reload }) {
  const { items, error, send } = useList('/users');
  const [catalog, setCatalog] = useState(null);
  const [sel, setSel] = useState(null);
  const [open, setOpen] = useState(null); // { id, kind: 'token' | 'sheet' | 'name' | 'password' }
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [pageKey, setPageKey] = useState('report');
  const dirtyRef = useRef(false);
  const [modal, ctx] = Modal.useModal();

  useEffect(() => { api('/permissions/catalog').then((c) => setCatalog({ ...c, pages: c.pages.filter((p) => !HIDDEN_PAGES.includes(p.key)) }), () => {}); }, []);

  const selfId = me.self?.id ?? me.id; // người đang đăng nhập, kể cả khi đang xem dữ liệu của người khác
  const [teams, setTeams] = useState([]);
  useEffect(() => { api('/teams').then((d) => setTeams(d.teams), () => {}); }, [items]);
  const teamOf = useMemo(() => Object.fromEntries(teams.flatMap((t) => t.members.map((m) => [m.id, t]))), [teams]);

  const counts = useMemo(() => Object.fromEntries(ROLE_ORDER.map((r) => [r, items.filter((u) => u.role === r).length])), [items]);
  const shown = items.filter((u) => (!roleFilter || u.role === roleFilter) && `${u.username} ${u.name || ''} ${teamOf[u.id]?.name ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const current = items.find((u) => u.id === sel) ?? items.find((u) => u.id === selfId) ?? items[0];
  // Người đang tích để phân quyền chung. Admin luôn toàn quyền nên không tích được.
  const [ticks, setTicks] = useState([]);
  const ticked = items.filter((u) => ticks.includes(u.id) && u.role !== 'admin');
  const isTicked = (u) => ticked.some((t) => t.id === u.id);
  const groups = [
    ...teams.map((t) => ({ id: t.id, name: t.name, people: shown.filter((u) => teamOf[u.id]?.id === t.id) })),
    { id: '', name: 'Ngoài team', people: shown.filter((u) => !teamOf[u.id]) },
  ].filter((g) => g.people.length);
  const editing = items.find((u) => u.id === open?.id);
  const close = () => setOpen(null);

  async function saveToken(token) {
    if (await send(`/users/${editing.id}/meta-token`, 'PUT', { token })) { close(); reload(); }
  }
  async function saveSheet(body) {
    if (await send(`/users/${editing.id}/sheet-config`, 'PUT', body)) { close(); reload(); }
  }
  const leave = (next) => {
    if (!dirtyRef.current) { next(); return; }
    modal.confirm({
      title: 'Bỏ thay đổi chưa lưu?', content: `Phân quyền của ${ticked.length ? `${ticked.length} người đang chọn` : nameOf(current)} chưa được lưu.`,
      okText: 'Bỏ thay đổi', cancelText: 'Ở lại', onOk: next,
    });
  };
  const pickUser = (id) => {
    if (ticked.length || id !== current?.id) leave(() => { setTicks([]); setSel(id); });
  };
  // Tích thêm / bỏ bớt người khi đang chỉnh chung thì các ô vừa bấm vẫn giữ; chỉ hỏi khi rời hẳn khung đang chỉnh.
  const tick = (ids, on) => {
    const next = on ? [...new Set([...ticked.map((u) => u.id), ...ids])] : ticked.map((u) => u.id).filter((id) => !ids.includes(id));
    if (ticked.length && next.length) setTicks(next); else leave(() => setTicks(next));
  };
  const groupInfo = () => {
    const team = teamOf[ticked[0].id];
    const one = team && ticked.every((u) => teamOf[u.id]?.id === team.id);
    return {
      title: one ? team.name : `${ticked.length} người đang chọn`,
      sub: one ? `Phân quyền chung cho ${ticked.length}/${team.members.length} thành viên` : 'Phân quyền chung cho những người này',
      onRemove: (id) => tick([id], false),
      onClear: () => tick(ticked.map((u) => u.id), false),
    };
  };
  const remove = (u) => modal.confirm({
    title: `Xóa ${u.username}?`, content: 'Người này sẽ không đăng nhập được nữa. Không hoàn tác được.',
    okText: 'Xóa', cancelText: 'Hủy', okButtonProps: { danger: true },
    onOk: async () => { if (await send(`/users/${u.id}`, 'DELETE')) { message.success('Đã xóa'); setSel(null); } },
  });
  const menu = (u) => ({
    items: [
      { key: 'name', icon: <EditOutlined />, label: 'Sửa tên' },
      { key: 'password', icon: <LockOutlined />, label: 'Đặt mật khẩu' },
      { key: 'token', icon: <KeyOutlined />, label: `Token Meta: ${u.hasToken ? 'riêng' : 'dùng chung'}` },
      { key: 'sheet', icon: <TableOutlined />, label: `Google Sheet: ${u.hasSheet ? 'đã cài' : u.role === 'admin' ? 'dùng chung' : 'chưa có'}` },
      ...(u.id !== selfId ? [{ type: 'divider' }, { key: 'delete', icon: <DeleteOutlined />, label: 'Xóa người dùng', danger: true }] : []),
    ],
    onClick: ({ key }) => (key === 'delete' ? remove(u) : setOpen({ id: u.id, kind: key })),
  });

  return (
    <ConfigProvider theme={THEME}>
      {ctx}
      {adding && <AddModal onClose={() => setAdding(false)} onDone={() => { setAdding(false); send('/users', 'GET'); }} />}
      {editing && (open.kind === 'name' || open.kind === 'password') && <FieldModal kind={open.kind} user={editing} onClose={close} onDone={() => { close(); send('/users', 'GET'); }} />}
      {editing && open.kind === 'token' && <TokenForm key={editing.id} title={`Token Meta của ${editing.username}`} hasToken={editing.hasToken} onSave={saveToken} onClose={close} />}
      {editing && open.kind === 'sheet' && <SheetForm key={editing.id} title={`Google Sheet của ${editing.username}`} hasSheet={editing.hasSheet} onSave={saveSheet} onClose={close} />}
      {error && <p className="notice error">{error}</p>}

      <div className="pq">
        <aside className="pq-col pq-staff">
          <div className="pq-col-head">
            <h4>Nhân viên <span className="pq-count">{items.length}</span></h4>
            <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => setAdding(true)}>Thêm</Button>
          </div>
          <div className="pq-find">
            <Input allowClear prefix={<SearchOutlined />} placeholder="Tìm tên…" value={q} onChange={(e) => setQ(e.target.value)} />
            <Select showSearch={searchBy} value={roleFilter} onChange={setRoleFilter} aria-label="Lọc theo vai trò" options={[{ value: '', label: `Tất cả vai trò (${items.length})` }, ...ROLE_ORDER.map((r) => ({ value: r, label: `${ROLE_INFO[r].label} (${counts[r]})` }))]} />
          </div>
          <ul className="pq-scroll">
            {groups.map((g) => {
              const can = g.people.filter((u) => u.role !== 'admin');
              const n = can.filter(isTicked).length;
              return (
                <li key={g.id} className="pq-group">
                  {teams.length > 0 && (
                    <Checkbox className="pq-team" disabled={!can.length} checked={n > 0 && n === can.length} indeterminate={n > 0 && n < can.length} onChange={(e) => tick(can.map((u) => u.id), e.target.checked)}>
                      {g.id && <TeamOutlined />}<b title={g.name}>{g.name}</b><span className="pq-count">{n ? `${n}/${g.people.length}` : g.people.length}</span>
                    </Checkbox>
                  )}
                  <ul>
                    {g.people.map((u) => {
                      const on = ticked.length ? isTicked(u) : current?.id === u.id;
                      return (
                        <li key={u.id} className={`pq-user-row ${on ? 'sel' : ''}`}>
                          <Tooltip title={u.role === 'admin' ? 'Admin luôn có toàn quyền' : ''}>
                            <Checkbox disabled={u.role === 'admin'} checked={isTicked(u)} onChange={(e) => tick([u.id], e.target.checked)} aria-label={`Chọn ${nameOf(u)}`} />
                          </Tooltip>
                          <button type="button" className="pq-user" aria-pressed={on} onClick={() => pickUser(u.id)}>
                            <span className={`mini-avatar big ur-av ${u.role}`}>{initial(u)}</span>
                            <span className="pq-user-txt">
                              <b>{nameOf(u)}{u.id === selfId ? ' (bạn)' : ''}</b>
                              <small>{ROLE_INFO[u.role]?.label ?? u.role}{u.role !== 'admin' && u.customPerms ? ' · chỉnh riêng' : ''}</small>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
            {!shown.length && <li className="pq-empty">Không có ai phù hợp.</li>}
          </ul>
        </aside>
        {current && catalog
          ? <Editor key={ticked.length ? 'nhom' : current.id} users={ticked.length ? ticked : [current]} group={ticked.length ? groupInfo() : null} catalog={catalog} selfId={selfId} menu={menu(current)} pageKey={pageKey} setPageKey={setPageKey} dirtyRef={dirtyRef} onSaved={async () => { await send('/users', 'GET'); reload(); }} />
          : <p className="pq-empty pq-wait">{catalog || error ? 'Chọn một nhân viên ở bên trái.' : 'Đang tải…'}</p>}
      </div>
    </ConfigProvider>
  );
}
