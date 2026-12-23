import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

/** Tải một danh sách và chạy thao tác ghi rồi tải lại. */
export function useList(path) {
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const reload = useCallback(() => api(path).then(setItems, (e) => setError(e.message)), [path]);
  useEffect(() => { reload(); }, [reload]);

  async function send(url, method, body) {
    setError('');
    try {
      await api(url, { method, body });
      await reload();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  }
  return { items, error, send, reload };
}

export async function submitForm(event, save) {
  event.preventDefault();
  const form = event.target;
  if (await save(Object.fromEntries(new FormData(form)))) form.reset();
}
