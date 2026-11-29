import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { useEffect } from 'react';
import { useEffect } from 'react';
import { Outlet, Link, NavLink , useLocation, useNavigate } from 'react-router-dom';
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
    const location = useLocation();
    const navigate = useNavigate();
    const { currentUser, authReady, logout } = useAuth();
    const confirm = useConfirm();

    useEffect(() => {
        if (authReady && !currentUser) navigate('/login', { replace: true });
    }, [authReady, currentUser, navigate]);

    if (!authReady || !currentUser) {
        return <div className="min-h-screen flex items-center justify-center text-slate-600">Checking your session...</div>;
    }
    const { currentUser, logout } = useAuth();
    const userRole = (currentUser?.role || currentUser?.roleName || '').trim().toLowerCase();
    const navigate = useNavigate();
    const confirm = useConfirm();

    // Guard: Automatically redirect Customers away from Staff Dashboard to Landing Page ('/')
    useEffect(() => {
        const userRole = currentUser?.roleName || currentUser?.role;
        const isCustomer = userRole === 'Customer' || currentUser?.accountType === 'Customer';
        if (isCustomer) {
            navigate('/', { replace: true });
        }
    }, [currentUser, navigate]);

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
        <div className="min-h-screen bg-slate-100 flex flex-col font-sans">
            {/* MANAGEMENT DASHBOARD HEADER */}
            <header className="bg-[#081126] text-[#F5F2EA] px-6 py-4 flex items-center justify-between border-b border-[#DCC8A8]/20 shadow-md">
                <div className="flex items-center gap-3">
                    <Link to="/" className="font-serif italic text-xl font-bold text-[#F5F2EA] hover:text-[#DCC8A8] transition">
                        Lumière RMS Dashboard
                    </Link>
                    <span className="text-[10px] font-extrabold bg-[#DCC8A8]/20 text-[#DCC8A8] border border-[#DCC8A8]/40 px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                        Manager & Staff Portal
                    </span>
                </div>

                <div className="flex items-center gap-4">
                    {/* Logged in User Badge */}
                    {currentUser && (
                        <div className="flex items-center gap-2 bg-white/10 px-3 py-1.5 rounded-xl border border-white/15">
                            <img
                                src={currentUser.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=120&q=80'}
                                alt={currentUser.fullName || currentUser.username}
                                className="w-6 h-6 rounded-full object-cover border border-[#DCC8A8]"
                            />
                            <div className="text-left">
                                <div className="text-xs font-bold leading-tight">
                                    {currentUser.fullName || currentUser.username}
                                </div>
                                <div className="text-[9px] text-[#DCC8A8] uppercase tracking-wider font-extrabold">
                                    {currentUser.roleName || currentUser.role}
                                </div>
                            </div>
                        </div>
                    )}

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
