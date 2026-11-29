import { useEffect, useState } from 'react';
import IconGlyph from '../../components/common/IconGlyph';
import { useConfirm } from '../../context/ConfirmContext';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5249/api';

export default function CompleteServing() {
    const confirm = useConfirm();
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(false);
    const [toast, setToast] = useState('');

    const showToast = (msg) => {
        setToast(msg);
        setTimeout(() => setToast(''), 3500);
    };

    // 1. TẢI DANH SÁCH ĐƠN ĐANG PHỤC VỤ TỪ DATABASE
    const fetchServingOrders = async () => {
        setLoading(true);
        try {
            const res = await fetch(`${BASE_URL}/serving/orders`);
            if (res.ok) {
                const data = await res.json();
                setOrders(data);
            }
        } catch (error) {
            showToast('Lỗi tải danh sách phục vụ: ' + error.message);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchServingOrders();
        // Tự động tải lại sau mỗi 10 giây để đồng bộ với bếp
        const interval = setInterval(fetchServingOrders, 10000);
        return () => clearInterval(interval);
    }, []);

    // 2. BẬT / TẮT TRẠNG THÁI MÓN ĐÃ BƯNG (SERVED)
    const handleToggleItemServed = async (orderId, itemId) => {
        try {
            const res = await fetch(`${BASE_URL}/serving/items/${itemId}/toggle`, {
                method: 'PATCH'
            });
            if (!res.ok) throw new Error('Không thể cập nhật trạng thái món');

            setOrders(prev => prev.map(o => {
                if (o.id === orderId) {
                    const updatedItems = o.items.map(it => it.id === itemId ? { ...it, served: !it.served } : it);
                    return { ...o, items: updatedItems };
                }
                return o;
            }));
        } catch (error) {
            showToast(error.message);
        }
    };

    // 3. ĐÁNH DẤU TẤT CẢ MÓN TRONG BÀN ĐÃ LÊN HẾT
    const handleMarkAllServed = async (orderId) => {
        try {
            const res = await fetch(`${BASE_URL}/serving/orders/${orderId}/mark-all-served`, {
                method: 'POST'
            });
            if (!res.ok) throw new Error('Cập nhật thất bại');

            setOrders(prev => prev.map(o => {
                if (o.id === orderId) {
                    return { ...o, items: o.items.map(it => ({ ...it, served: true })) };
                }
                return o;
            }));
            showToast(`Đã đánh dấu tất cả món của đơn #${orderId} đã lên bàn!`);
        } catch (error) {
            showToast(error.message);
        }
    };

    // 4. XÁC NHẬN HOÀN TẤT PHỤC VỤ BÀN (SẴN SÀNG CHO THU NGÂN TÍNH TIỀN)
    const handleCompleteServing = async (orderId) => {
        const shouldComplete = await confirm({
            title: 'Hoàn tất phục vụ?',
            message: `Xác nhận đơn #${orderId} đã được phục vụ đầy đủ tất cả món cho khách. Bàn sẵn sàng xuất hóa đơn.`,
            confirmText: 'Hoàn tất phục vụ',
            tone: 'warning',
        });
        if (!shouldComplete) return;

        try {
            const res = await fetch(`${BASE_URL}/serving/orders/${orderId}/complete`, {
                method: 'POST'
            });
            if (!res.ok) throw new Error('Không thể hoàn tất đơn hàng');

            setOrders(prev => prev.filter(o => o.id !== orderId));
            showToast(`Đơn #${orderId} đã hoàn tất phục vụ! Đã chuyển sang Thu ngân.`);
        } catch (error) {
            showToast(error.message);
        }
    };

    return (
        <div className="max-w-7xl mx-auto px-4 py-8 font-sans space-y-8">

            {/* Toast */}
            {toast && (
                <div className="fixed top-20 right-6 z-50 bg-[#081126] text-[#DCC8A8] border border-[#DCC8A8]/40 px-5 py-3 rounded-2xl shadow-2xl flex items-center gap-3 animate-bounce">
                    <IconGlyph glyph="✦" size={16} />
                    <span className="text-xs font-bold">{toast}</span>
                </div>
            )}

            {/* Header */}
            <div className="bg-[#081126] text-white p-8 rounded-3xl border border-[#DCC8A8]/20 shadow-2xl relative overflow-hidden">
                <div className="absolute top-0 right-0 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none"></div>
                <div className="relative z-10">
                    <span className="text-[10px] font-black uppercase text-[#DCC8A8] tracking-[0.3em]">
                        ✦ SERVING STATION ✦
                    </span>
                    <h1 className="text-3xl sm:text-4xl font-serif font-bold text-[#F5F2EA] mt-1">
                        Complete Serving & Dish Tracking
                    </h1>
                    <p className="text-xs text-[#8995AD] mt-1.5">
                        Theo dõi món ăn đã bưng ra bàn cho khách. Đánh dấu tất cả món đã phục vụ để chuyển sang thu ngân.
                    </p>
                </div>

                <div className="relative z-10 flex gap-4 mt-6">
                    <div className="bg-white/5 border border-white/10 rounded-xl px-4 py-3">
                        <span className="text-2xl font-black text-amber-400 block">{orders.length}</span>
                        <span className="text-[10px] text-slate-400 uppercase font-bold">Bàn đang phục vụ</span>
                    </div>
                    <div className="bg-white/5 border border-white/10 rounded-xl px-4 py-3">
                        <span className="text-2xl font-black text-emerald-400 block">
                            {orders.reduce((sum, o) => sum + (o.items || []).filter(it => it.served).length, 0)}
                        </span>
                        <span className="text-[10px] text-slate-400 uppercase font-bold">Món đã lên bàn</span>
                    </div>
                    <div className="bg-white/5 border border-white/10 rounded-xl px-4 py-3">
                        <span className="text-2xl font-black text-rose-400 block">
                            {orders.reduce((sum, o) => sum + (o.items || []).filter(it => !it.served).length, 0)}
                        </span>
                        <span className="text-[10px] text-slate-400 uppercase font-bold">Món đang chờ</span>
                    </div>
                </div>
            </div>

            {loading && orders.length === 0 && (
                <div className="text-center py-12 text-slate-400 text-xs">Đang tải danh sách phục vụ...</div>
            )}

            {/* Serving Tickets Grid */}
            {!loading && orders.length === 0 ? (
                <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-12 text-center text-slate-400">
                    <IconGlyph glyph="🎉" size={44} className="mb-3" />
                    <p className="font-serif font-bold text-slate-700 text-lg">Tất cả bàn đã được phục vụ đầy đủ!</p>
                    <p className="text-xs mt-1">Không có món nào đang đợi bưng ra bàn.</p>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                    {orders.map(order => {
                        const items = order.items || [];
                        const servedCount = items.filter(it => it.served).length;
                        const totalItems = items.length;
                        const allServed = totalItems > 0 && servedCount === totalItems;
                        const progress = totalItems > 0 ? Math.round((servedCount / totalItems) * 100) : 0;

                        return (
                            <div key={order.id} className="bg-white rounded-3xl border border-stone-200 shadow-lg overflow-hidden flex flex-col">
                                {/* Ticket Header */}
                                <div className="p-5 border-b border-slate-100 bg-slate-900 text-white">
                                    <div className="flex justify-between items-start">
                                        <div>
                                            <span className="text-[10px] font-bold text-[#DCC8A8] font-mono">Order #{order.id}</span>
                                            <h3 className="font-serif font-bold text-lg text-white">{order.table}</h3>
                                            <span className="text-[10px] text-slate-400">Phục vụ: {order.server} · Tạo lúc {order.createdAt}</span>
                                        </div>
                                        <div className="text-right">
                                            <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${allServed
                                                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                                    : 'bg-amber-100 text-amber-800 border-amber-300'
                                                }`}>
                                                {servedCount}/{totalItems} món
                                            </span>
                                        </div>
                                    </div>

                                    {/* Progress Bar */}
                                    <div className="mt-3 h-2 bg-white/10 rounded-full overflow-hidden">
                                        <div
                                            className={`h-full rounded-full transition-all duration-500 ${allServed ? 'bg-emerald-500' : 'bg-[#DCC8A8]'}`}
                                            style={{ width: `${progress}%` }}
                                        />
                                    </div>
                                </div>

                                {/* Items */}
                                <div className="p-5 space-y-2 flex-1">
                                    {items.map(item => (
                                        <div
                                            key={item.id}
                                            onClick={() => handleToggleItemServed(order.id, item.id)}
                                            className={`p-3 rounded-2xl border text-xs flex justify-between items-center cursor-pointer transition ${item.served
                                                    ? 'bg-emerald-50 border-emerald-200'
                                                    : 'bg-slate-50 border-slate-200 hover:bg-amber-50 hover:border-amber-200'
                                                }`}
                                        >
                                            <div className="flex items-center gap-2">
                                                <span className={`w-5 h-5 rounded-md flex items-center justify-center border-2 text-[10px] font-bold transition ${item.served
                                                        ? 'bg-emerald-500 border-emerald-500 text-white'
                                                        : 'bg-white border-slate-300 text-transparent hover:border-emerald-400'
                                                    }`}>
                                                    ✓
                                                </span>
                                                <span className={`font-bold ${item.served ? 'text-emerald-800 line-through' : 'text-slate-900'}`}>
                                                    {item.name}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <span className="text-[10px] text-slate-400 font-mono">[{item.status}]</span>
                                                <span className="bg-[#081126] text-[#DCC8A8] font-black text-[10px] px-2 py-0.5 rounded-lg">
                                                    x{item.qty}
                                                </span>
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                {/* Actions */}
                                <div className="p-4 bg-slate-50 border-t border-slate-100 space-y-2">
                                    {!allServed && (
                                        <button
                                            onClick={() => handleMarkAllServed(order.id)}
                                            className="w-full py-2 bg-amber-100 text-amber-800 border border-amber-300 font-bold text-xs uppercase rounded-xl hover:bg-amber-200 transition cursor-pointer"
                                        >
                                            <IconGlyph glyph="✦" size={14} /> Đánh dấu đã lên hết món
                                        </button>
                                    )}
                                    <button
                                        onClick={() => handleCompleteServing(order.id)}
                                        disabled={!allServed}
                                        className={`w-full py-2.5 font-extrabold text-xs uppercase rounded-xl transition cursor-pointer shadow-md ${allServed
                                                ? 'bg-[#081126] text-[#DCC8A8] hover:bg-slate-800'
                                                : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                                            }`}
                                    >
                                        <IconGlyph glyph="✅" size={15} /> Hoàn tất phục vụ bàn
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}