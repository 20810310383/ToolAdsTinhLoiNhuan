import {
  AimOutlined, ApartmentOutlined, AreaChartOutlined, BarChartOutlined, PieChartOutlined, CalendarOutlined, CheckCircleOutlined, CloseOutlined, CreditCardOutlined, WalletOutlined,
  DollarOutlined, FileTextOutlined, FundOutlined, KeyOutlined, LineChartOutlined, LogoutOutlined, MenuOutlined, NotificationOutlined,
  QuestionCircleOutlined, RiseOutlined, SendOutlined, SettingOutlined, ShoppingCartOutlined, TableOutlined, TagsOutlined, TeamOutlined, UserAddOutlined, UserSwitchOutlined,
} from '@ant-design/icons';

// Mọi biểu tượng của web đều lấy từ bộ icon Ant Design.
const ICONS = {
  w_click: AimOutlined, w_page: FileTextOutlined, w_price: DollarOutlined, w_rise: RiseOutlined, w_lead: UserAddOutlined, w_ok: CheckCircleOutlined,
  logo: AreaChartOutlined, setup: SettingOutlined, report: BarChartOutlined, summary: PieChartOutlined, budgeteffect: RiseOutlined, daily: CalendarOutlined, orders: ShoppingCartOutlined,
  trend: LineChartOutlined, grid: TableOutlined, care: FundOutlined, pricesheet: DollarOutlined, accounts: CreditCardOutlined, accountbudget: WalletOutlined,
  products: TagsOutlined, campaigns: NotificationOutlined, telegram: SendOutlined, users: UserSwitchOutlined, teams: TeamOutlined, guide: QuestionCircleOutlined,
  key: KeyOutlined, exit: LogoutOutlined, menu: MenuOutlined, close: CloseOutlined,
};

export default function Icon({ name }) {
  const Cmp = ICONS[name] || ApartmentOutlined;
  return <Cmp className="app-ico" aria-hidden="true" />;
}
