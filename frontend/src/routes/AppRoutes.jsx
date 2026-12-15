import { Routes as RouterRoutes, Route as RouterRoute, Navigate } from 'react-router-dom';

// Protected Route Guard & Auth
import ProtectedRoute from '../components/common/Route';
import { useAuth } from '../context/AuthContext';

// Layouts
import CustomerLayout from '../layouts/CustomerLayout';
import DashboardLayout from '../layouts/DashboardLayout';

// Pages - Guest & Customer & Auth
import Home from '../pages/guest/Home';
import Menu from '../pages/guest/Menu';
import News from '../pages/guest/News';
import RestaurantLayout from '../pages/guest/RestaurantLayout';
import CustomerHome from '../pages/customer/CustomerHome';
import MyReservations from '../pages/customer/MyReservations';
import Login from '../pages/auth/Login';
import Register from '../pages/auth/Register';
import ForgotPassword from '../pages/auth/ForgotPassword';

// Pages - Profile & Operations
import Profile from '../pages/profile/Profile';
import AccountManagement from '../pages/manager/AccountManagement';
import TableLayout from '../pages/manager/TableLayout';
import ReservationManagement from '../pages/reservation/ReservationManagement';
import OrderManagement from '../pages/order/OrderManagement';
import OrderHistory from '../pages/order/OrderHistory';
import CompleteServing from '../pages/order/CompleteServing';
import KitchenDisplay from '../pages/kitchen/KitchenDisplay';
import BillingPayment from '../pages/billing/BillingPayment';
import PromotionManagement from '../pages/promotion/PromotionManagement';
import EmployeeScheduleManagement from '../pages/employee/EmployeeScheduleManagement';
import ShiftManagement from '../pages/employee/ShiftManagement';
import AnalyticsDashboard from '../pages/dashboard/AnalyticsDashboard';
import FeedbackManagement from '../pages/feedback/FeedbackManagement';
import BannerManagement from '../pages/manager/BannerManagement';
import NewsManagement from '../pages/manager/NewsManagement';
import DailyInventoryManagement from '../pages/manager/DailyInventoryManagement';

// Điều hướng trang mặc định khi vào /dashboard theo đúng 4 role nội bộ
function DashboardIndexRedirect() {
    const { currentUser } = useAuth();
    const role = (currentUser?.role || currentUser?.roleName || '').trim().toLowerCase();

    if (role === 'owner' || role === 'admin') {
        return <Navigate to="/dashboard/analytics" replace />;
    }
    if (role === 'manager') {
        // Manager không xem Business Dashboard -> chuyển thẳng vào Reservations
        return <Navigate to="/dashboard/reservations" replace />;
    }
    if (role === 'kitchen') {
        return <Navigate to="/dashboard/kitchen" replace />;
    }
    if (role === 'staff') {
        return <Navigate to="/dashboard/tables" replace />;
    }
    return <Navigate to="/dashboard/profile" replace />;
}

export default function AppRoutes() {
    // 5 Role chính: Owner/Admin, Manager, Staff, Kitchen, Customer
    const ROLES_OWNER_ONLY = ['Owner', 'Admin'];
    const ROLES_ADMIN_MANAGER = ['Owner', 'Admin', 'Manager'];
    const ROLES_STAFF = ['Owner', 'Admin', 'Manager', 'Staff'];
    const ROLES_KITCHEN = ['Owner', 'Admin', 'Manager', 'Kitchen'];
    const ROLES_ALL_STAFF = ['Owner', 'Admin', 'Manager', 'Staff', 'Kitchen'];
    const ROLES_CUSTOMER = ['Customer', 'Owner', 'Admin', 'Manager'];

    return (
        <RouterRoutes>
            {/* ============================================================
                1. PORTAL DÀNH CHO KHÁCH (Public Portal)
            ============================================================ */}
            <RouterRoute path="/" element={<CustomerLayout />}>
                <RouterRoute index element={<Home />} />
                <RouterRoute path="menu" element={<Menu />} />
                <RouterRoute path="news" element={<News />} />
                <RouterRoute path="restaurant-info" element={<News />} />
                <RouterRoute path="restaurant-layout" element={<RestaurantLayout />} />
                <RouterRoute path="reservations" element={<Navigate to="/restaurant-layout" replace />} />

                {/* Các trang dành riêng cho Khách hàng đã đăng nhập */}
                <RouterRoute element={<ProtectedRoute allowedRoles={ROLES_CUSTOMER} />}>
                    <RouterRoute path="customer-home" element={<CustomerHome />} />
                    <RouterRoute path="profile" element={<Profile />} />
                    <RouterRoute path="my-reservations" element={<MyReservations />} />
                    <RouterRoute path="feedback" element={<FeedbackManagement />} />
                </RouterRoute>
            </RouterRoute>

            {/* ============================================================
                2. XÁC THỰC (Public Auth)
            ============================================================ */}
            <RouterRoute path="/login" element={<Login />} />
            <RouterRoute path="/register" element={<Register />} />
            <RouterRoute path="/forgot-password" element={<ForgotPassword />} />

            {/* ============================================================
                3. STANDALONE STATIONS (Trang trạm làm việc độc lập)
            ============================================================ */}
            <RouterRoute element={<ProtectedRoute allowedRoles={ROLES_STAFF} />}>
                <RouterRoute path="/staff" element={<OrderManagement />} />
            </RouterRoute>

            <RouterRoute element={<ProtectedRoute allowedRoles={ROLES_KITCHEN} />}>
                <RouterRoute path="/kitchen" element={<KitchenDisplay />} />
            </RouterRoute>

            {/* ============================================================
                4. PHÂN HỆ QUẢN TRỊ & VẬN HÀNH NỘI BỘ (/dashboard/...)
            ============================================================ */}
            <RouterRoute element={<ProtectedRoute allowedRoles={ROLES_ALL_STAFF} />}>
                <RouterRoute path="/dashboard" element={<DashboardLayout />}>
                    {/* Tự chuyển hướng về màn hình chính theo role */}
                    <RouterRoute index element={<DashboardIndexRedirect />} />

                    {/* Dùng chung cho cả 4 role nội bộ (hồ sơ & đăng ký/xem ca làm) */}
                    <RouterRoute path="profile" element={<Profile />} />
                    <RouterRoute path="shifts" element={<ShiftManagement />} />

                    {/* NHÓM 1: CHỈ OWNER / ADMIN */}
                    <RouterRoute element={<ProtectedRoute allowedRoles={ROLES_OWNER_ONLY} />}>
                        <RouterRoute path="analytics" element={<AnalyticsDashboard />} />
                    </RouterRoute>

                    {/* NHÓM 2: OWNER / ADMIN & MANAGER */}
                    <RouterRoute element={<ProtectedRoute allowedRoles={ROLES_ADMIN_MANAGER} />}>
                        <RouterRoute path="reservations" element={<ReservationManagement />} />
                        <RouterRoute path="menu" element={<Menu />} />
                        <RouterRoute path="promotions" element={<PromotionManagement />} />
                        <RouterRoute path="banners" element={<BannerManagement />} />
                        <RouterRoute path="news" element={<NewsManagement />} />
                        <RouterRoute path="employees" element={<EmployeeScheduleManagement />} />
                        <RouterRoute path="accounts" element={<AccountManagement />} />
                        <RouterRoute path="feedback" element={<FeedbackManagement />} />
                    </RouterRoute>

                    {/* NHÓM 3: STAFF (Bàn, Gọi món, Lịch sử đơn, Phục vụ, Thu ngân) */}
                    <RouterRoute element={<ProtectedRoute allowedRoles={ROLES_STAFF} />}>
                        <RouterRoute path="tables" element={<TableLayout />} />
                        <RouterRoute path="orders" element={<OrderManagement />} />
                        <RouterRoute path="order-history" element={<OrderHistory />} />
                        <RouterRoute path="serving" element={<CompleteServing />} />
                        <RouterRoute path="billing" element={<BillingPayment />} />
                    </RouterRoute>

                    {/* NHÓM 4: KITCHEN (Bếp KDS & Xem số lượng món hằng ngày) */}
                    <RouterRoute element={<ProtectedRoute allowedRoles={ROLES_KITCHEN} />}>
                        <RouterRoute path="kitchen" element={<KitchenDisplay />} />
                        <RouterRoute path="daily-inventory" element={<DailyInventoryManagement />} />
                    </RouterRoute>
                </RouterRoute>
            </RouterRoute>

            {/* ============================================================
                5. LINK KHÔNG TỒN TẠI -> Tự chuyển hướng về Trang chủ
            ============================================================ */}
            <RouterRoute path="*" element={<Navigate to="/" replace />} />
        </RouterRoutes>
    );
}