import { useEffect, useState, useCallback } from 'react';
import { useSearchParams, useLocation } from 'react-router-dom';
import IconGlyph from '../../components/common/IconGlyph';
import { useAuth } from '../../context/AuthContext';
import { useConfirm } from '../../context/ConfirmContext';
import { feedbackApi } from '../../api/feedbackApi';

export default function FeedbackManagement() {
    const { currentUser } = useAuth();
    const confirm = useConfirm();
    const [searchParams] = useSearchParams();
    const location = useLocation();

    const isDashboard = location.pathname.startsWith('/dashboard');
    const paramBillId = searchParams.get('billId');
    const paramTableName = searchParams.get('tableName');

    const [feedbacks, setFeedbacks] = useState([]);
    const [loading, setLoading] = useState(true);
    const [selectedFb, setSelectedFb] = useState(null);
    const [replyText, setReplyText] = useState('');
    const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
    const [editingFeedback, setEditingFeedback] = useState(null);
    const [toast, setToast] = useState('');
    const [databaseError, setDatabaseError] = useState('');

    const [newReview, setNewReview] = useState({
        billID: paramBillId ? Number(paramBillId) : '',
        tableName: paramTableName || '',
        customerName: currentUser?.name || currentUser?.fullName || '',
        customerPhone: '',
        rating: 5,
        comment: '',
    });

    const showToast = (msg) => {
        setToast(msg);
        setTimeout(() => setToast(''), 4000);
    };

    // 1. Tải danh sách Feedback từ Database (UC-52)
    const loadFeedbacks = useCallback(async () => {
        setLoading(true);
        try {
            const res = await feedbackApi.getFeedbacks({ pageSize: 50 });
            const items = (res.items || res || []).map((f) => ({
                feedbackID: f.feedbackID,
                id: f.feedbackID,
                billID: f.billID,
                customerID: f.customerID,
                customerName: f.customerName || 'Khách hàng',
                customerPhone: f.customerPhone || '',
                rating: f.rating,
                comment: f.content || '',
                content: f.content || '',
                hidden: f.isHidden,
                date: new Date(f.createdAt).toLocaleString('vi-VN'),
                reply: f.replies?.[0]?.replyContent || '',
                replyCount: f.replyCount || f.replies?.length || 0,
            }));
            setFeedbacks(items);
            setDatabaseError('');
            if (items.length > 0 && !selectedFb) {
                setSelectedFb(items[0]);
            }
        } catch (error) {
            console.error('Error loading feedbacks:', error);
            setDatabaseError(error.message || 'Không thể tải danh sách đánh giá từ cơ sở dữ liệu.');
        } finally {
            setLoading(false);
        }
    }, [selectedFb]);

    useEffect(() => {
        loadFeedbacks();
    }, [loadFeedbacks]);

    // 2. Tự động mở Modal đánh giá khi khách nhảy từ trang thanh toán hóa đơn sang (có ?billId=...)
    useEffect(() => {
        if (paramBillId) {
            setNewReview((prev) => ({
                ...prev,
                billID: Number(paramBillId),
                tableName: paramTableName || '',
                customerName: currentUser?.name || currentUser?.fullName || prev.customerName,
            }));
            setEditingFeedback(null);
            setIsSubmitModalOpen(true);
        }
    }, [paramBillId, paramTableName, currentUser]);

    // 3. Chọn 1 feedback để xem chi tiết
    const handleSelectFeedback = async (fb) => {
        setSelectedFb(fb);
        try {
            const detail = await feedbackApi.getFeedback(fb.feedbackID);
            setSelectedFb({
                ...fb,
                billFinalAmount: detail.billFinalAmount,
                replies: detail.replies || [],
                reply: detail.replies?.[0]?.replyContent || fb.reply || '',
            });
        } catch {
            // fallback
        }
    };

    // 4. UC-54 & UC-55: Tạo mới hoặc Cập nhật Feedback
    const handleSubmitCustomerReview = async (e) => {
        e.preventDefault();

        if (!newReview.billID) {
            showToast('Vui lòng nhập hoặc chọn mã hóa đơn (Bill ID).');
            return;
        }

        // UC-55: Cập nhật Feedback
        if (editingFeedback) {
            try {
                await feedbackApi.updateFeedback(editingFeedback.feedbackID, {
                    rating: Number(newReview.rating),
                    content: newReview.comment,
                });
                showToast('Đã cập nhật đánh giá thành công!');
                setIsSubmitModalOpen(false);
                setEditingFeedback(null);
                loadFeedbacks();
            } catch (err) {
                showToast('Lỗi cập nhật: ' + err.message);
            }
            return;
        }

        // UC-54: Tạo mới Feedback
        try {
            await feedbackApi.createFeedback({
                billID: Number(newReview.billID),
                customerID: currentUser?.customerId || null,
                customerName: newReview.customerName || 'Khách hàng',
                customerPhone: newReview.customerPhone || null,
                rating: Number(newReview.rating),
                content: newReview.comment,
            });
            showToast('Cảm ơn bạn! Đánh giá bữa ăn đã được lưu vào hệ thống.');
            setIsSubmitModalOpen(false);
            setNewReview({
                billID: '',
                tableName: '',
                customerName: currentUser?.name || currentUser?.fullName || '',
                customerPhone: '',
                rating: 5,
                comment: '',
            });
            loadFeedbacks();
        } catch (err) {
            showToast('Lỗi gửi đánh giá: ' + err.message);
        }
    };

    // 5. Chuẩn bị sửa Feedback (UC-55)
    const handleEditFeedback = (feedback) => {
        setEditingFeedback(feedback);
        setNewReview({
            billID: feedback.billID,
            tableName: '',
            customerName: feedback.customerName,
            customerPhone: feedback.customerPhone || '',
            rating: feedback.rating,
            comment: feedback.comment || feedback.content || '',
        });
        setIsSubmitModalOpen(true);
    };

    // 6. Xóa Feedback (UC-56)
    const handleDeleteFeedback = async (feedback) => {
        const shouldDelete = await confirm({
            title: 'Xóa đánh giá này?',
            message: `Đánh giá của "${feedback.customerName}" cho Hóa đơn HD-${String(feedback.billID).padStart(4, '0')} sẽ bị xóa vĩnh viễn khỏi cơ sở dữ liệu.`,
            confirmText: 'Xác nhận xóa',
        });
        if (!shouldDelete) return;

        try {
            await feedbackApi.deleteFeedback(feedback.feedbackID);
            showToast('Đã xóa đánh giá thành công khỏi cơ sở dữ liệu.');
            if (selectedFb?.feedbackID === feedback.feedbackID) {
                setSelectedFb(null);
            }
            loadFeedbacks();
        } catch (err) {
            showToast('Lỗi xóa đánh giá: ' + err.message);
        }
    };

    // 7. Nhân viên / Quản lý trả lời Feedback (UC-57)
    const handleSendReply = async (e) => {
        e.preventDefault();
        if (!replyText.trim() || !selectedFb) return;

        try {
            const empId = Number(currentUser?.employeeId) || 1;
            await feedbackApi.replyFeedback(selectedFb.feedbackID, {
                employeeID: empId,
                replyContent: replyText,
            });
            showToast('Đã gửi phản hồi chính thức từ nhà hàng!');
            setReplyText('');
            loadFeedbacks();
        } catch (err) {
            showToast('Lỗi gửi phản hồi: ' + err.message);
        }
    };

    // 8. Ẩn / Hiện Feedback (UC-58 Moderation)
    const handleToggleHide = async (feedback) => {
        try {
            if (feedback.hidden) {
                await feedbackApi.unhideFeedback(feedback.feedbackID);
                showToast(`Đã hiện lại đánh giá #${feedback.feedbackID}`);
            } else {
                await feedbackApi.hideFeedback(feedback.feedbackID, 'Ẩn bởi quản trị viên');
                showToast(`Đã ẩn đánh giá #${feedback.feedbackID}`);
            }
            loadFeedbacks();
        } catch (err) {
            showToast('Lỗi: ' + err.message);
        }
    };

    return (
        <div className="max-w-7xl mx-auto px-4 py-8 font-sans space-y-8">

            {/* TOAST NOTIFICATION */}
            {toast && (
                <div className="fixed top-20 right-6 z-50 bg-[#081126] text-[#DCC8A8] border border-[#DCC8A8]/40 px-5 py-3 rounded-2xl shadow-2xl flex items-center gap-3 animate-bounce">
                    <span className="font-black text-sm">✦</span>
                    <span className="text-xs font-bold">{toast}</span>
                </div>
            )}

            {/* BANNER CHÀO MỪNG NẾU KHÁCH NHẢY QUA TỪ THANH TOÁN HÓA ĐƠN */}
            {paramBillId && (
                <div className="bg-gradient-to-r from-amber-500/10 via-amber-500/20 to-amber-500/10 border border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-md">
                    <div className="flex items-center gap-3">
                        <span className="text-2xl">🎉</span>
                        <div>
                            <p className="font-serif font-bold text-slate-900 text-sm">
                                Cảm ơn quý khách đã dùng bữa tại Lumière!
                            </p>
                            <p className="text-xs text-slate-600">
                                Bạn vừa thanh toán xong <strong>Hóa đơn HD-{String(paramBillId).padStart(4, '0')}</strong> {paramTableName ? `(Bàn: ${paramTableName})` : ''}. Vui lòng dành chút thời gian chia sẻ cảm nhận của bạn!
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={() => {
                            setEditingFeedback(null);
                            setIsSubmitModalOpen(true);
                        }}
                        className="px-4 py-2 bg-[#081126] text-[#DCC8A8] text-xs font-bold uppercase rounded-xl hover:bg-slate-800 transition whitespace-nowrap shadow"
                    >
                        ⭐ Đánh giá ngay
                    </button>
                </div>
            )}

            {/* HEADER */}
            <div className="bg-[#081126] text-white p-8 rounded-3xl border border-[#DCC8A8]/20 shadow-2xl flex flex-col md:flex-row justify-between items-start md:items-center gap-6 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none"></div>
                <div className="relative z-10">
                    <span className="text-[10px] font-black uppercase text-[#DCC8A8] tracking-[0.3em]">
                        {isDashboard
                            ? '✦ GUEST REVIEWS MANAGEMENT & MODERATION ✦'
                            : '✦ GUEST FEEDBACK & REVIEWS (UC-54, UC-55, UC-56) ✦'}
                    </span>
                    <h1 className="text-3xl sm:text-4xl font-serif font-bold text-[#F5F2EA] mt-1">
                        {isDashboard ? 'Customer Ratings & Reviews Hub' : 'Đánh Giá Trải Nghiệm Bữa Ăn'}
                    </h1>
                    <p className="text-xs text-[#8995AD] mt-1.5">
                        {isDashboard
                            ? 'Quản lý danh sách đánh giá của thực khách, phản hồi chính thức từ nhà hàng và kiểm duyệt nội dung.'
                            : 'Cảm ơn quý khách đã dùng bữa tại Lumière! Hãy chia sẻ cảm nhận về món ăn và dịch vụ để chúng tôi phục vụ tốt hơn.'}
                    </p>
                </div>

                {isDashboard ? (
                    <button
                        onClick={loadFeedbacks}
                        className="relative z-10 px-5 py-3 bg-white/10 hover:bg-white/20 text-[#DCC8A8] border border-[#DCC8A8]/30 font-bold text-xs uppercase tracking-wider rounded-2xl transition cursor-pointer flex items-center gap-2"
                    >
                        <IconGlyph glyph="🔄" size={15} /> Làm mới danh sách
                    </button>
                ) : (
                    <button
                        onClick={() => {
                            setEditingFeedback(null);
                            setIsSubmitModalOpen(true);
                        }}
                        className="relative z-10 px-5 py-3 bg-gradient-to-r from-[#DCC8A8] via-[#ebd9bd] to-[#DCC8A8] text-[#081126] font-extrabold text-xs uppercase tracking-wider rounded-2xl shadow-lg hover:scale-105 transition cursor-pointer flex items-center gap-2"
                    >
                        <IconGlyph glyph="⭐" size={15} /> Viết đánh giá bữa ăn (UC-54)
                    </button>
                )}
            </div>

            {databaseError && (
                <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 font-medium">
                    ⚠️ {databaseError}
                </div>
            )}

            {/* FEEDBACK LIST & DETAIL GRID */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

                {/* REVIEWS LIST */}
                <div className="lg:col-span-2 bg-white rounded-3xl border border-stone-200 shadow-lg overflow-hidden">
                    <div className="p-5 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
                        <h2 className="font-serif font-bold text-[#081126]">Đánh giá từ khách hàng</h2>
                        <span className="text-xs text-slate-500 font-bold">
                            {feedbacks.length} lượt đánh giá trong Database
                        </span>
                    </div>

                    {loading ? (
                        <div className="p-12 text-center">
                            <div className="inline-block w-8 h-8 border-4 border-amber-300 border-t-[#081126] rounded-full animate-spin mb-3"></div>
                            <p className="text-xs font-bold text-slate-500">Đang tải danh sách đánh giá...</p>
                        </div>
                    ) : feedbacks.length === 0 ? (
                        <div className="p-12 text-center text-xs text-slate-400">
                            Chưa có đánh giá nào trong hệ thống. Hãy là người đầu tiên đánh giá!
                        </div>
                    ) : (
                        <div className="divide-y divide-slate-100">
                            {feedbacks.map((fb) => (
                                <div
                                    key={fb.feedbackID}
                                    onClick={() => handleSelectFeedback(fb)}
                                    className={`p-5 hover:bg-slate-50 transition cursor-pointer space-y-2 ${
                                        fb.hidden ? 'opacity-50 bg-slate-100' : ''
                                    } ${selectedFb?.feedbackID === fb.feedbackID ? 'bg-amber-50/50 border-l-4 border-[#081126]' : ''}`}
                                >
                                    <div className="flex justify-between items-start">
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <h3 className="font-serif font-bold text-slate-900 text-base">{fb.customerName}</h3>
                                                <span className="inline-flex items-center gap-0.5 whitespace-nowrap text-amber-500">
                                                    {Array.from({ length: fb.rating }, (_, i) => (
                                                        <IconGlyph key={i} glyph="⭐" size={12} />
                                                    ))}
                                                </span>
                                            </div>
                                            <span className="text-xs font-mono text-amber-900 font-bold block mt-0.5">
                                                Hóa đơn: HD-{String(fb.billID).padStart(4, '0')}
                                            </span>
                                        </div>
                                        <div className="text-right">
                                            <span className="text-[10px] text-slate-400 block">{fb.date}</span>
                                            {fb.hidden && (
                                                <span className="text-[9px] font-bold text-rose-700 uppercase bg-rose-100 px-2 py-0.5 rounded mt-1 inline-block">
                                                    Đã ẩn
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <p className="text-xs text-slate-700 leading-relaxed">&ldquo;{fb.comment}&rdquo;</p>

                                    {fb.reply && (
                                        <div className="bg-slate-100 p-3 rounded-2xl text-xs border border-slate-200 mt-2">
                                            <span className="font-bold text-[#081126] block text-[10px] uppercase">
                                                Lumière Staff Reply:
                                            </span>
                                            <p className="text-slate-700 italic mt-0.5">{fb.reply}</p>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* DETAIL & ACTIONS PANEL */}
                <div>
                    {selectedFb ? (
                        <div className="bg-white rounded-3xl border border-stone-200 shadow-lg p-6 space-y-6 sticky top-20">
                            <div className="border-b border-slate-100 pb-4">
                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                    Chi tiết Đánh Giá #{selectedFb.feedbackID}
                                </span>
                                <h3 className="font-serif text-xl font-bold text-[#081126] mt-0.5">
                                    {selectedFb.customerName}
                                </h3>
                                <div className="mt-1 flex items-center gap-1 text-sm font-bold text-amber-500">
                                    <span className="inline-flex items-center gap-0.5">
                                        {Array.from({ length: selectedFb.rating }, (_, i) => (
                                            <IconGlyph key={i} glyph="⭐" size={14} />
                                        ))}
                                    </span>
                                    <span>({selectedFb.rating}/5 sao)</span>
                                </div>
                                <span className="text-xs font-mono text-slate-500 block mt-1">
                                    Mã Hóa đơn: HD-{String(selectedFb.billID).padStart(4, '0')}
                                </span>
                            </div>

                            <div className="space-y-4 text-xs">
                                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                                    <span className="text-slate-400 block text-[10px] uppercase font-bold">Nội dung nhận xét</span>
                                    <p className="text-slate-800 font-medium mt-1 leading-relaxed">&ldquo;{selectedFb.comment}&rdquo;</p>
                                </div>

                                {/* ACTION BUTTONS */}
                                {isDashboard ? (
                                    /* Dành cho Quản trị viên / Nhân viên */
                                    <div className="pt-1">
                                        <button
                                            type="button"
                                            onClick={() => handleDeleteFeedback(selectedFb)}
                                            className="w-full rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold uppercase text-rose-700 hover:bg-rose-100 shadow-sm transition cursor-pointer"
                                        >
                                            🗑️ Xóa đánh giá spam (UC-56)
                                        </button>
                                    </div>
                                ) : (
                                    /* Dành cho Khách hàng */
                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            onClick={() => handleEditFeedback(selectedFb)}
                                            className="flex-1 rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-bold uppercase text-slate-700 hover:bg-slate-50 shadow-sm transition cursor-pointer"
                                        >
                                            ✏️ Sửa (UC-55)
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDeleteFeedback(selectedFb)}
                                            className="flex-1 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold uppercase text-rose-700 hover:bg-rose-100 shadow-sm transition cursor-pointer"
                                        >
                                            🗑️ Xóa (UC-56)
                                        </button>
                                    </div>
                                )}

                                {/* STAFF REPLY FORM (UC-57 - Chỉ dành cho Nhân viên trong Dashboard) */}
                                {isDashboard && (
                                    <form onSubmit={handleSendReply} className="space-y-2 pt-3 border-t border-slate-100">
                                        <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                            Phản hồi chính thức từ nhà hàng (UC-57)
                                        </label>
                                        <textarea
                                            rows="3"
                                            placeholder="Nhập nội dung phản hồi khách hàng..."
                                            value={replyText}
                                            onChange={(e) => setReplyText(e.target.value)}
                                            className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs"
                                        ></textarea>
                                        <button
                                            type="submit"
                                            className="w-full py-2.5 bg-[#081126] text-[#DCC8A8] font-bold text-xs uppercase rounded-xl hover:bg-slate-800 transition cursor-pointer"
                                        >
                                            Gửi phản hồi
                                        </button>
                                    </form>
                                )}

                                {/* MODERATION HIDE BUTTON (UC-58 - Chỉ dành cho Nhân viên trong Dashboard) */}
                                {isDashboard && (
                                    <button
                                        onClick={() => handleToggleHide(selectedFb)}
                                        className={`w-full py-2 rounded-xl text-xs font-bold uppercase transition cursor-pointer border ${
                                            selectedFb.hidden
                                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                : 'bg-rose-50 text-rose-700 border-rose-200'
                                        }`}
                                    >
                                        {selectedFb.hidden ? 'Hiển thị lại đánh giá' : 'Ẩn đánh giá không phù hợp (UC-58)'}
                                    </button>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-8 text-center text-slate-400">
                            <IconGlyph glyph="⭐" size={36} className="mb-2" />
                            <p className="font-serif font-bold text-slate-600 text-sm">Chọn một đánh giá</p>
                            <p className="text-xs mt-1">để xem chi tiết, sửa, xóa hoặc phản hồi</p>
                        </div>
                    )}
                </div>

            </div>

            {/* SUBMIT / UPDATE MODAL (UC-54 & UC-55) */}
            {isSubmitModalOpen && (
                <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-stone-200">
                        <div className="flex justify-between items-center pb-3 border-b border-stone-200">
                            <div>
                                <h3 className="font-serif font-bold text-lg text-[#081126]">
                                    {editingFeedback ? 'Cập nhật đánh giá (UC-55)' : 'Đánh giá bữa ăn (UC-54)'}
                                </h3>
                                <p className="text-[11px] text-slate-500">
                                    {editingFeedback ? `Chỉnh sửa đánh giá #${editingFeedback.feedbackID}` : 'Chia sẻ trải nghiệm của bạn sau khi dùng bữa'}
                                </p>
                            </div>
                            <button
                                onClick={() => {
                                    setIsSubmitModalOpen(false);
                                    setEditingFeedback(null);
                                }}
                                className="text-slate-400 hover:text-slate-700 font-bold text-base cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleSubmitCustomerReview} className="space-y-4 mt-4 text-xs">
                            {/* BILL ID INFO */}
                            <div>
                                <label className="block font-bold text-slate-700 uppercase mb-1">
                                    Mã Hóa đơn (Bill ID) *
                                </label>
                                <input
                                    type="number"
                                    required
                                    disabled={!!editingFeedback || !!paramBillId}
                                    placeholder="Ví dụ: 1, 2, 3..."
                                    value={newReview.billID}
                                    onChange={(e) => setNewReview({ ...newReview, billID: e.target.value })}
                                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs font-mono font-bold disabled:bg-slate-100 disabled:text-slate-600"
                                />
                                {paramBillId && (
                                    <span className="text-[10px] text-emerald-700 font-bold mt-1 block">
                                        ✓ Đã tự động nhận diện từ Hóa đơn vừa thanh toán
                                    </span>
                                )}
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 uppercase mb-1">Họ tên của bạn</label>
                                    <input
                                        type="text"
                                        placeholder="Ví dụ: Nguyễn Văn A"
                                        value={newReview.customerName}
                                        onChange={(e) => setNewReview({ ...newReview, customerName: e.target.value })}
                                        className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 uppercase mb-1">Số điện thoại</label>
                                    <input
                                        type="tel"
                                        placeholder="09xx..."
                                        value={newReview.customerPhone}
                                        onChange={(e) => setNewReview({ ...newReview, customerPhone: e.target.value })}
                                        className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-700 uppercase mb-1">Điểm đánh giá (Sao)</label>
                                <div className="flex gap-2">
                                    {[5, 4, 3, 2, 1].map((s) => (
                                        <button
                                            key={s}
                                            type="button"
                                            onClick={() => setNewReview({ ...newReview, rating: s })}
                                            className={`flex-1 py-2 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1 cursor-pointer ${
                                                Number(newReview.rating) === s
                                                    ? 'bg-[#081126] text-amber-300 border-[#081126] shadow'
                                                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                            }`}
                                        >
                                            {s} <IconGlyph glyph="⭐" size={12} />
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-700 uppercase mb-1">Cảm nhận của bạn *</label>
                                <textarea
                                    rows="3"
                                    required
                                    placeholder="Chất lượng món ăn, hương vị, không gian và thái độ phục vụ..."
                                    value={newReview.comment}
                                    onChange={(e) => setNewReview({ ...newReview, comment: e.target.value })}
                                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs"
                                ></textarea>
                            </div>

                            <div className="flex justify-end gap-2 pt-3">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsSubmitModalOpen(false);
                                        setEditingFeedback(null);
                                    }}
                                    className="px-4 py-2 bg-slate-200 font-bold uppercase rounded-xl cursor-pointer"
                                >
                                    Hủy
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2 bg-[#081126] text-[#DCC8A8] font-bold uppercase rounded-xl hover:bg-slate-800 transition cursor-pointer"
                                >
                                    {editingFeedback ? 'Lưu thay đổi' : 'Gửi đánh giá'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

        </div>
    );
}
