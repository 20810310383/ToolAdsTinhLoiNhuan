import { useState } from 'react';
import { LockOutlined } from '@ant-design/icons';
import { Input, Modal, message } from 'antd';
import { api } from './api.js';

export default function PasswordModal({ onClose, onDone }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    if (password.length < 8) return setError('Mật khẩu cần ít nhất 8 ký tự');
    if (password !== again) return setError('Hai lần nhập chưa giống nhau');
    setBusy(true);
    try {
      await api('/me/password', { method: 'PUT', body: { password } });
      message.success('Đã đổi mật khẩu. Hãy đăng nhập lại bằng mật khẩu mới.');
      onDone();
    } catch (err) { setError(err.message); setBusy(false); }
  }
  const field = (value, set) => ({ value, prefix: <LockOutlined />, autoComplete: 'new-password', onPressEnter: save, onChange: (e) => { set(e.target.value); setError(''); } });
  return (
    <Modal open title="Đổi mật khẩu của bạn" width={420} onCancel={onClose} onOk={save} okText="Đổi mật khẩu" cancelText="Hủy" confirmLoading={busy}>
      <div className="tm-form">
        <label htmlFor="pw-1">Mật khẩu mới</label>
        <Input.Password id="pw-1" autoFocus placeholder="Ít nhất 8 ký tự" {...field(password, setPassword)} />
        <label htmlFor="pw-2">Nhập lại mật khẩu mới</label>
        <Input.Password id="pw-2" {...field(again, setAgain)} />
        {error ? <p className="tm-err" role="alert">{error}</p> : <p className="tm-hint">Đổi xong, bạn sẽ đăng nhập lại trên mọi thiết bị.</p>}
      </div>
    </Modal>
  );
}
