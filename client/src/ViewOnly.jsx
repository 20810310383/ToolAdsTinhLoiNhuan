import { Alert } from 'antd';
import { EyeOutlined } from '@ant-design/icons';

// Dải nhắc ở trang mà người dùng chỉ có quyền xem
export default function ViewOnly({ children = 'Bạn chỉ có quyền xem trang này. Cần sửa thì nhờ admin cấp thêm quyền.' }) {
  return <Alert className="view-only" type="info" showIcon icon={<EyeOutlined />} title={children} />;
}
