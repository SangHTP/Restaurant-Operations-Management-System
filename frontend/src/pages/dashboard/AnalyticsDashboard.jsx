import { useState, useEffect, useCallback } from 'react';
import IconGlyph from '../../components/common/IconGlyph';
import { reportApi } from '../../api/reportApi';

const REPORT_TABS = [
    { id: 'revenue', label: 'Revenue & Sales', icon: '📊' },
    { id: 'dishes', label: 'Best & Worst Dishes', icon: '🥩' },
    { id: 'orders', label: 'Order Statistics', icon: '🧾' },
    { id: 'tables', label: 'Table Occupancy', icon: '🪑' },
    { id: 'quantities', label: 'Daily Food Quantity', icon: '🍽️' },
    { id: 'service', label: 'Service Status', icon: '🛎️' },
    { id: 'staff', label: 'Staff Performance', icon: '👨‍🍳' },
    { id: 'promo', label: 'Promotion Impact', icon: '🎟️' },
];

const formatVND = (value) => {
    const num = Number(value) || 0;
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(num);
};

const formatNumber = (value) => {
    return new Intl.NumberFormat('en-US').format(Number(value) || 0);
};

const formatDateTime = (isoString) => {
    if (!isoString) return '-';
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return isoString;
    return date.toLocaleString('en-US', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
    });
};

const toLocalDateString = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

const getDateFilter = (rangeKey) => {
    const now = new Date();
    const toDate = toLocalDateString(now);
    let fromDate = toDate;

    if (rangeKey === 'ThisWeek') {
        const past = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
        fromDate = toLocalDateString(past);
    } else if (rangeKey === 'ThisMonth') {
        const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
        fromDate = toLocalDateString(firstDay);
    } else if (rangeKey === 'ThisYear') {
        const firstDay = new Date(now.getFullYear(), 0, 1);
        fromDate = toLocalDateString(firstDay);
    }
    return { fromDate, toDate };
};

export default function AnalyticsDashboard() {
    const [reportType, setReportType] = useState('revenue');
    const [dateRange, setDateRange] = useState('Today');
    const [toast, setToast] = useState('');
    const [exporting, setExporting] = useState(false);

    // Dashboard overview data (Top KPI cards)
    const [dashboard, setDashboard] = useState(null);
    const [dashboardLoading, setDashboardLoading] = useState(true);

    // Active tab data
    const [tabData, setTabData] = useState(null);
    const [tabLoading, setTabLoading] = useState(false);
    const [tabError, setTabError] = useState('');

    const showToast = (msg) => {
        setToast(msg);
        setTimeout(() => setToast(''), 4000);
    };

    // 1. Fetch Dashboard KPI
    const loadDashboardOverview = useCallback(async () => {
        setDashboardLoading(true);
        try {
            const data = await reportApi.getDashboard();
            setDashboard(data);
        } catch (err) {
            console.error('Failed to load business dashboard:', err);
        } finally {
            setDashboardLoading(false);
        }
    }, []);

    useEffect(() => {
        loadDashboardOverview();
    }, [loadDashboardOverview]);

    // 2. Fetch Active Tab Data based on reportType & dateRange
    const loadTabData = useCallback(async () => {
        setTabLoading(true);
        setTabError('');
        const filter = getDateFilter(dateRange);

        try {
            let data = null;
            switch (reportType) {
                case 'revenue':
                    data = await reportApi.getRevenueReport(filter);
                    break;
                case 'dishes': {
                    const [best, worst] = await Promise.all([
                        reportApi.getBestSellers(filter),
                        reportApi.getWorstSellers(filter),
                    ]);
                    data = { bestSellers: best || [], worstSellers: worst || [] };
                    break;
                }
                case 'orders':
                    data = await reportApi.getOrderStatistics(filter);
                    break;
                case 'tables':
                    data = await reportApi.getTableUsage(filter);
                    break;
                case 'quantities':
                    data = await reportApi.getDailyFoodQuantities(filter.toDate);
                    break;
                case 'service':
                    data = await reportApi.getServiceStatus(filter);
                    break;
                case 'staff':
                    data = await reportApi.getEmployeePerformance(filter);
                    break;
                case 'promo':
                    data = await reportApi.getPromotionEffectiveness(filter);
                    break;
                default:
                    break;
            }
            setTabData(data);
        } catch (err) {
            console.error(`Failed to load ${reportType} report:`, err);
            setTabError(err.message || 'Unable to retrieve report data from server.');
        } finally {
            setTabLoading(false);
        }
    }, [reportType, dateRange]);

    useEffect(() => {
        loadTabData();
    }, [loadTabData]);

    // 3. Export CSV using real backend API
    const handleExportReport = async () => {
        if (exporting) return;
        setExporting(true);
        const filter = getDateFilter(dateRange);

        try {
            const blob = await reportApi.exportReport({
                reportType,
                fromDate: filter.fromDate,
                toDate: filter.toDate,
                format: 'csv',
            });

            const downloadUrl = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = downloadUrl;
            link.download = `lumiere-${reportType}-${filter.fromDate}-${filter.toDate}.csv`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
            showToast('Report CSV file downloaded successfully!');
        } catch (err) {
            console.error('Export report error:', err);
            showToast('Export failed: ' + (err.message || 'Please try again.'));
        } finally {
            setExporting(false);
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

            {/* HEADER */}
            <div className="bg-[#081126] text-white p-8 rounded-3xl border border-[#DCC8A8]/20 shadow-2xl flex flex-col md:flex-row justify-between items-start md:items-center gap-6 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none"></div>
                <div className="relative z-10">
                    <span className="text-[10px] font-black uppercase text-[#DCC8A8] tracking-[0.3em]">
                    </span>
                    <h1 className="text-3xl sm:text-4xl font-serif font-bold text-[#F5F2EA] mt-1">
                        Business Dashboard & Reporting
                    </h1>
                    <p className="text-xs text-[#8995AD] mt-1.5">
                        Real-time restaurant metrics: sales revenue, dish leaderboards, order statistics, and operational efficiency.
                    </p>
                </div>

                <button
                    onClick={handleExportReport}
                    disabled={exporting}
                    className="relative z-10 px-5 py-3 bg-gradient-to-r from-[#DCC8A8] via-[#ebd9bd] to-[#DCC8A8] text-[#081126] font-extrabold text-xs uppercase tracking-wider rounded-2xl shadow-lg hover:scale-105 transition cursor-pointer flex items-center gap-2 disabled:opacity-50"
                >
                    <IconGlyph glyph="📥" size={15} />
                    {exporting ? 'Exporting CSV...' : 'Export Report (CSV)'}
                </button>
            </div>

            {/* KPI METRIC CARDS (REAL DATA FROM BACKEND DASHBOARD) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {[
                    {
                        label: "Today's Revenue",
                        val: dashboardLoading ? '...' : formatVND(dashboard?.todayRevenue),
                        sub: dashboardLoading ? 'Updating...' : `${formatNumber(dashboard?.todayOrders)} completed bills`,
                        color: 'text-[#081126]',
                    },
                    {
                        label: 'Monthly Revenue',
                        val: dashboardLoading ? '...' : formatVND(dashboard?.monthRevenue),
                        sub: dashboardLoading ? 'Updating...' : `${formatNumber(dashboard?.monthOrders)} orders this month`,
                        color: 'text-amber-900',
                    },
                    {
                        label: "Today's Reservations",
                        val: dashboardLoading ? '...' : formatNumber(dashboard?.todayReservations),
                        sub: dashboard ? `Avg rating: ${dashboard.averageRating} / 5.0 ⭐` : "Bookings today",
                        color: 'text-emerald-700',
                    },
                    {
                        label: 'Active Tables',
                        val: dashboardLoading ? '...' : `${dashboard?.activeTables || 0} / ${dashboard?.totalTables || 0}`,
                        sub: dashboard?.totalTables ? `Occupancy: ${Math.round(((dashboard.activeTables || 0) * 100) / dashboard.totalTables)}%` : 'Tables currently serving',
                        color: 'text-indigo-900',
                    },
                ].map((kpi, idx) => (
                    <div key={idx} className="bg-white p-6 rounded-3xl border border-stone-200 shadow-md">
                        <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">{kpi.label}</span>
                        <div className={`text-2xl font-black ${kpi.color} mt-2`}>{kpi.val}</div>
                        <span className="text-xs font-bold text-slate-500 mt-1 block">{kpi.sub}</span>
                    </div>
                ))}
            </div>

            {/* REPORT SELECTION TABS & FILTER */}
            <div className="bg-white rounded-3xl border border-stone-200 shadow-lg p-6 space-y-6">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-100 pb-4">
                    <div className="flex gap-2 overflow-x-auto pb-2 sm:pb-0 w-full sm:w-auto">
                        {REPORT_TABS.map((t) => (
                            <button
                                key={t.id}
                                onClick={() => setReportType(t.id)}
                                className={`px-4 py-2.5 rounded-2xl text-xs font-bold transition cursor-pointer border whitespace-nowrap ${reportType === t.id
                                        ? 'bg-[#081126] text-[#DCC8A8] border-[#DCC8A8]'
                                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                    }`}
                            >
                                <IconGlyph glyph={t.icon} size={14} /> {t.label}
                            </button>
                        ))}
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-auto">
                        <span className="text-xs font-bold text-slate-400">Reporting Period:</span>
                        <select
                            value={dateRange}
                            onChange={(e) => setDateRange(e.target.value)}
                            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 cursor-pointer"
                        >
                            <option value="Today">Today</option>
                            <option value="ThisWeek">This Week (Last 7 Days)</option>
                            <option value="ThisMonth">This Month</option>
                            <option value="ThisYear">This Year</option>
                        </select>
                    </div>
                </div>

                {/* LOADING STATE */}
                {tabLoading && (
                    <div className="py-16 text-center">
                        <div className="inline-block w-8 h-8 border-4 border-amber-300 border-t-[#081126] rounded-full animate-spin mb-3"></div>
                        <p className="text-xs font-bold text-slate-500">Querying real-time reporting data from database...</p>
                    </div>
                )}

                {/* ERROR STATE */}
                {!tabLoading && tabError && (
                    <div className="p-6 bg-rose-50 border border-rose-200 rounded-2xl text-rose-800 text-xs">
                        <p className="font-bold">⚠️ An error occurred while retrieving report data:</p>
                        <p className="mt-1">{tabError}</p>
                        <button
                            onClick={loadTabData}
                            className="mt-3 px-3 py-1.5 bg-rose-600 text-white font-bold rounded-lg hover:bg-rose-700 transition"
                        >
                            Retry
                        </button>
                    </div>
                )}

                {/* TAB DETAILS */}
                {!tabLoading && !tabError && (
                    <>
                        {/* 1. UC-41: REVENUE REPORT */}
                        {reportType === 'revenue' && (
                            <div className="space-y-6">
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                                        <span className="text-[10px] font-bold uppercase text-slate-400 block">Net Revenue</span>
                                        <span className="text-xl font-black text-[#081126] mt-1 block">
                                            {formatVND(tabData?.netRevenue)}
                                        </span>
                                    </div>
                                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                                        <span className="text-[10px] font-bold uppercase text-slate-400 block">Total Orders / Bills</span>
                                        <span className="text-xl font-black text-emerald-800 mt-1 block">
                                            {formatNumber(tabData?.totalOrders)}
                                        </span>
                                    </div>
                                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                                        <span className="text-[10px] font-bold uppercase text-slate-400 block">Average Order Value</span>
                                        <span className="text-xl font-black text-amber-900 mt-1 block">
                                            {formatVND(tabData?.averageOrderValue)}
                                        </span>
                                    </div>
                                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                                        <span className="text-[10px] font-bold uppercase text-slate-400 block">Total Discounts Given</span>
                                        <span className="text-xl font-black text-rose-800 mt-1 block">
                                            {formatVND(tabData?.totalDiscount)}
                                        </span>
                                    </div>
                                </div>

                                <div className="space-y-3">
                                    <div className="flex justify-between items-center">
                                        <div>
                                            <h3 className="font-serif font-bold text-xl text-slate-900">Daily Revenue Breakdown</h3>
                                            <p className="text-xs text-slate-500">Real-time sales distribution and order volumes by date</p>
                                        </div>
                                    </div>

                                    {(!tabData?.details || tabData.details.length === 0) ? (
                                        <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-200 text-xs text-slate-500">
                                            No paid bills recorded in this time range.
                                        </div>
                                    ) : (
                                        <div className="overflow-x-auto rounded-2xl border border-slate-200">
                                            <table className="w-full text-left text-sm">
                                                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                                                    <tr>
                                                        <th className="px-4 py-3">Date</th>
                                                        <th className="px-4 py-3 text-right">Paid Bills</th>
                                                        <th className="px-4 py-3 text-right">Actual Revenue</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {tabData.details.map((row, idx) => (
                                                        <tr key={idx} className="hover:bg-slate-50/50">
                                                            <td className="px-4 py-3 font-semibold text-slate-800">{row.date}</td>
                                                            <td className="px-4 py-3 text-right text-slate-600">{formatNumber(row.orderCount)}</td>
                                                            <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700">{formatVND(row.revenue)}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}

                                    {tabData?.byPromotion?.length > 0 && (
                                        <div className="mt-4 space-y-2">
                                            <h4 className="font-bold text-xs uppercase text-slate-500 tracking-wider">Revenue & Discounts by Promotion</h4>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                {tabData.byPromotion.map((promo, idx) => (
                                                    <div key={idx} className="bg-slate-50 p-3 rounded-xl border border-slate-200 flex justify-between items-center text-xs">
                                                        <div>
                                                            <span className="font-bold text-slate-800">{promo.promotionCode}</span>
                                                            <span className="text-slate-500 block text-[11px]">{promo.promotionName || 'Special Offer'}</span>
                                                        </div>
                                                        <div className="text-right">
                                                            <span className="font-bold text-rose-700">-{formatVND(promo.totalDiscount)}</span>
                                                            <span className="text-[10px] text-slate-400 block">{promo.usageCount} uses</span>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* 2. UC-42 & UC-43: DISHES (BEST & WORST SELLERS) */}
                        {reportType === 'dishes' && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                {/* UC-42: Best Sellers */}
                                <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-3">
                                    <h4 className="font-serif font-bold text-emerald-900 text-lg flex items-center gap-2">
                                        <IconGlyph glyph="🏆" size={18} /> Top 10 Best-Selling Dishes (UC-42)
                                    </h4>
                                    {(!tabData?.bestSellers || tabData.bestSellers.length === 0) ? (
                                        <p className="text-xs text-slate-400 italic py-4">No dish sales recorded in this period.</p>
                                    ) : (
                                        <div className="divide-y divide-slate-200">
                                            {tabData.bestSellers.map((d, idx) => (
                                                <div key={d.menuItemID || idx} className="py-2.5 flex justify-between items-center text-xs">
                                                    <div>
                                                        <span className="font-bold text-slate-900">
                                                            {idx + 1}. {d.itemName}
                                                        </span>
                                                        <span className="text-slate-400 block text-[10px]">
                                                            {d.categoryName ? `${d.categoryName} · ` : ''}{formatNumber(d.totalQuantitySold)} portions sold ({d.orderCount} orders)
                                                        </span>
                                                    </div>
                                                    <span className="font-mono font-bold text-emerald-800">{formatVND(d.totalRevenue)}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {/* UC-43: Worst Sellers */}
                                <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-3">
                                    <h4 className="font-serif font-bold text-rose-900 text-lg flex items-center gap-2">
                                        <IconGlyph glyph="⚠️" size={18} /> Lowest-Selling Dishes (Needs Promotion) (UC-43)
                                    </h4>
                                    {(!tabData?.worstSellers || tabData.worstSellers.length === 0) ? (
                                        <p className="text-xs text-slate-400 italic py-4">No dishes found.</p>
                                    ) : (
                                        <div className="divide-y divide-slate-200">
                                            {tabData.worstSellers.map((d, idx) => (
                                                <div key={d.menuItemID || idx} className="py-2.5 flex justify-between items-center text-xs">
                                                    <div>
                                                        <span className="font-bold text-slate-900">{d.itemName}</span>
                                                        <span className="text-slate-400 block text-[10px]">
                                                            {d.categoryName ? `${d.categoryName} · ` : ''}{formatNumber(d.totalQuantitySold)} portions sold
                                                        </span>
                                                    </div>
                                                    <span className="font-mono font-bold text-rose-800">{formatVND(d.totalRevenue)}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* 3. UC-44: ORDER STATISTICS */}
                        {reportType === 'orders' && (
                            <div className="space-y-6">
                                <div>
                                    <h3 className="font-serif text-xl font-bold text-slate-900">Order Statistics (UC-44)</h3>
                                    <p className="text-xs text-slate-500">Order volumes, completion and cancellation rates, and average ticket values</p>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                                        <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Total Orders</span>
                                        <div className="text-2xl font-black text-[#081126] mt-1">{formatNumber(tabData?.totalOrders)}</div>
                                    </div>
                                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                                        <span className="text-xs font-bold uppercase tracking-wide text-emerald-700">Completed</span>
                                        <div className="text-2xl font-black text-emerald-800 mt-1">
                                            {formatNumber(tabData?.completedOrders)}
                                            <span className="text-xs font-normal text-slate-500 ml-1.5">({tabData?.completionRate}%)</span>
                                        </div>
                                    </div>
                                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                                        <span className="text-xs font-bold uppercase tracking-wide text-rose-600">Cancelled</span>
                                        <div className="text-2xl font-black text-rose-700 mt-1">
                                            {formatNumber(tabData?.cancelledOrders)}
                                            <span className="text-xs font-normal text-slate-500 ml-1.5">({tabData?.cancellationRate}%)</span>
                                        </div>
                                    </div>
                                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                                        <span className="text-xs font-bold uppercase tracking-wide text-indigo-700">Avg Ticket Value</span>
                                        <div className="text-xl font-black text-indigo-900 mt-1">{formatVND(tabData?.averageOrderValue)}</div>
                                    </div>
                                </div>

                                {tabData?.byStatus && tabData.byStatus.length > 0 && (
                                    <div className="space-y-3">
                                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Distribution by Order Status</h4>
                                        <div className="grid gap-3 sm:grid-cols-3">
                                            {tabData.byStatus.map((row) => (
                                                <div key={row.status} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                                                    <span className="text-xs font-bold uppercase text-slate-600">{row.status}</span>
                                                    <div className="mt-2 flex items-end justify-between">
                                                        <span className="text-2xl font-black text-[#081126]">{formatNumber(row.count)}</span>
                                                        <span className="text-xs font-bold text-slate-500">{row.percentage}%</span>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {tabData?.peakHours && tabData.peakHours.length > 0 && (
                                    <div className="space-y-3">
                                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Peak Dining Hours</h4>
                                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
                                            {tabData.peakHours.slice(0, 6).map((ph) => (
                                                <div key={ph.hour} className="bg-slate-50 border border-slate-200 p-3 rounded-xl text-center">
                                                    <span className="font-mono text-xs font-bold text-slate-500 block">{ph.hour}:00</span>
                                                    <span className="text-lg font-black text-amber-900 block mt-1">{ph.count} orders</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* 4. UC-45: TABLE OCCUPANCY */}
                        {reportType === 'tables' && (
                            <div className="space-y-6">
                                <div>
                                    <h3 className="font-serif font-bold text-xl text-slate-900">Table Usage Statistics (UC-45)</h3>
                                    <p className="text-xs text-slate-500">
                                        Total {tabData?.totalTables || 0} tables · Average utilization rate: {tabData?.averageUsageRate || 0}%
                                    </p>
                                </div>

                                {tabData?.byArea && tabData.byArea.length > 0 && (
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                        {tabData.byArea.map((area) => (
                                            <div key={area.areaID} className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                                                <span className="text-slate-400 font-bold block uppercase text-[10px]">{area.areaName}</span>
                                                <div className="text-2xl font-black text-[#081126] mt-1">{formatNumber(area.totalUsageTimes)} uses</div>
                                                <span className="text-xs text-slate-500 mt-1 block">
                                                    {area.totalTables} tables · Revenue: {formatVND(area.totalRevenue)}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {(!tabData?.tableDetails || tabData.tableDetails.length === 0) ? (
                                    <p className="text-xs text-slate-400 italic">No table utilization recorded in this period.</p>
                                ) : (
                                    <div className="overflow-x-auto rounded-2xl border border-slate-200">
                                        <table className="w-full text-left text-sm">
                                            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                                                <tr>
                                                    <th className="px-4 py-3">Table</th>
                                                    <th className="px-4 py-3">Dining Area</th>
                                                    <th className="px-4 py-3 text-right">Capacity</th>
                                                    <th className="px-4 py-3 text-right">Usage Count</th>
                                                    <th className="px-4 py-3 text-right">Utilization</th>
                                                    <th className="px-4 py-3 text-right">Generated Revenue</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {tabData.tableDetails.map((t) => (
                                                    <tr key={t.tableID} className="hover:bg-slate-50/50">
                                                        <td className="px-4 py-3 font-semibold text-slate-800">{t.tableName}</td>
                                                        <td className="px-4 py-3 text-slate-600">{t.areaName || '-'}</td>
                                                        <td className="px-4 py-3 text-right text-slate-600">{t.capacity} seats</td>
                                                        <td className="px-4 py-3 text-right text-slate-800 font-bold">{formatNumber(t.totalUsageTimes)}</td>
                                                        <td className="px-4 py-3 text-right text-indigo-700 font-bold">{t.usageRate}%</td>
                                                        <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700">{formatVND(t.totalRevenue)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* 5. UC-46: DAILY FOOD QUANTITY */}
                        {reportType === 'quantities' && (
                            <div className="space-y-4">
                                <div>
                                    <h3 className="font-serif text-xl font-bold text-slate-900">Daily Food Quantity Report (UC-46)</h3>
                                    <p className="text-xs text-slate-500">
                                        Daily portion tracking ({tabData?.date ? tabData.date.slice(0, 10) : dateRange}): starting inventory, portions sold, and consumption rate
                                    </p>
                                </div>

                                {(!tabData?.items || tabData.items.length === 0) ? (
                                    <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-200 text-xs text-slate-500">
                                        No inventory or portion sales data found for this date.
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto rounded-2xl border border-slate-200">
                                        <table className="w-full min-w-[640px] text-left text-sm">
                                            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                                                <tr>
                                                    <th className="px-4 py-3">Dish</th>
                                                    <th className="px-4 py-3">Category</th>
                                                    <th className="px-4 py-3 text-right">Initial Stock</th>
                                                    <th className="px-4 py-3 text-right">Sold</th>
                                                    <th className="px-4 py-3 text-right">Remaining</th>
                                                    <th className="px-4 py-3 text-right">Sales Rate</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {tabData.items.map((row) => (
                                                    <tr key={row.menuItemID} className="hover:bg-slate-50/50">
                                                        <td className="px-4 py-3 font-semibold text-slate-800">{row.itemName}</td>
                                                        <td className="px-4 py-3 text-slate-500 text-xs">{row.categoryName || '-'}</td>
                                                        <td className="px-4 py-3 text-right text-slate-600">{formatNumber(row.initialQuantity)}</td>
                                                        <td className="px-4 py-3 text-right font-bold text-emerald-700">{formatNumber(row.soldQuantity)}</td>
                                                        <td className="px-4 py-3 text-right text-slate-600">{formatNumber(row.remainingQuantity)}</td>
                                                        <td className="px-4 py-3 text-right font-bold text-[#081126]">{row.soldRate}%</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* 6. UC-47: SERVICE STATUS REPORT */}
                        {reportType === 'service' && (
                            <div className="space-y-6">
                                <div>
                                    <h3 className="font-serif text-xl font-bold text-slate-900">Service Status Report (UC-47)</h3>
                                    <p className="text-xs text-slate-500">Real-time dish preparation stages and serving flow across active orders</p>
                                </div>

                                {tabData?.statusSummary && Object.keys(tabData.statusSummary).length > 0 && (
                                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                        {Object.entries(tabData.statusSummary).map(([status, count]) => (
                                            <div key={status} className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                                                <p className="font-bold text-slate-800 text-xs">{status}</p>
                                                <span className="rounded-xl bg-white px-3 py-1.5 text-base font-black text-[#081126] shadow-sm">
                                                    {formatNumber(count)}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {(!tabData?.details || tabData.details.length === 0) ? (
                                    <p className="text-xs text-slate-400 italic">No order items recorded in this period.</p>
                                ) : (
                                    <div className="overflow-x-auto rounded-2xl border border-slate-200 max-h-96">
                                        <table className="w-full text-left text-sm">
                                            <thead className="bg-slate-50 text-xs uppercase text-slate-500 sticky top-0">
                                                <tr>
                                                    <th className="px-4 py-3">Order Time</th>
                                                    <th className="px-4 py-3">Dish</th>
                                                    <th className="px-4 py-3 text-right">Quantity</th>
                                                    <th className="px-4 py-3">Status</th>
                                                    <th className="px-4 py-3">Notes</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {tabData.details.map((d) => (
                                                    <tr key={d.orderDetailID} className="hover:bg-slate-50/50 text-xs">
                                                        <td className="px-4 py-3 font-mono text-slate-500">{formatDateTime(d.orderTime)}</td>
                                                        <td className="px-4 py-3 font-bold text-slate-800">{d.itemName}</td>
                                                        <td className="px-4 py-3 text-right font-bold text-[#081126]">{d.quantity}</td>
                                                        <td className="px-4 py-3">
                                                            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200">
                                                                {d.status}
                                                            </span>
                                                        </td>
                                                        <td className="px-4 py-3 text-slate-400 italic">{d.note || '-'}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* 7. UC-48: EMPLOYEE PERFORMANCE REPORT */}
                        {reportType === 'staff' && (
                            <div className="space-y-4">
                                <div>
                                    <h3 className="font-serif font-bold text-xl text-slate-900">Employee Performance Report (UC-48)</h3>
                                    <p className="text-xs text-slate-500">Service efficiency, completed orders, shifts worked, and generated revenue per team member</p>
                                </div>

                                {(!tabData?.employees || tabData.employees.length === 0) ? (
                                    <p className="text-xs text-slate-400 italic py-4">No employee records found in system.</p>
                                ) : (
                                    <div className="overflow-x-auto rounded-2xl border border-slate-200">
                                        <table className="w-full text-left text-sm">
                                            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                                                <tr>
                                                    <th className="px-4 py-3">Employee</th>
                                                    <th className="px-4 py-3">Role / Department</th>
                                                    <th className="px-4 py-3 text-right">Total Orders</th>
                                                    <th className="px-4 py-3 text-right">Completed</th>
                                                    <th className="px-4 py-3 text-right">Cancelled</th>
                                                    <th className="px-4 py-3 text-right">Shifts Worked</th>
                                                    <th className="px-4 py-3 text-right">Revenue Generated</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {tabData.employees.map((emp) => (
                                                    <tr key={emp.employeeID} className="hover:bg-slate-50/50">
                                                        <td className="px-4 py-3 font-semibold text-slate-800">{emp.fullName}</td>
                                                        <td className="px-4 py-3 text-xs text-slate-500">
                                                            {emp.roleName || '-'} {emp.departmentName ? `(${emp.departmentName})` : ''}
                                                        </td>
                                                        <td className="px-4 py-3 text-right font-bold text-[#081126]">{formatNumber(emp.totalOrders)}</td>
                                                        <td className="px-4 py-3 text-right font-bold text-emerald-700">{formatNumber(emp.completedOrders)}</td>
                                                        <td className="px-4 py-3 text-right text-rose-600">{formatNumber(emp.cancelledOrders)}</td>
                                                        <td className="px-4 py-3 text-right text-slate-600">{formatNumber(emp.shiftsWorked)} shifts</td>
                                                        <td className="px-4 py-3 text-right font-mono font-bold text-emerald-800">{formatVND(emp.totalRevenue)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* 8. UC-49: PROMOTION EFFECTIVENESS REPORT */}
                        {reportType === 'promo' && (
                            <div className="space-y-4">
                                <div>
                                    <h3 className="font-serif font-bold text-xl text-slate-900">Promotion Effectiveness Report (UC-49)</h3>
                                    <p className="text-xs text-slate-500">Marketing campaign ROI, voucher usage frequency, and incremental revenue generated</p>
                                </div>

                                {(!tabData?.promotions || tabData.promotions.length === 0) ? (
                                    <p className="text-xs text-slate-400 italic py-4">No promotions recorded in system.</p>
                                ) : (
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        {tabData.promotions.map((promo) => (
                                            <div key={promo.promotionID} className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-3">
                                                <div className="flex justify-between items-start">
                                                    <div>
                                                        <span className="font-black text-sm text-[#081126]">{promo.code}</span>
                                                        <p className="text-xs text-slate-600 mt-0.5">{promo.promotionName}</p>
                                                    </div>
                                                    <span className="bg-amber-100 text-amber-900 text-[10px] font-bold px-2.5 py-1 rounded-full">
                                                        {promo.discountType === 'Percentage' ? `${promo.discountValue}% OFF` : `${formatVND(promo.discountValue)} OFF`}
                                                    </span>
                                                </div>

                                                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200 text-xs">
                                                    <div>
                                                        <span className="text-slate-400 text-[10px] uppercase font-bold block">Redemptions</span>
                                                        <span className="font-bold text-slate-800 text-sm mt-0.5 block">{formatNumber(promo.usageCount)}</span>
                                                    </div>
                                                    <div>
                                                        <span className="text-slate-400 text-[10px] uppercase font-bold block">Total Discount</span>
                                                        <span className="font-bold text-rose-700 text-sm mt-0.5 block">{formatVND(promo.totalDiscountGiven)}</span>
                                                    </div>
                                                    <div>
                                                        <span className="text-slate-400 text-[10px] uppercase font-bold block">Sales Generated</span>
                                                        <span className="font-bold text-emerald-700 text-sm mt-0.5 block">{formatVND(promo.totalRevenueGenerated)}</span>
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </>
                )}
            </div>

        </div>
    );
}
