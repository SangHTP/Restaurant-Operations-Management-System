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

    // 1. Load Feedbacks from Database (UC-52)
    const loadFeedbacks = useCallback(async () => {
        setLoading(true);
        try {
            const res = await feedbackApi.getFeedbacks({ pageSize: 50 });
            const items = (res.items || res || []).map((f) => ({
                feedbackID: f.feedbackID,
                id: f.feedbackID,
                billID: f.billID,
                customerID: f.customerID,
                customerName: f.customerName || 'Guest Customer',
                customerPhone: f.customerPhone || '',
                rating: f.rating,
                comment: f.content || '',
                content: f.content || '',
                hidden: f.isHidden,
                date: new Date(f.createdAt).toLocaleString('en-US', {
                    year: 'numeric',
                    month: 'short',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                }),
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
            setDatabaseError(error.message || 'Unable to retrieve customer reviews from database.');
        } finally {
            setLoading(false);
        }
    }, [selectedFb]);

    useEffect(() => {
        loadFeedbacks();
    }, [loadFeedbacks]);

    // 2. Auto-open Review modal when redirected from payment (?billId=...)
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

    // 3. Select a feedback for inspection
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

    // 4. UC-54 & UC-55: Create or Update Feedback
    const handleSubmitCustomerReview = async (e) => {
        e.preventDefault();

        if (!newReview.billID) {
            showToast('Please specify a valid Bill ID.');
            return;
        }

        // UC-55: Update Feedback
        if (editingFeedback) {
            try {
                await feedbackApi.updateFeedback(editingFeedback.feedbackID, {
                    rating: Number(newReview.rating),
                    content: newReview.comment,
                });
                showToast('Your feedback has been updated successfully!');
                setIsSubmitModalOpen(false);
                setEditingFeedback(null);
                loadFeedbacks();
            } catch (err) {
                showToast('Update failed: ' + err.message);
            }
            return;
        }

        // UC-54: Create Feedback
        try {
            await feedbackApi.createFeedback({
                billID: Number(newReview.billID),
                customerID: currentUser?.customerId || null,
                customerName: newReview.customerName || 'Guest Customer',
                customerPhone: newReview.customerPhone || null,
                rating: Number(newReview.rating),
                content: newReview.comment,
            });
            showToast('Thank you! Your dining review has been submitted to the database.');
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
            showToast('Submission failed: ' + err.message);
        }
    };

    // 5. Initiate Edit Feedback (UC-55)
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

    // 6. Delete Feedback (UC-56)
    const handleDeleteFeedback = async (feedback) => {
        const shouldDelete = await confirm({
            title: 'Delete this review?',
            message: `Review by "${feedback.customerName}" for Bill HD-${String(feedback.billID).padStart(4, '0')} will be permanently deleted from the database.`,
            confirmText: 'Delete Feedback',
        });
        if (!shouldDelete) return;

        try {
            await feedbackApi.deleteFeedback(feedback.feedbackID);
            showToast('Feedback has been permanently deleted from the database.');
            if (selectedFb?.feedbackID === feedback.feedbackID) {
                setSelectedFb(null);
            }
            loadFeedbacks();
        } catch (err) {
            showToast('Delete failed: ' + err.message);
        }
    };

    // 7. Staff Reply to Feedback (UC-57)
    const handleSendReply = async (e) => {
        e.preventDefault();
        if (!replyText.trim() || !selectedFb) return;

        try {
            const empId = Number(currentUser?.employeeId) || 1;
            await feedbackApi.replyFeedback(selectedFb.feedbackID, {
                employeeID: empId,
                replyContent: replyText,
            });
            showToast('Official restaurant response posted successfully!');
            setReplyText('');
            loadFeedbacks();
        } catch (err) {
            showToast('Reply failed: ' + err.message);
        }
    };

    // 8. Moderate: Hide / Unhide Feedback (UC-58)
    const handleToggleHide = async (feedback) => {
        try {
            if (feedback.hidden) {
                await feedbackApi.unhideFeedback(feedback.feedbackID);
                showToast(`Review #${feedback.feedbackID} is now visible.`);
            } else {
                await feedbackApi.hideFeedback(feedback.feedbackID, 'Moderated by restaurant administrator');
                showToast(`Review #${feedback.feedbackID} has been hidden.`);
            }
            loadFeedbacks();
        } catch (err) {
            showToast('Moderation failed: ' + err.message);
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

            {/* POST-PAYMENT WELCOME BANNER */}
            {paramBillId && (
                <div className="bg-gradient-to-r from-amber-500/10 via-amber-500/20 to-amber-500/10 border border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-md">
                    <div className="flex items-center gap-3">
                        <span className="text-2xl">🎉</span>
                        <div>
                            <p className="font-serif font-bold text-slate-900 text-sm">
                                Thank you for dining with us at Lumière!
                            </p>
                            <p className="text-xs text-slate-600">
                                You recently completed payment for <strong>Bill HD-{String(paramBillId).padStart(4, '0')}</strong> {paramTableName ? `(${paramTableName})` : ''}. We would love to hear your feedback!
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={() => {
                            setEditingFeedback(null);
                            setIsSubmitModalOpen(true);
                        }}
                        className="px-4 py-2 bg-[#081126] text-[#DCC8A8] text-xs font-bold uppercase rounded-xl hover:bg-slate-800 transition whitespace-nowrap shadow cursor-pointer"
                    >
                        ⭐ Review Now
                    </button>
                </div>
            )}

            {/* HEADER */}
            <div className="bg-[#081126] text-white p-8 rounded-3xl border border-[#DCC8A8]/20 shadow-2xl flex flex-col md:flex-row justify-between items-start md:items-center gap-6 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none"></div>
                <div className="relative z-10">
                    <span className="text-[10px] font-black uppercase text-[#DCC8A8] tracking-[0.3em]">

                    </span>
                    <h1 className="text-3xl sm:text-4xl font-serif font-bold text-[#F5F2EA] mt-1">
                        {isDashboard ? 'Customer Ratings & Reviews Hub' : 'Guest Dining Experience Feedback'}
                    </h1>
                    <p className="text-xs text-[#8995AD] mt-1.5">
                        {isDashboard
                            ? 'Monitor customer dining reviews, post official management responses, and moderate feedback.'
                            : 'Thank you for dining at Lumière! Please share your thoughts on our cuisine and hospitality to help us serve you better.'}
                    </p>
                </div>

                {isDashboard ? (
                    <button
                        onClick={loadFeedbacks}
                        className="relative z-10 px-5 py-3 bg-white/10 hover:bg-white/20 text-[#DCC8A8] border border-[#DCC8A8]/30 font-bold text-xs uppercase tracking-wider rounded-2xl transition cursor-pointer flex items-center gap-2"
                    >
                        <IconGlyph glyph="🔄" size={15} /> Refresh Reviews
                    </button>
                ) : (
                    <button
                        onClick={() => {
                            setEditingFeedback(null);
                            setIsSubmitModalOpen(true);
                        }}
                        className="relative z-10 px-5 py-3 bg-gradient-to-r from-[#DCC8A8] via-[#ebd9bd] to-[#DCC8A8] text-[#081126] font-extrabold text-xs uppercase tracking-wider rounded-2xl shadow-lg hover:scale-105 transition cursor-pointer flex items-center gap-2"
                    >
                        <IconGlyph glyph="⭐" size={15} /> Write a Review (UC-54)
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
                        <h2 className="font-serif font-bold text-[#081126]">Customer Reviews</h2>
                        <span className="text-xs text-slate-500 font-bold">
                            {feedbacks.length} reviews in Database
                        </span>
                    </div>

                    {loading ? (
                        <div className="p-12 text-center">
                            <div className="inline-block w-8 h-8 border-4 border-amber-300 border-t-[#081126] rounded-full animate-spin mb-3"></div>
                            <p className="text-xs font-bold text-slate-500">Loading customer reviews from database...</p>
                        </div>
                    ) : feedbacks.length === 0 ? (
                        <div className="p-12 text-center text-xs text-slate-400">
                            No customer reviews found in database. Be the first to share your experience!
                        </div>
                    ) : (
                        <div className="divide-y divide-slate-100">
                            {feedbacks.map((fb) => (
                                <div
                                    key={fb.feedbackID}
                                    onClick={() => handleSelectFeedback(fb)}
                                    className={`p-5 hover:bg-slate-50 transition cursor-pointer space-y-2 ${fb.hidden ? 'opacity-50 bg-slate-100' : ''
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
                                                Bill Reference: HD-{String(fb.billID).padStart(4, '0')}
                                            </span>
                                        </div>
                                        <div className="text-right">
                                            <span className="text-[10px] text-slate-400 block">{fb.date}</span>
                                            {fb.hidden && (
                                                <span className="text-[9px] font-bold text-rose-700 uppercase bg-rose-100 px-2 py-0.5 rounded mt-1 inline-block">
                                                    Hidden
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
                                    Review Detail #{selectedFb.feedbackID}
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
                                    <span>({selectedFb.rating}/5 stars)</span>
                                </div>
                                <span className="text-xs font-mono text-slate-500 block mt-1">
                                    Bill Reference: HD-{String(selectedFb.billID).padStart(4, '0')}
                                </span>
                            </div>

                            <div className="space-y-4 text-xs">
                                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                                    <span className="text-slate-400 block text-[10px] uppercase font-bold">Review Comment</span>
                                    <p className="text-slate-800 font-medium mt-1 leading-relaxed">&ldquo;{selectedFb.comment}&rdquo;</p>
                                </div>

                                {/* ACTION BUTTONS */}
                                {isDashboard ? (
                                    /* Staff/Manager Action */
                                    <div className="pt-1">
                                        <button
                                            type="button"
                                            onClick={() => handleDeleteFeedback(selectedFb)}
                                            className="w-full rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold uppercase text-rose-700 hover:bg-rose-100 shadow-sm transition cursor-pointer"
                                        >
                                            🗑️ Delete Spam Review (UC-56)
                                        </button>
                                    </div>
                                ) : (
                                    /* Customer Action */
                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            onClick={() => handleEditFeedback(selectedFb)}
                                            className="flex-1 rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-bold uppercase text-slate-700 hover:bg-slate-50 shadow-sm transition cursor-pointer"
                                        >
                                            ✏️ Edit (UC-55)
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDeleteFeedback(selectedFb)}
                                            className="flex-1 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold uppercase text-rose-700 hover:bg-rose-100 shadow-sm transition cursor-pointer"
                                        >
                                            🗑️ Delete (UC-56)
                                        </button>
                                    </div>
                                )}

                                {/* STAFF REPLY FORM (UC-57 - Manager Dashboard only) */}
                                {isDashboard && (
                                    <form onSubmit={handleSendReply} className="space-y-2 pt-3 border-t border-slate-100">
                                        <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                            Official Management Reply (UC-57)
                                        </label>
                                        <textarea
                                            rows="3"
                                            placeholder="Write an official response to this review..."
                                            value={replyText}
                                            onChange={(e) => setReplyText(e.target.value)}
                                            className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs"
                                        ></textarea>
                                        <button
                                            type="submit"
                                            className="w-full py-2.5 bg-[#081126] text-[#DCC8A8] font-bold text-xs uppercase rounded-xl hover:bg-slate-800 transition cursor-pointer"
                                        >
                                            Post Official Reply
                                        </button>
                                    </form>
                                )}

                                {/* MODERATION HIDE BUTTON (UC-58 - Manager Dashboard only) */}
                                {isDashboard && (
                                    <button
                                        onClick={() => handleToggleHide(selectedFb)}
                                        className={`w-full py-2 rounded-xl text-xs font-bold uppercase transition cursor-pointer border ${selectedFb.hidden
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : 'bg-rose-50 text-rose-700 border-rose-200'
                                            }`}
                                    >
                                        {selectedFb.hidden ? 'Restore / Unhide Review' : 'Hide Inappropriate Review (UC-58)'}
                                    </button>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-8 text-center text-slate-400">
                            <IconGlyph glyph="⭐" size={36} className="mb-2" />
                            <p className="font-serif font-bold text-slate-600 text-sm">Select a customer review</p>
                            <p className="text-xs mt-1">to inspect details, reply officially, or moderate</p>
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
                                    {editingFeedback ? 'Update Your Feedback (UC-55)' : 'Submit Customer Review (UC-54)'}
                                </h3>
                                <p className="text-[11px] text-slate-500">
                                    {editingFeedback ? `Editing review #${editingFeedback.feedbackID}` : 'Share your dining experience with our dishes and hospitality'}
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
                                    Bill Reference (Bill ID) *
                                </label>
                                <input
                                    type="number"
                                    required
                                    disabled={!!editingFeedback || !!paramBillId}
                                    placeholder="e.g. 1, 2, 3..."
                                    value={newReview.billID}
                                    onChange={(e) => setNewReview({ ...newReview, billID: e.target.value })}
                                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs font-mono font-bold disabled:bg-slate-100 disabled:text-slate-600"
                                />
                                {paramBillId && (
                                    <span className="text-[10px] text-emerald-700 font-bold mt-1 block">
                                        ✓ Automatically recognized from your paid bill
                                    </span>
                                )}
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 uppercase mb-1">Your Full Name</label>
                                    <input
                                        type="text"
                                        placeholder="e.g. Alexander Wright"
                                        value={newReview.customerName}
                                        onChange={(e) => setNewReview({ ...newReview, customerName: e.target.value })}
                                        className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 uppercase mb-1">Phone Number</label>
                                    <input
                                        type="tel"
                                        placeholder="e.g. +84 9xx..."
                                        value={newReview.customerPhone}
                                        onChange={(e) => setNewReview({ ...newReview, customerPhone: e.target.value })}
                                        className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-xs"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-700 uppercase mb-1">Rating (Stars)</label>
                                <div className="flex gap-2">
                                    {[5, 4, 3, 2, 1].map((s) => (
                                        <button
                                            key={s}
                                            type="button"
                                            onClick={() => setNewReview({ ...newReview, rating: s })}
                                            className={`flex-1 py-2 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1 cursor-pointer ${Number(newReview.rating) === s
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
                                <label className="block font-bold text-slate-700 uppercase mb-1">Your Review / Comments *</label>
                                <textarea
                                    rows="3"
                                    required
                                    placeholder="Tell us about the food quality, taste, ambiance, and service..."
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
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2 bg-[#081126] text-[#DCC8A8] font-bold uppercase rounded-xl hover:bg-slate-800 transition cursor-pointer"
                                >
                                    {editingFeedback ? 'Save Changes' : 'Submit Review'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

        </div>
    );
}
