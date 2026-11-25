import { useEffect } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
    BadgePercent,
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

export default function DashboardLayout() {
    const location = useLocation();
    const navigate = useNavigate();
    const { currentUser, logout } = useAuth();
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

    const navLinks = [
        {
            group: 'Executive & Reports',
            items: [
                { path: '/dashboard/analytics', label: 'Business Dashboard', icon: BarChart3 },
            ]
        },
        {
            group: 'Operations & Dining',
            items: [
                { path: '/dashboard/reservations', label: 'Reservations', icon: CalendarDays },
                { path: '/dashboard/tables', label: 'Table Layout', icon: LayoutGrid },
                { path: '/dashboard/orders', label: 'Orders & Dispatch', icon: Utensils },
                { path: '/dashboard/order-history', label: 'Order History', icon: Newspaper },
                { path: '/dashboard/serving', label: 'Complete Serving', icon: Utensils },
                { path: '/dashboard/kitchen', label: 'Kitchen Display (KDS)', icon: ChefHat },
                { path: '/dashboard/billing', label: 'Billing & Cashier', icon: CreditCard },
            ]
        },
        {
            group: 'Inventory & Marketing',
            items: [
                { path: '/dashboard/menu', label: '📖 Menu & Stock', icon: '📖' },
                { path: '/dashboard/promotions', label: '🎟️ Promotions & Vouchers', icon: '🎟️' },
                { path: '/dashboard/banners', label: 'Manage Banners', icon: Image },
                { path: '/dashboard/news', label: 'Manage News', icon: Newspaper },
                { path: '/dashboard/daily-inventory', label: '🌞 Daily Food Quantity', icon: '🌞' },
            ]
        },
        {
            group: 'Workforce & Accounts',
            items: [
                { path: '/dashboard/employees', label: 'Staff & Schedules', icon: BriefcaseBusiness },
                { path: '/dashboard/shifts', label: 'Shift Management', icon: CalendarDays },
                { path: '/dashboard/accounts', label: 'Account Management', icon: Users },
                { path: '/dashboard/feedback', label: 'Customer Reviews', icon: MessageSquare },
                { path: '/dashboard/profile', label: 'My Profile', icon: UserRound },
            ]
        }
    ];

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
                <aside className="w-64 bg-white border-r border-slate-200 p-4 space-y-5 overflow-y-auto">
                    {navLinks.map((section, idx) => (
                        <div key={idx}>
                            <p className="text-[10px] font-extrabold text-slate-400 px-3 pb-2 uppercase tracking-widest">
                                {section.group}
                            </p>
                            <div className="space-y-1">
                                {section.items.map(item => {
                                    const isActive = location.pathname === item.path || (item.path !== '/dashboard' && location.pathname.startsWith(item.path));
                                    return (
                                        <Link
                                            key={item.path}
                                            to={item.path}
                                            className={`block px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                                                isActive
                                                    ? 'bg-[#081126] text-[#DCC8A8] shadow-md'
                                                    : 'text-slate-700 hover:bg-slate-100'
                                            }`}
                                        >
                                            <span className="flex items-center gap-2.5">
                                                {typeof item.icon === 'string' ? (
                                                    <span
                                                        className="inline-flex items-center justify-center w-[15px] h-[15px] shrink-0"
                                                        aria-hidden="true"
                                                    >
                                                        {item.icon}
                                                    </span>
                                                ) : (
                                                    <item.icon
                                                        size={15}
                                                        strokeWidth={1.8}
                                                        aria-hidden="true"
                                                    />
                                                )}

                                                {item.label}
                                            </span>
                                        </Link>
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </aside>

                {/* MAIN CONTENT AREA */}
                <main className="flex-1 overflow-y-auto p-6 bg-slate-50">
                    <Outlet />
                </main>
            </div>
        </div>
    );
}
