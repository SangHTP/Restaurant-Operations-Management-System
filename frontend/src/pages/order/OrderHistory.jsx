import { useEffect, useState } from 'react';
import IconGlyph from '../../components/common/IconGlyph';
import { getOrders } from '../../api/orderApi';

export default function OrderHistory() {
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5249/api';

export default function OrderHistory() {
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(false);
    const [selectedOrder, setSelectedOrder] = useState(null);
    const [statusFilter, setStatusFilter] = useState('All');
    const [searchQuery, setSearchQuery] = useState('');

    useEffect(() => {
        let active = true;
        getOrders()
            .then((items) => {
                if (!active) return;
                setOrders(items.map((order) => ({
                    id: `ORD-${order.orderID ?? order.OrderID}`,
                    table: (order.tableIDs ?? order.TableIDs ?? []).length
                        ? `Table ${[...(order.tableIDs ?? order.TableIDs)].join(', ')}`
                        : 'No table',
                    server: `Employee ${order.employeeID ?? order.EmployeeID ?? '-'}`,
                    status: order.status ?? order.Status ?? 'Pending',
                    items: (order.items ?? order.Items ?? []).map((item) => ({
                        name: item.itemName ?? item.ItemName ?? '',
                        qty: Number(item.quantity ?? item.Quantity ?? 0),
                        price: Number(item.unitPrice ?? item.UnitPrice ?? 0),
                    })),
                    total: Number(order.total ?? order.Total ?? 0),
                    createdAt: order.orderTime ?? order.OrderTime ?? '',
                    completedAt: order.status === 'Completed' ? (order.orderTime ?? order.OrderTime ?? '') : null,
                    paymentMethod: null,
                })));
                setLoading(false);
            })
            .catch((loadError) => {
                if (active) {
                    setError(loadError.message);
                    setLoading(false);
                }
            });
        return () => { active = false; };
    }, []);

    // 1. TẢI DỮ LIỆU LỊCH SỬ ĐƠN HÀNG TỪ DATABASE
    const fetchOrderHistory = async () => {
        setLoading(true);
        try {
            const res = await fetch(`${BASE_URL}/orders/history`);
            if (res.ok) {
                const data = await res.json();
                setOrders(data);
                if (data.length > 0 && !selectedOrder) {
                    setSelectedOrder(data[0]);
                }
            }
        } catch (error) {
            console.error('Lỗi tải lịch sử đơn hàng:', error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchOrderHistory();
    }, []);

    // 2. LỌC ĐƠN HÀNG THEO TRẠNG THÁI & TÌM KIẾM
    const filtered = orders.filter(o => {
        const matchStatus = statusFilter === 'All' || o.status === statusFilter;
        const query = searchQuery.toLowerCase().trim();
        const matchSearch = !query ||
            (o.id?.toLowerCase() || '').includes(query) ||
            (o.table?.toLowerCase() || '').includes(query) ||
            (o.server?.toLowerCase() || '').includes(query);
        return matchStatus && matchSearch;
    });

    // 3. TÍNH TOÁN KPI TỔNG HỢP
    const completedOrders = orders.filter(o => o.status === 'Completed').length;
    const totalRevenue = orders
        .filter(o => o.status === 'Completed')
        .reduce((sum, o) => sum + (Number(o.total) || 0), 0);

    return (
        <div className="max-w-7xl mx-auto px-4 py-8 font-sans space-y-8">

            {/* Header */}
            <div className="bg-[#081126] text-white p-8 rounded-3xl border border-[#DCC8A8]/20 shadow-2xl relative overflow-hidden">
                <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none"></div>
                <div className="relative z-10">
                    <span className="text-[10px] font-black uppercase text-[#DCC8A8] tracking-[0.3em]">
                        ✦ HISTORICAL ORDER RECORDS ✦
                    </span>
                    <h1 className="text-3xl sm:text-4xl font-serif font-bold text-[#F5F2EA] mt-1">
                        Order History & Records
                    </h1>
                    <p className="text-xs text-[#8995AD] mt-1.5">
                        Theo dõi lịch sử đơn hàng đã hoàn thành, đã hủy với đầy đủ chi tiết món ăn và phương thức thanh toán.
                    </p>
                </div>

                {/* KPI Cards */}
                <div className="relative z-10 flex gap-4 mt-6">
                    <div className="bg-white/5 border border-white/10 rounded-xl px-4 py-3">
                        <span className="text-2xl font-black text-[#DCC8A8] block">{orders.length}</span>
                        <span className="text-[10px] text-slate-400 uppercase font-bold">Tổng số đơn</span>
                    </div>
                    <div className="bg-white/5 border border-white/10 rounded-xl px-4 py-3">
                        <span className="text-2xl font-black text-emerald-400 block">{completedOrders}</span>
                        <span className="text-[10px] text-slate-400 uppercase font-bold">Đã hoàn thành</span>
                    </div>
                    <div className="bg-white/5 border border-white/10 rounded-xl px-4 py-3">
                        <span className="text-lg font-black text-amber-400 block">{totalRevenue.toLocaleString('vi-VN')} đ</span>
                        <span className="text-[10px] text-slate-400 uppercase font-bold">Tổng doanh thu</span>
                    </div>
                </div>
            </div>

            {/* Filters */}
            <div className="bg-white p-5 rounded-3xl border border-stone-200 shadow-md flex flex-col md:flex-row justify-between items-center gap-4">
                <div className="w-full md:w-80">
                    <input
                        type="text"
                        placeholder="Tìm theo Mã đơn, tên bàn, nhân viên..."
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#DCC8A8]"
                    />
                </div>
                <div className="flex gap-2 overflow-x-auto w-full md:w-auto">
                    {['All', 'Completed', 'Serving', 'Cancelled'].map(st => (
                        <button
                            key={st}
                            onClick={() => setStatusFilter(st)}
                            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer border ${statusFilter === st
                                    ? 'bg-[#081126] text-[#DCC8A8] border-[#DCC8A8]'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                        >
                            {st === 'All' ? 'Tất cả' : st === 'Completed' ? 'Đã hoàn thành' : st === 'Serving' ? 'Đang phục vụ' : 'Đã hủy'}
                        </button>
                    ))}
                </div>
            </div>

            {loading && <div className="text-center py-12 text-slate-400 text-xs">Đang tải lịch sử đơn hàng...</div>}

            {/* Orders Grid */}
            {!loading && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

                    {/* Orders List */}
                    <div className="lg:col-span-2 bg-white rounded-3xl border border-stone-200 shadow-lg overflow-hidden">
                        <div className="p-5 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
                            <h2 className="font-serif font-bold text-[#081126]">Danh sách đơn hàng</h2>
                            <span className="text-xs text-slate-400 font-bold">{filtered.length} đơn</span>
                        </div>

                        <div className="divide-y divide-slate-100">
                            {filtered.length === 0 ? (
                                <div className="p-12 text-center text-xs text-slate-400">Không tìm thấy đơn hàng nào.</div>
                            ) : (
                                filtered.map(order => (
                                    <div
                                        key={order.id}
                                        onClick={() => setSelectedOrder(order)}
                                        className={`p-5 hover:bg-slate-50 transition cursor-pointer flex justify-between items-center ${selectedOrder?.id === order.id ? 'bg-amber-50/50 border-l-4 border-[#081126]' : ''
                                            }`}
                                    >
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <span className="font-mono text-xs font-black text-slate-800">{order.id}</span>
                                                <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${order.status === 'Completed' ? 'bg-emerald-100 text-emerald-800 border-emerald-300' :
                                                        order.status === 'Cancelled' ? 'bg-rose-100 text-rose-800 border-rose-300' :
                                                            'bg-amber-100 text-amber-800 border-amber-300'
                                                    }`}>
                                                    ● {order.status}
                                                </span>
                                            </div>
                                            <h3 className="font-serif font-bold text-slate-900 text-base mt-1">{order.table}</h3>
                                            <p className="text-xs text-slate-400 mt-0.5">Phục vụ: {order.server} · {order.items?.length || 0} món</p>
                                        </div>

                                        <div className="text-right">
                                            <span className="text-base font-black text-[#081126] block">
                                                {Number(order.total).toLocaleString('vi-VN')} đ
                                            </span>
                                            <span className="text-[10px] text-slate-400">{order.createdAt}</span>
                                            {order.paymentMethod && (
                                                <span className="text-[10px] text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200 font-bold block mt-1">
                                                    {order.paymentMethod}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>

                    {/* Detail Panel */}
                    <div>
                        {selectedOrder ? (
                            <div className="bg-white rounded-3xl border border-stone-200 shadow-lg p-6 space-y-5 sticky top-20">
                                <div className="border-b border-slate-100 pb-4">
                                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Chi tiết đơn hàng</span>
                                    <h3 className="font-serif text-2xl font-bold text-[#081126] mt-0.5">{selectedOrder.table}</h3>
                                    <span className="text-xs text-slate-500 font-mono">{selectedOrder.id}</span>
                                </div>

                                {/* Timing */}
                                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 text-xs grid grid-cols-2 gap-2">
                                    <div>
                                        <span className="text-slate-400 block text-[10px] uppercase font-bold">Thời gian đặt</span>
                                        <span className="font-bold text-slate-800">{selectedOrder.createdAt}</span>
                                    </div>
                                    <div>
                                        <span className="text-slate-400 block text-[10px] uppercase font-bold">Thanh toán</span>
                                        <span className="font-bold text-slate-800">{selectedOrder.completedAt || 'Chưa thanh toán'}</span>
                                    </div>
                                </div>

                                {/* Items */}
                                <div className="space-y-2">
                                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Danh sách món</span>
                                    {selectedOrder.items?.map((it, idx) => (
                                        <div key={idx} className="p-3 bg-slate-50 rounded-2xl border border-slate-200 flex justify-between items-center text-xs">
                                            <div>
                                                <span className="font-bold text-slate-900 block">{it.name} x{it.qty}</span>
                                            </div>
                                            <span className="font-mono font-bold text-slate-800">{(it.price * it.qty).toLocaleString('vi-VN')} đ</span>
                                        </div>
                                    ))}
                                </div>

                                {/* Total */}
                                <div className="bg-[#081126] text-white p-4 rounded-2xl flex justify-between items-center">
                                    <span className="text-xs font-bold text-[#DCC8A8] uppercase">Tổng tiền</span>
                                    <span className="text-xl font-black text-[#F5F2EA]">{Number(selectedOrder.total).toLocaleString('vi-VN')} đ</span>
                                </div>

                                {/* Payment Info */}
                                {selectedOrder.paymentMethod && (
                                    <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 text-xs">
                                        <span className="text-slate-400 block text-[10px] uppercase font-bold">Hình thức thanh toán</span>
                                        <span className="font-bold text-indigo-900 mt-0.5 block flex items-center gap-1.5">
                                            <IconGlyph glyph="💳" size={14} /> {selectedOrder.paymentMethod}
                                        </span>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-8 text-center text-slate-400">
                                <IconGlyph glyph="📜" size={36} className="mb-2" />
                                <p className="font-serif font-bold text-slate-600 text-sm">Chọn một đơn hàng</p>
                                <p className="text-xs mt-1">để xem chi tiết món ăn & thanh toán</p>
                            </div>
                        )}
                    </div>
                </div>
            )}

        </div>
    );
}