import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

export default function ProtectedRoute({ allowedRoles }) {
    const { currentUser, loading } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();

    if (loading) {
        return (
            <div className="flex h-screen w-full items-center justify-center bg-[#081126] text-[#DCC8A8]">
                <div className="text-center space-y-3">
                    <div className="inline-block w-8 h-8 border-4 border-[#DCC8A8]/30 border-t-[#DCC8A8] rounded-full animate-spin"></div>
                    <p className="font-serif text-xs tracking-widest uppercase">Đang kiểm tra quyền...</p>
                </div>
            </div>
        );
    }

    if (!currentUser) {
        return <Navigate to="/login" state={{ from: location }} replace />;
    }

    const userRole = (currentUser?.role || currentUser?.roleName || '').trim().toLowerCase();

    const isAllowed =
        !allowedRoles ||
        allowedRoles.some((role) => role.trim().toLowerCase() === userRole);

    if (!isAllowed) {
        return (
            <div className="flex h-screen w-full flex-col items-center justify-center bg-[#081126] text-white p-6 text-center">
                <div className="w-16 h-16 bg-rose-500/20 text-rose-400 rounded-3xl flex items-center justify-center text-3xl mb-4 border border-rose-500/30">
                    🚫
                </div>
                <h2 className="text-2xl font-serif font-bold text-[#F5F2EA]">403 - Truy Cập Bị Từ Chối</h2>
                <p className="text-xs text-slate-400 mt-2 max-w-md">
                    Tài khoản của bạn mang vai trò <strong className="text-amber-400">[{currentUser?.role || currentUser?.roleName || 'Không xác định'}]</strong> không có quyền truy cập vào chức năng này.
                </p>
                <button
                    onClick={() => navigate(-1)}
                    className="mt-6 px-6 py-2.5 bg-[#DCC8A8] text-[#081126] font-bold text-xs uppercase rounded-xl hover:bg-[#ebd9bd] transition cursor-pointer"
                >
                    ← Quay lại trang trước
                </button>
            </div>
        );
    }

    return <Outlet />;
}