import { Outlet, Link, useNavigate } from 'react-router-dom';
import Button from '../components/common/Button';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmContext';
import logoApp from '../assets/logo/logo.png';

export default function CustomerLayout() {
    const { currentUser, logout } = useAuth();
    const navigate = useNavigate();
    const confirm = useConfirm();

    const isCustomer = !currentUser || currentUser?.role === 'Customer' || currentUser?.roleName === 'Customer' || currentUser?.accountType === 'Customer';
    const userRole = currentUser?.roleName || currentUser?.role || 'Customer';
    const displayName = currentUser?.fullName || currentUser?.name || currentUser?.username || 'Customer';

    const handleLogout = async () => {
        const shouldLogout = await confirm({
            title: 'Log out of your account?',
            message: 'Are you sure you want to log out of Lumière Restaurant?',
            confirmText: 'Log Out',
            cancelText: 'Stay',
            icon: 'logout',
        });
        if (!shouldLogout) return;
        logout();
        navigate('/');
    };

    return (
        <div className="min-h-screen flex flex-col bg-slate-100 text-slate-800 relative overflow-x-hidden font-sans">

            {/* Ambient Background Glow */}
            <div className="fixed -top-20 -left-20 w-96 h-96 bg-purple-300/40 rounded-full blur-3xl pointer-events-none"></div>
            <div className="fixed top-1/4 -right-20 w-96 h-96 bg-cyan-300/40 rounded-full blur-3xl pointer-events-none"></div>

            {/* HEADER GALAXY NIGHT */}
            <header className="bg-[#0c2040] border-b border-indigo-900/60 sticky top-0 z-50 shadow-lg">
                <div className="max-w-7xl mx-auto px-4 h-20 flex items-center justify-between">

                    {/* BRAND LOGO */}
                    <Link to="/" className="flex items-center space-x-3 group py-1">
                        <div className="h-12 w-14 sm:w-40 rounded-xl bg-[#0c2040] p-1 flex items-center justify-center shadow-md group-hover:scale-105 transition-transform">
                            <img
                                src={logoApp}
                                alt="Lumière Logo"
                                className="h-full w-full object-contain scale-125"
                            />
                        </div>
                    </Link>

                    <nav className="hidden md:flex space-x-6 font-serif text-sm font-semibold tracking-wider">
                        <Link to="/" className="text-[#fff8e7] hover:text-[#D9C6A5] transition-colors duration-200">
                            HOME
                        </Link>
                        <Link to="/menu" className="text-[#fff8e7] hover:text-[#D9C6A5] transition-colors duration-200">
                            MENU
                        </Link>
                        {isCustomer && currentUser && (
                            <Link to="/my-reservations" className="text-[#fff8e7] hover:text-[#D9C6A5] transition-colors duration-200">
                                MY BOOKINGS
                            </Link>
                        )}
                        <Link to="/news" className="text-[#fff8e7] hover:text-[#D9C6A5] transition-colors duration-200">
                            NEWS
                        </Link>
                        <Link to="/restaurant-layout" className="text-[#fff8e7] hover:text-[#D9C6A5] transition-colors duration-200">
                            LAYOUT
                        </Link>
                    </nav>

                    {/* DYNAMIC AUTH HEADER BUTTONS */}
                    <div className="flex items-center space-x-3">
                        {currentUser ? (
                            <div className="flex items-center gap-3">
                                {/* Profile Link with Avatar */}
                                <Link
                                    to="/profile"
                                    className="flex items-center gap-2 bg-white/10 hover:bg-white/20 border border-[#DCC8A8]/30 px-3 py-1.5 rounded-full transition cursor-pointer"
                                >
                                    <img
                                        src={currentUser.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=120&q=80'}
                                        alt={displayName}
                                        className="w-6 h-6 rounded-full object-cover border border-[#DCC8A8]"
                                    />
                                    <span className="text-xs font-bold text-[#F5F2EA] hidden sm:inline">
                                        {displayName.split(' ')[0]}
                                    </span>
                                    <span className="text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-[#DCC8A8] text-[#081126]">
                                        {userRole}
                                    </span>
                                </Link>

                                {/* Dashboard Switch for Admin/Staff */}
                                {!isCustomer && (
                                    <Link
                                        to="/dashboard/accounts"
                                        className="text-xs font-bold bg-cyan-900/60 hover:bg-cyan-900 text-cyan-200 border border-cyan-500/40 px-3 py-1.5 rounded-full transition"
                                    >
                                        Manager Portal
                                    </Link>
                                )}

                                {/* Logout Button */}
                                <button
                                    onClick={handleLogout}
                                    title="Sign Out"
                                    className="text-xs font-bold text-rose-300 hover:text-rose-100 bg-rose-950/40 hover:bg-rose-900/60 border border-rose-500/30 px-3 py-1.5 rounded-full transition cursor-pointer"
                                >
                                    Logout
                                </button>
                            </div>
                        ) : (
                            <div className="flex items-center gap-3">
                                <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-800/80 border border-amber-400/30 text-amber-300 text-[10px] font-bold uppercase">
                                    <span></span> Guest
                                </span>
                                <Link to="/login">
                                    <Button variant="gold" size="sm" className="font-bold text-xs uppercase cursor-pointer">
                                        Sign In
                                    </Button>
                                </Link>
                            </div>
                        )}
                    </div>

                </div>
            </header>

            {/* MAIN OUTLET CONTAINER */}
            <main className="flex-grow relative z-10">
                <Outlet />
            </main>

            {/* FOOTER */}
            <footer className="bg-[#081126] text-slate-400 pt-16 pb-12 border-t border-slate-800 mt-20 relative z-10">
                <div className="max-w-7xl mx-auto px-4 grid grid-cols-1 md:grid-cols-4 gap-10 font-sans">
                    <div className="space-y-4">
                        <div className="flex items-center space-x-3">
                            <div className="h-10 w-12 rounded-lg bg-[#0c2040] p-1 flex items-center justify-center border border-[#DCC8A8]/30">
                                <img src={logoApp} alt="Lumière" className="h-full w-full object-contain" />
                            </div>
                            <span className="font-serif italic text-xl font-bold text-[#F5F2EA]">Lumière</span>
                        </div>
                        <p className="text-xs text-slate-400 leading-relaxed font-serif italic">
                            &ldquo;Indulge in an unparalleled culinary journey where French elegance meets modern gastronomy.&rdquo;
                        </p>
                    </div>

                    <div>
                        <h4 className="font-serif text-sm font-bold text-[#DCC8A8] uppercase tracking-wider mb-4">Navigation</h4>
                        <ul className="space-y-2 text-xs font-medium">
                            <li><Link to="/" className="hover:text-white transition-colors">Home Page</Link></li>
                            <li><Link to="/menu" className="hover:text-white transition-colors">A La Carte Menu</Link></li>
                            <li><Link to="/news" className="hover:text-white transition-colors">Latest News & Events</Link></li>
                            <li><Link to="/restaurant-layout" className="hover:text-white transition-colors">Dining Areas & Layout</Link></li>
                        </ul>
                    </div>

                    <div>
                        <h4 className="font-serif text-sm font-bold text-[#DCC8A8] uppercase tracking-wider mb-4">Opening Hours</h4>
                        <ul className="space-y-2 text-xs font-medium">
                            <li className="flex justify-between border-b border-slate-800 pb-1.5">
                                <span>Mon - Fri:</span> <span className="text-slate-200">10:00 AM - 10:30 PM</span>
                            </li>
                            <li className="flex justify-between border-b border-slate-800 pb-1.5">
                                <span>Sat - Sun:</span> <span className="text-slate-200">09:00 AM - 11:00 PM</span>
                            </li>
                            <li className="text-amber-400 text-[11px] pt-1">Kitchen closes 45 mins before closing</li>
                        </ul>
                    </div>

                    <div>
                        <h4 className="font-serif text-sm font-bold text-[#DCC8A8] uppercase tracking-wider mb-4">Contact Us</h4>
                        <p className="text-xs text-slate-300 font-medium leading-relaxed mb-3">
                            123 Gourmet Boulevard, District 1, Ho Chi Minh City
                        </p>
                        <p className="text-xs text-amber-300 font-bold mb-1">Hotline: +84 (0) 28 3822 9999</p>
                        <p className="text-xs text-slate-400">Email: reservations@lumiere.com</p>
                    </div>
                </div>

                <div className="max-w-7xl mx-auto px-4 pt-10 mt-10 border-t border-slate-800/80 text-center text-xs text-slate-500 flex flex-col sm:flex-row justify-between items-center gap-4">
                    <p>© 2026 Lumière Restaurant Management System. All rights reserved.</p>
                    <div className="flex space-x-6 text-slate-500 text-xs">
                        <span className="hover:text-slate-400 cursor-pointer">Privacy Policy</span>
                        <span className="hover:text-slate-400 cursor-pointer">Terms of Service</span>
                    </div>
                </div>
            </footer>

        </div>
    );
}
