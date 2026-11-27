import { Outlet, Link, NavLink, useNavigate } from 'react-router-dom';
import {
    BarChart3,
    CalendarDays,
    ChefHat,
    CreditCard,
    Image,
    LayoutGrid,
    Menu,
    MessageSquare,
    Newspaper,
    Users,
    UserRound,
    Utensils,
    BriefcaseBusiness,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmContext';

// 4 role nội bộ trong Dashboard (Customer dùng CustomerLayout)
const ROLES_ADMIN_MANAGER = ['Admin', 'Manager'];
const ROLES_STAFF = ['Admin', 'Manager', 'Staff'];
const ROLES_KITCHEN = ['Admin', 'Manager', 'Kitchen'];
const ROLES_ALL_STAFF = ['Admin', 'Manager', 'Staff', 'Kitchen'];

const MENU_SECTIONS = [
    {
        groupTitle: 'Executive & Reports',
        items: [
            { path: '/dashboard/analytics', label: 'Business Dashboard', icon: BarChart3, roles: ROLES_ADMIN_MANAGER },
        ],
    },
    {
        groupTitle: 'Operations & Dining',
        items: [
            { path: '/dashboard/reservations', label: 'Reservations', icon: CalendarDays, roles: ROLES_STAFF },
            { path: '/dashboard/tables', label: 'Table Layout', icon: LayoutGrid, roles: ROLES_STAFF },
            { path: '/dashboard/orders', label: 'Orders & Dispatch', icon: Utensils, roles: ROLES_STAFF },
            { path: '/dashboard/order-history', label: 'Order History', icon: Newspaper, roles: ROLES_STAFF },
            { path: '/dashboard/serving', label: 'Complete Serving', icon: Utensils, roles: ROLES_STAFF },
            { path: '/dashboard/kitchen', label: 'Kitchen Display (KDS)', icon: ChefHat, roles: ROLES_KITCHEN },
            { path: '/dashboard/billing', label: 'Billing & Cashier', icon: CreditCard, roles: ROLES_STAFF },
        ],
    },
    {
        groupTitle: 'Inventory & Marketing',
        items: [
            { path: '/dashboard/menu', label: 'Menu & Stock', icon: Menu, roles: ROLES_ALL_STAFF },
            { path: '/dashboard/promotions', label: 'Vouchers', icon: CreditCard, roles: ROLES_ADMIN_MANAGER },
            { path: '/dashboard/banners', label: 'Manage Banners', icon: Image, roles: ROLES_ADMIN_MANAGER },
            { path: '/dashboard/news', label: 'Manage News', icon: Newspaper, roles: ROLES_ADMIN_MANAGER },
            { path: '/dashboard/daily-inventory', label: 'Daily Food Quantity', icon: Utensils, roles: ROLES_KITCHEN },
        ],
    },
    {
        groupTitle: 'Workforce & Accounts',
        items: [
            { path: '/dashboard/employees', label: 'Staff & Schedules', icon: BriefcaseBusiness, roles: ROLES_ADMIN_MANAGER },
            { path: '/dashboard/shifts', label: 'Shift Management', icon: CalendarDays, roles: ROLES_ADMIN_MANAGER },
            { path: '/dashboard/accounts', label: 'Account Management', icon: Users, roles: ROLES_ADMIN_MANAGER },
            { path: '/dashboard/feedback', label: 'Customer Reviews', icon: MessageSquare, roles: ROLES_ADMIN_MANAGER },
            { path: '/dashboard/profile', label: 'My Profile', icon: UserRound, roles: ROLES_ALL_STAFF },
        ],
    },
];

export default function DashboardLayout() {
    const { currentUser, logout } = useAuth();
    const userRole = (currentUser?.role || currentUser?.roleName || '').trim().toLowerCase();
    const navigate = useNavigate();
    const confirm = useConfirm();

    const handleLogout = async () => {
        const shouldLogout = await confirm({
            title: 'Sign out of your account?',
            message: 'You will need to sign in again to continue using the management dashboard.',
            confirmText: 'Sign Out',
            cancelText: 'Stay',
            icon: 'logout',
        });
        if (!shouldLogout) return;
        logout();
        navigate('/login');
    };

    const hasAccess = (allowedRoles) => {
        if (!allowedRoles) return true;
        return allowedRoles.some((r) => r.toLowerCase() === userRole);
    };

    return (
        <div className="h-screen flex flex-col bg-slate-100 overflow-hidden font-sans">
            {/* HEADER MANAGEMENT */}
            <header className="bg-[#081126] text-white h-16 px-6 flex items-center justify-between border-b border-[#DCC8A8]/20 shadow-md">
                <div className="flex items-center space-x-3">
                    <Link to="/" className="font-serif font-bold text-lg text-[#DCC8A8] tracking-wider">
                        Lumière RMS Dashboard
                    </Link>
                    <span className="text-xs bg-[#DCC8A8]/20 border border-[#DCC8A8]/40 text-[#DCC8A8] px-2.5 py-0.5 rounded-full font-bold">
                        Manager & Staff Portal
                    </span>
                </div>

                <div className="flex items-center space-x-4">
                    {/* User Info */}
                    {currentUser && (
                        <div className="flex items-center gap-3">
                            {currentUser.avatar ? (
                                <img
                                    src={currentUser.avatar}
                                    alt={currentUser.name || currentUser.fullName || currentUser.username}
                                    className="w-8 h-8 rounded-full object-cover border border-[#DCC8A8]"
                                />
                            ) : (
                                <div className="w-8 h-8 rounded-full bg-[#DCC8A8] text-[#081126] font-bold flex items-center justify-center text-xs">
                                    {(currentUser.name || currentUser.fullName || currentUser.username || 'U')[0].toUpperCase()}
                                </div>
                            )}
                            <div className="hidden sm:block text-left">
                                <span className="text-xs font-serif font-bold text-[#F5F2EA] block leading-tight">
                                    {currentUser.name || currentUser.fullName || currentUser.username}
                                </span>
                                <span className="text-[9px] font-extrabold uppercase text-[#DCC8A8]">
                                    {currentUser.role || currentUser.roleName}
                                </span>
                            </div>
                        </div>
                    )}

                    <Link
                        to="/dashboard/profile"
                        className="text-xs font-bold text-slate-300 hover:text-[#DCC8A8] transition"
                    >
                        My Profile
                    </Link>

                    <button
                        onClick={handleLogout}
                        className="text-xs font-bold text-rose-300 hover:text-white bg-rose-950/60 hover:bg-rose-900 border border-rose-500/40 px-3 py-1.5 rounded-xl transition cursor-pointer"
                    >
                        Logout
                    </button>

                    <Link
                        to="/"
                        className="text-xs font-bold bg-white/10 hover:bg-white/20 text-white px-3 py-1.5 rounded-xl border border-white/20 transition"
                    >
                        Main Site
                    </Link>
                </div>
            </header>

            <div className="flex flex-1 overflow-hidden">
                {/* SIDEBAR NAVIGATION */}
                <aside className="w-64 h-full overflow-y-auto bg-[#081126] text-white p-4 space-y-6">
                    {MENU_SECTIONS.map((section) => {
                        const allowedItems = section.items.filter((item) => hasAccess(item.roles));
                        if (allowedItems.length === 0) return null;

                        return (
                            <div key={section.groupTitle} className="space-y-2">
                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-3 block">
                                    {section.groupTitle}
                                </span>

                                <div className="space-y-1">
                                    {allowedItems.map((item) => {
                                        const IconComponent = item.icon;
                                        return (
                                            <NavLink
                                                key={item.path}
                                                to={item.path}
                                                end={item.path === '/dashboard/analytics'}
                                                className={({ isActive }) =>
                                                    `flex items-center gap-3 px-3 py-2.5 rounded-2xl text-xs font-bold transition ${isActive
                                                        ? 'bg-[#DCC8A8] text-[#081126] shadow-lg font-black'
                                                        : 'text-slate-300 hover:text-white hover:bg-white/5'
                                                    }`
                                                }
                                            >
                                                <IconComponent size={18} className="shrink-0" />
                                                <span>{item.label}</span>
                                            </NavLink>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </aside>

                {/* MAIN CONTENT AREA */}
                <main className="flex-1 overflow-y-auto p-6 bg-slate-50">
                    <Outlet />
                </main>
            </div>
        </div>
    );
}