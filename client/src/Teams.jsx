import { useEffect, useMemo, useState } from 'react';
import { CheckCircleOutlined, CrownOutlined, DeleteOutlined, EditOutlined, EyeOutlined, PlusOutlined, SafetyOutlined, SearchOutlined, SwapOutlined, TeamOutlined, UserAddOutlined, UserOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, ConfigProvider, Dropdown, Empty, Input, Modal, Select, Skeleton, Tag, Tooltip, message } from 'antd';
import { searchBy } from './Pick.jsx';
import { api } from './api.js';
import { THEME } from './theme.js';

const initial = (name) => (name || '?').trim().slice(0, 1);
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
const match = (p, q) => norm(`${p.name} ${p.username}`).includes(norm(q.trim()));

function Person({ person, note, children }) {
  return (
    <>
      <span className={`mini-avatar big ur-av ${person.role}`}>{initial(person.name)}</span>
      <span className="tm-who"><b>{person.name}</b><small>{note ?? `@${person.username}`}</small></span>
      {children}
    </>
  );
}

// Tạo mới (team = null) hoặc sửa một team; `pick` là người được chọn sẵn.
function TeamModal({ team, pick = [], people, admin, onClose, onDone }) {
  const [name, setName] = useState(team?.name ?? '');
  const [leader, setLeader] = useState(team?.leader?.id);
  const [members, setMembers] = useState(() => [...(team?.members.map((m) => m.id) ?? []), ...pick]);
  const [q, setQ] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);

  const staff = people.filter((p) => p.role === 'nhanvienmkt');
  const leaders = people.filter((p) => p.role === 'leader' || p.role === 'admin');
  const elsewhere = (p) => Boolean(p.team) && p.team !== team?.id;
  const shown = staff.filter((p) => match(p, q));
  const moving = staff.filter((p) => members.includes(p.id) && elsewhere(p));
  const errors = {
    name: name.trim().length < 2 ? 'Nhập tên team, ít nhất 2 ký tự' : '',
    leader: admin && !leader ? 'Chọn người phụ trách team' : '',
    members: members.length ? '' : 'Chọn ít nhất một nhân viên MKT',
  };
  const toggle = (id) => setMembers((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));

  async function save() {
    setTried(true);
    if (Object.values(errors).some(Boolean)) return;
    setBusy(true);
    try {
      await api(team ? `/teams/${team.id}` : '/teams', { method: team ? 'PUT' : 'POST', body: { name: name.trim(), members, ...(admin ? { leader } : {}) } });
      message.success(team ? `Đã lưu team ${name.trim()}` : `Đã tạo team ${name.trim()} với ${members.length} nhân viên`);
      onDone();
    } catch (err) { message.error(err.message); setBusy(false); }
  }

  return (
    <Modal open title={team ? `Sửa team ${team.name}` : 'Tạo team mới'} width={560} onCancel={onClose} onOk={save} confirmLoading={busy}
      okText={team ? 'Lưu thay đổi' : 'Tạo team'} cancelText="Hủy" destroyOnHidden>
      <div className="tm-form">
        <label htmlFor="tm-name">Tên team</label>
        <Input id="tm-name" autoFocus maxLength={50} showCount placeholder="Ví dụ: Team Giày nữ" value={name} status={tried && errors.name ? 'error' : ''} onChange={(e) => setName(e.target.value)} />
        {tried && errors.name && <p className="tm-err">{errors.name}</p>}

        {admin && (
          <>
            <label htmlFor="tm-leader">Người phụ trách</label>
            <Select id="tm-leader" value={leader} onChange={setLeader} placeholder="Chọn leader hoặc admin" status={tried && errors.leader ? 'error' : ''}
              showSearch={searchBy} notFoundContent="Không tìm thấy leader nào"
              options={leaders.map((p) => ({ value: p.id, label: `${p.name} (${p.role === 'admin' ? 'Admin' : 'Leader'})` }))} />
            {tried && errors.leader && <p className="tm-err">{errors.leader}</p>}
          </>
        )}

        <div className="tm-pick-head"><span>Nhân viên MKT</span><small>Đã chọn {members.length}/{staff.length}</small></div>
        {staff.length > 0 && <Input allowClear aria-label="Tìm nhân viên" prefix={<SearchOutlined />} placeholder="Tìm theo tên hoặc tài khoản" value={q} onChange={(e) => setQ(e.target.value)} />}
        <div className="tm-pick">
          {shown.map((p) => {
            const locked = !admin && elsewhere(p);
            const on = members.includes(p.id);
            return (
              <label key={p.id} className={`tm-row${on ? ' on' : ''}${locked ? ' off' : ''}`}>
                <Checkbox checked={on} disabled={locked} onChange={() => toggle(p.id)} />
                <Person person={p}>
                  {elsewhere(p) ? <Tag color={on ? 'orange' : 'default'}>{on ? 'Chuyển từ' : 'Đang ở'} {p.teamName}</Tag> : !p.team && <Tag color="green">Chưa vào team</Tag>}
                </Person>
              </label>
            );
          })}
          {!shown.length && <p className="tm-none">{staff.length ? 'Không có nhân viên phù hợp.' : admin ? 'Chưa có nhân viên MKT nào. Thêm ở trang Người dùng trước.' : 'Chưa có nhân viên MKT nào. Nhờ admin thêm tài khoản.'}</p>}
        </div>
        {tried && errors.members && <p className="tm-err">{errors.members}</p>}
        {moving.length > 0 && <Alert type="warning" showIcon icon={<SwapOutlined />} title={`${moving.map((p) => p.name).join(', ')} sẽ rời team cũ khi bạn lưu.`} />}
        {!admin && staff.some(elsewhere) && <p className="tm-hint">Người đang ở team khác thì chỉ admin chuyển được.</p>}
      </div>
    </Modal>
  );
}

function Leader({ leader, meId }) {
  if (!leader) return <span className="tm-lead none"><CrownOutlined /> Chưa có người phụ trách</span>;
  return (
    <span className="tm-lead">
      <span className={`mini-avatar ur-av ${leader.role}`}>{initial(leader.name)}</span>
      <span className="tm-who"><small><CrownOutlined /> Phụ trách</small><b>{leader.name}{leader.id === meId ? ' (bạn)' : ''}</b></span>
    </span>
  );
}

function TeamCard({ team, tone, admin, meId, onEdit, onRemove, onView }) {
  return (
    <section className={`tm-card tone-${tone}`}>
      <header>
        <span className="tm-ico"><TeamOutlined /></span>
        <div className="tm-title"><h3>{team.name}</h3><small>{team.members.length} nhân viên</small></div>
        {admin && <Leader leader={team.leader} meId={meId} />}
        <div className="tm-acts">
          <Tooltip title="Sửa team"><Button type="text" icon={<EditOutlined />} aria-label={`Sửa team ${team.name}`} onClick={onEdit} /></Tooltip>
          <Tooltip title="Xóa team"><Button type="text" danger icon={<DeleteOutlined />} aria-label={`Xóa team ${team.name}`} onClick={onRemove} /></Tooltip>
        </div>
      </header>
      <ul>
        {team.members.map((m) => (
          <li key={m.id}><Person person={m}><Button type="text" className="tm-view" icon={<EyeOutlined />} onClick={() => onView(m.id)}>Xem dữ liệu</Button></Person></li>
        ))}
        <li className="tm-add"><button type="button" onClick={onEdit}><UserAddOutlined /> {team.members.length ? 'Thêm nhân viên' : 'Team chưa có ai, thêm nhân viên'}</button></li>
      </ul>
    </section>
  );
}

function Stat({ icon, tone, value, label }) {
  return <div className={`tm-stat tone-${tone}`}><span className="tm-ico">{icon}</span><div><b>{value}</b><small>{label}</small></div></div>;
}

export default function Teams({ me, reload, viewAs }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState(null); // { team } khi đang mở hộp tạo/sửa
  const [q, setQ] = useState('');
  const [modal, ctx] = Modal.useModal();
  const admin = me.role === 'admin';

  const load = () => api('/teams').then((d) => { setData(d); setError(''); }, (e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const refresh = () => { setEdit(null); load(); reload(); };

  const free = useMemo(() => (data?.people ?? []).filter((p) => p.role === 'nhanvienmkt' && !p.team), [data]);
  const teams = (data?.teams ?? []).filter((t) => !q.trim() || norm(t.name).includes(norm(q.trim())) || t.members.some((m) => match(m, q)) || (t.leader && match(t.leader, q)));

  const freeShown = free.filter((p) => match(p, q));
  const inTeam = (data?.teams ?? []).reduce((n, t) => n + t.members.length, 0);

  // Thêm nhanh một người vào team có sẵn. Team chưa có người phụ trách thì mở hộp sửa để chọn luôn.
  async function join(person, team) {
    if (admin && !team.leader) { setEdit({ team, pick: [person.id] }); return; }
    try {
      await api(`/teams/${team.id}`, { method: 'PUT', body: { name: team.name, members: [...team.members.map((m) => m.id), person.id], ...(admin ? { leader: team.leader.id } : {}) } });
      message.success(`Đã thêm ${person.name} vào team ${team.name}`);
      refresh();
    } catch (err) { message.error(err.message); }
  }
  const joinMenu = (person) => ({
    items: [
      ...data.teams.map((t) => ({ key: t.id, icon: <TeamOutlined />, label: t.name })),
      ...(data.teams.length ? [{ type: 'divider' }] : []),
      { key: 'new', icon: <PlusOutlined />, label: 'Tạo team mới' },
    ],
    onClick: ({ key }) => (key === 'new' ? setEdit({ team: null, pick: [person.id] }) : join(person, data.teams.find((t) => t.id === key))),
  });

  const remove = (team) => modal.confirm({
    title: `Xóa team ${team.name}?`,
    content: `${team.members.length} nhân viên sẽ trở về trạng thái chưa vào team. Tài khoản và dữ liệu quảng cáo của họ vẫn giữ nguyên.`,
    okText: 'Xóa team', cancelText: 'Hủy', okButtonProps: { danger: true },
    onOk: async () => {
      try { await api(`/teams/${team.id}`, { method: 'DELETE' }); message.success(`Đã xóa team ${team.name}`); refresh(); } catch (err) { message.error(err.message); }
    },
  });

  const create = <Button type="primary" icon={<PlusOutlined />} disabled={!data} onClick={() => setEdit({ team: null })}>Tạo team</Button>;
  return (
    <ConfigProvider theme={THEME}>
      {ctx}
      {edit && <TeamModal team={edit.team} pick={edit.pick} people={data.people} admin={admin} onClose={() => setEdit(null)} onDone={refresh} />}
      {error && <Alert className="tm-alert" type="error" showIcon title={error} action={<Button size="small" onClick={load}>Thử lại</Button>} />}
      {!data && !error && <div className="tm-card"><Skeleton active /></div>}
      {data && (
        <>
          <div className="tm-stats">
            <Stat icon={<TeamOutlined />} tone={0} value={data.teams.length} label={admin ? 'Team' : 'Team của bạn'} />
            <Stat icon={<UserOutlined />} tone={1} value={inTeam} label={admin ? 'Nhân viên đã vào team' : 'Nhân viên trong team'} />
            <Stat icon={<UserAddOutlined />} tone={2} value={free.length} label="Nhân viên chưa vào team" />
          </div>
          <div className="tm-layout">
            <div className="tm-main">
              <div className="tm-bar">
                <Input allowClear aria-label="Tìm team" prefix={<SearchOutlined />} placeholder="Tìm team hoặc nhân viên" value={q} onChange={(e) => setQ(e.target.value)} />
                {create}
              </div>
              <div className="tm-grid">
                {teams.map((t) => <TeamCard key={t.id} team={t} tone={data.teams.indexOf(t) % 5} admin={admin} meId={me.self?.id} onEdit={() => setEdit({ team: t })} onRemove={() => remove(t)} onView={viewAs} />)}
              </div>
              {!teams.length && (
                <div className="tm-card tm-blank">
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={data.teams.length ? 'Không có team nào khớp với từ khóa.' : 'Chưa có team nào. Bấm Tạo team, đặt tên rồi chọn nhân viên MKT.'} />
                </div>
              )}
            </div>
            <aside className="tm-side">
              <section className="tm-free">
                <h4>Chưa vào team <span>{free.length}</span></h4>
                {freeShown.length > 0 ? (
                  <ul>{freeShown.map((p) => (
                    <li key={p.id}><Person person={p}>
                      <Dropdown trigger={['click']} placement="bottomRight" menu={joinMenu(p)}>
                        <Button type="text" className="tm-view" icon={<UserAddOutlined />} aria-label={`Thêm ${p.name} vào team`}>Thêm</Button>
                      </Dropdown>
                    </Person></li>
                  ))}</ul>
                ) : (
                  <p className="tm-none">{free.length ? 'Không có ai khớp với từ khóa.' : data.people.some((p) => p.role === 'nhanvienmkt') ? <><CheckCircleOutlined /> Mọi nhân viên MKT đều đã có team.</> : 'Chưa có nhân viên MKT nào.'}</p>
                )}
              </section>
              <section className="tm-rule">
                <h4><SafetyOutlined /> Ai xem được dữ liệu?</h4>
                <p>{admin ? 'Leader xem được dữ liệu của nhân viên trong team mình phụ trách. Admin xem và sửa được của mọi người.' : 'Bạn xem được dữ liệu của nhân viên trong team mình, nhưng không sửa được.'}</p>
              </section>
            </aside>
          </div>
        </>
      )}
    </ConfigProvider>
  );
}
