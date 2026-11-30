import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    getOrders,
    createOrder,
    updateOrderStatus,
    cancelOrderItem,
} from '../../api/orderApi';
import { getMenuItems } from '../../api/menuApi';
import { getDailyInventories } from '../../api/dailyInventoryApi';
import { getTables } from '../../api/tableApi';
import { getAreas } from '../../api/areaApi';
import { useAuth } from '../../context/AuthContext';
import { STATUS_STYLES } from '../../data/tableStatusStyles';
import IconGlyph from '../../components/common/IconGlyph';

const STATUSES = ['Pending', 'Serving', 'Completed', 'Cancelled'];

const ITEM_STATUS_BADGE = {
    Pending: 'border-amber-200 bg-amber-50 text-amber-800',
    Cooking: 'border-sky-200 bg-sky-50 text-sky-800',
    Ready: 'border-indigo-200 bg-indigo-50 text-indigo-800',
    Served: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    Cancelled: 'border-rose-200 bg-rose-50 text-rose-700',
};

function formatMoney(value) {
    return Number(value || 0).toLocaleString('vi-VN') + ' đ';
}

function getOrderId(order) {
    return order.orderID ?? order.OrderID;
}

function getOrderStatus(order) {
    return order.status ?? order.Status ?? '';
}

function getOrderItems(order) {
    return order.items ?? order.Items ?? order.orderDetails ?? order.OrderDetails ?? [];
}

function getOrderDetailId(item) {
    return item.orderDetailID ?? item.OrderDetailID;
}

function getOrderItemStatus(item) {
    return item.status ?? item.Status ?? 'Pending';
}

function getOrderTables(order) {
    return order.tableIDs ?? order.TableIDs ?? [];
}

function getMenuId(item) {
    return item.menuItemID ?? item.MenuItemID ?? item.id ?? item.ID;
}

function getMenuName(item) {
    return item.itemName ?? item.ItemName ?? item.name ?? item.Name ?? '';
}

function getMenuPrice(item) {
    return Number(item.price ?? item.Price ?? 0);
}

function getMenuInventory(item, inventoryMap) {
    const id = String(getMenuId(item));
    if (inventoryMap && inventoryMap[id]) {
        return inventoryMap[id];
    }

    const raw =
        item.remainingQuantity ??
        item.RemainingQuantity ??
        item.inventoryRemaining ??
        item.InventoryRemaining ??
        item.stock ??
        item.Stock;

    if (raw === undefined || raw === null || raw === '') return null;
    const num = Number(raw);
    return Number.isNaN(num) ? null : { remainingQuantity: num, initialQuantity: null };
}

function isMenuActive(item) {
    const value = item.isActive ?? item.IsActive ?? item.active ?? item.Active;
    return value === undefined || value === true || value === 1;
}

function getActiveTableOrder(orders, tableId) {
    const matching = orders.filter((order) =>
        getOrderTables(order).some((tid) => String(tid) === String(tableId))
    );
    return (
        matching.find((o) => getOrderStatus(o) === 'Serving') ||
        matching.find((o) => getOrderStatus(o) === 'Pending') ||
        null
    );
}

function calcOrderTotal(order) {
    if (order?.total != null || order?.Total != null) {
        return Number(order.total ?? order.Total ?? 0);
    }
    return getOrderItems(order)
        .filter((item) => getOrderItemStatus(item) !== 'Cancelled')
        .reduce(
            (sum, item) =>
                sum +
                Number(item.unitPrice ?? item.UnitPrice ?? 0) *
                Number(item.quantity ?? item.Quantity ?? 0),
            0
        );
}

/* ─── Card bàn Occupied đồng bộ style với TableLayout ─── */
function OccupiedTableCard({ table, areaName, activeOrder, isSelected, onSelect }) {
    const s = STATUS_STYLES.Occupied || {
        bg: 'bg-rose-500',
        light: 'bg-rose-50',
        text: 'text-rose-700',
        border: 'border-rose-200',
    };
    const seats = Number(table.seats) || 4;
    const isLarge = seats >= 6;
    const activeItemsCount = activeOrder
        ? getOrderItems(activeOrder).filter((d) => getOrderItemStatus(d) !== 'Cancelled').length
        : 0;

    const chairs = [];
    for (let i = 0; i < seats; i++) {
        const angle = (360 / seats) * i - 90;
        const rad = (angle * Math.PI) / 180;
        const dist = isLarge ? 36 : 30;
        chairs.push({
            x: Math.cos(rad) * dist,
            y: Math.sin(rad) * dist,
        });
    }

    return (
        <button
            type="button"
            onClick={() => onSelect(table)}
            className={`group flex cursor-pointer flex-col items-center justify-center rounded-2xl border p-4 transition
                ${isSelected
                    ? 'border-[#081126] bg-amber-50/70 ring-2 ring-[#DCC8A8] shadow-md'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm'}`}
        >
            <div className="relative flex h-24 w-24 items-center justify-center">
                {chairs.map((c, i) => (
                    <div
                        key={i}
                        className={`absolute h-2.5 w-2.5 rounded-sm border ${s.light} ${s.border}`}
                        style={{
                            left: `calc(50% + ${c.x}px - 5px)`,
                            top: `calc(50% + ${c.y}px - 5px)`,
                        }}
                    />
                ))}
                <div
                    className={`relative z-10 flex flex-col items-center justify-center border-2 shadow-sm transition
                        ${isLarge ? 'h-11 w-14 rounded-xl' : 'h-12 w-12 rounded-full'}
                        ${isSelected ? 'scale-105' : 'group-hover:scale-105'}
                        ${s.light} ${s.border} ${s.text}`}
                >
                    <span className="text-[11px] font-bold leading-none">{table.name}</span>
                    <span className="mt-0.5 text-[8px] font-medium opacity-75">{seats}p</span>
                </div>
            </div>

            <div className="mt-1 text-center">
                <p className="text-xs font-bold text-slate-800">{table.name}</p>
                <p className="text-[10px] text-slate-400">{areaName || '—'}</p>
                {activeOrder ? (
                    <span className="mt-1.5 inline-block rounded-full bg-[#081126] px-2.5 py-0.5 text-[10px] font-semibold text-[#DCC8A8]">
                        Order #{getOrderId(activeOrder)} · {activeItemsCount} items
                    </span>
                ) : (
                    <span className="mt-1.5 inline-block rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[10px] font-semibold text-rose-700">
                        Occupied · No order
                    </span>
                )}
            </div>
        </button>
    );
}

export default function OrderManagement() {
    const { currentUser } = useAuth();

    const authEmployeeId =
        currentUser?.employeeId ??
        currentUser?.EmployeeId ??
        currentUser?.employeeID ??
        currentUser?.EmployeeID ??
        '';
    const authEmployeeName =
        currentUser?.name ??
        currentUser?.fullName ??
        currentUser?.FullName ??
        currentUser?.Name ??
        currentUser?.username ??
        currentUser?.Username ??
        '';
    const hasExplicitEmployeeId =
        Number.isInteger(Number(authEmployeeId)) && Number(authEmployeeId) > 0;

    const [orders, setOrders] = useState([]);
    const [menuItems, setMenuItems] = useState([]);
    const [inventoryMap, setInventoryMap] = useState({});
    const [areas, setAreas] = useState([]);
    const [tables, setTables] = useState([]);

    const [activeTab, setActiveTab] = useState('tables'); // 'tables' | 'orders'
    const [selectedAreaId, setSelectedAreaId] = useState('ALL');
    const [selectedTable, setSelectedTable] = useState(null);
    const [employeeIdInput, setEmployeeIdInput] = useState(
        hasExplicitEmployeeId ? String(authEmployeeId) : ''
    );

    // Giỏ gọi món theo menuItemID: { [id]: { quantity: number, note: string } }
    const [cart, setCart] = useState({});
    const [menuSearch, setMenuSearch] = useState('');

    // Tab Order List
    const [selectedOrderId, setSelectedOrderId] = useState(null);
    const [filterStatus, setFilterStatus] = useState('All');

    // Modal xác nhận hủy món
    const [cancelItemModal, setCancelItemModal] = useState(null);

    const [loading, setLoading] = useState(true);
    const [menuLoading, setMenuLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');

    useEffect(() => {
        if (hasExplicitEmployeeId) {
            setEmployeeIdInput(String(authEmployeeId));
        }
    }, [authEmployeeId, hasExplicitEmployeeId]);

    const loadOrders = useCallback(async () => {
        try {
            const data = await getOrders();
            const list = Array.isArray(data) ? data : [];
            setOrders(list);
            setSelectedOrderId((currentId) => {
                if (list.some((order) => getOrderId(order) === currentId)) {
                    return currentId;
                }
                return list.length ? getOrderId(list[0]) : null;
            });
        } catch (err) {
            setError(err.message || 'Failed to load orders.');
        }
    }, []);

    const loadMenuItems = useCallback(async () => {
        setMenuLoading(true);
        try {
            const [menuData, inventoryData] = await Promise.all([
                getMenuItems(),
                getDailyInventories().catch((invErr) => {
                    console.warn('Could not load daily inventories:', invErr);
                    return [];
                }),
            ]);

            const list = Array.isArray(menuData)
                ? menuData
                : Array.isArray(menuData?.value)
                    ? menuData.value
                    : Array.isArray(menuData?.data)
                        ? menuData.data
                        : [];
            setMenuItems(list.filter(isMenuActive));

            const invMap = {};
            if (Array.isArray(inventoryData)) {
                inventoryData.forEach((inv) => {
                    const mId = String(inv.menuItemID ?? inv.MenuItemID ?? '');
                    if (mId) {
                        invMap[mId] = {
                            inventoryID: inv.inventoryID ?? inv.InventoryID,
                            initialQuantity: Number(inv.initialQuantity ?? inv.InitialQuantity ?? 0),
                            remainingQuantity: Number(inv.remainingQuantity ?? inv.RemainingQuantity ?? 0),
                        };
                    }
                });
            }
            setInventoryMap(invMap);
        } catch (err) {
            setError(`Failed to load menu items: ${err.message || 'API error'}`);
        } finally {
            setMenuLoading(false);
        }
    }, []);

    const loadTablesAndAreas = useCallback(async () => {
        try {
            const [apiAreas, apiTables] = await Promise.all([getAreas(), getTables()]);

            if (Array.isArray(apiAreas)) {
                setAreas(
                    apiAreas.map((a) => ({
                        id: String(a.areaID ?? a.id),
                        name: a.areaName ?? a.name,
                    }))
                );
            }

            if (Array.isArray(apiTables)) {
                const formatted = apiTables.map((t) => ({
                    id: String(t.tableID ?? t.id),
                    areaId: String(t.areaID ?? t.areaId),
                    name: t.tableName ?? t.name,
                    seats: Number(t.capacity ?? t.seats ?? 4),
                    status: t.status || 'Available',
                }));
                setTables(formatted);

                setSelectedTable((prev) => {
                    if (!prev) return null;
                    const updated = formatted.find((x) => x.id === prev.id);
                    return updated && updated.status === 'Occupied' ? updated : null;
                });
            }
        } catch (err) {
            setError(`Failed to load tables: ${err.message || 'API error'}`);
        }
    }, []);

    const refreshAll = useCallback(async () => {
        setLoading(true);
        setError('');
        await Promise.all([loadOrders(), loadMenuItems(), loadTablesAndAreas()]);
        setLoading(false);
    }, [loadOrders, loadMenuItems, loadTablesAndAreas]);

    useEffect(() => {
        refreshAll();
    }, [refreshAll]);

    const occupiedTables = useMemo(
        () => tables.filter((t) => t.status === 'Occupied'),
        [tables]
    );

    const visibleOccupiedTables = useMemo(() => {
        if (selectedAreaId === 'ALL') return occupiedTables;
        return occupiedTables.filter((t) => t.areaId === selectedAreaId);
    }, [occupiedTables, selectedAreaId]);

    const areaMap = useMemo(() => {
        const m = {};
        areas.forEach((a) => {
            m[a.id] = a.name;
        });
        return m;
    }, [areas]);

    const tableMap = useMemo(() => {
        const m = {};
        tables.forEach((t) => {
            m[t.id] = t.name;
        });
        return m;
    }, [tables]);

    const filteredMenuItems = useMemo(() => {
        const q = menuSearch.trim().toLowerCase();
        if (!q) return menuItems;
        return menuItems.filter((item) =>
            getMenuName(item).toLowerCase().includes(q)
        );
    }, [menuItems, menuSearch]);

    const selectedTableActiveOrder = useMemo(() => {
        if (!selectedTable) return null;
        return getActiveTableOrder(orders, selectedTable.id);
    }, [orders, selectedTable]);

    const cartEntries = useMemo(() => {
        return Object.entries(cart)
            .map(([menuId, entry]) => {
                const menuItem = menuItems.find(
                    (m) => String(getMenuId(m)) === String(menuId)
                );
                if (!menuItem || entry.quantity < 1) return null;
                return {
                    menuItem,
                    menuItemID: Number(menuId),
                    quantity: entry.quantity,
                    note: entry.note || '',
                };
            })
            .filter(Boolean);
    }, [cart, menuItems]);

    const estimatedTotal = useMemo(() => {
        return cartEntries.reduce(
            (sum, entry) => sum + getMenuPrice(entry.menuItem) * entry.quantity,
            0
        );
    }, [cartEntries]);

    const selectedOrder =
        orders.find((order) => getOrderId(order) === selectedOrderId) ?? null;

    const filteredOrders =
        filterStatus === 'All'
            ? orders
            : orders.filter((order) => getOrderStatus(order) === filterStatus);

    function handleSelectOccupiedTable(table) {
        setSelectedTable(table);
        setCart({});
        setMenuSearch('');
        setError('');
        setMessage('');
    }

    function updateCartQuantity(menuItem, nextQtyRaw) {
        const id = String(getMenuId(menuItem));
        const inv = getMenuInventory(menuItem, inventoryMap);
        const remaining = inv ? inv.remainingQuantity : null;
        const parsed = parseInt(nextQtyRaw, 10);

        if (Number.isNaN(parsed) || parsed <= 0) {
            setCart((prev) => {
                const next = { ...prev };
                delete next[id];
                return next;
            });
            return;
        }

        let finalQty = Math.min(parsed, 1000);
        if (remaining !== null) {
            if (remaining <= 0) {
                setError(`"${getMenuName(menuItem)}" is out of stock.`);
                return;
            }
            if (finalQty > remaining) {
                finalQty = remaining;
                setError(
                    `"${getMenuName(menuItem)}" only has ${remaining} left in today's inventory.`
                );
            } else {
                setError('');
            }
        }

        setCart((prev) => ({
            ...prev,
            [id]: {
                quantity: finalQty,
                note: prev[id]?.note || '',
            },
        }));
    }

    function updateCartNote(menuItemId, noteValue) {
        const id = String(menuItemId);
        setCart((prev) => {
            if (!prev[id]) return prev;
            return {
                ...prev,
                [id]: {
                    ...prev[id],
                    note: noteValue,
                },
            };
        });
    }

    async function handleCreateOrder(event) {
        event.preventDefault();
        setError('');
        setMessage('');

        if (!selectedTable) {
            setError('Please select an Occupied table first.');
            return;
        }

        const employeeID = Number(
            hasExplicitEmployeeId ? authEmployeeId : employeeIdInput
        );
        if (!Number.isInteger(employeeID) || employeeID < 1) {
            setError('Employee ID must be a positive integer.');
            return;
        }

        const tableID = Number(selectedTable.id);
        if (!Number.isInteger(tableID) || tableID < 1) {
            setError('Invalid Table ID.');
            return;
        }

        if (cartEntries.length === 0) {
            setError('Please select at least one item from the menu.');
            return;
        }

        const itemsPayload = [];
        for (const entry of cartEntries) {
            const inv = getMenuInventory(entry.menuItem, inventoryMap);
            const remaining = inv ? inv.remainingQuantity : null;

            if (remaining !== null && entry.quantity > remaining) {
                setError(
                    `"${getMenuName(entry.menuItem)}" exceeds remaining inventory (${remaining}).`
                );
                return;
            }
            if (entry.note.trim().length > 255) {
                setError(
                    `Note for "${getMenuName(entry.menuItem)}" must not exceed 255 characters.`
                );
                return;
            }

            itemsPayload.push({
                menuItemID: entry.menuItemID,
                quantity: entry.quantity,
                note: entry.note.trim() || null,
            });
        }

        setSaving(true);
        try {
            const created = await createOrder({
                employeeID,
                tableIDs: [tableID],
                items: itemsPayload,
            });

            await Promise.all([loadOrders(), loadMenuItems()]);

            const newId = created?.orderID ?? created?.OrderID;
            if (newId != null) {
                setSelectedOrderId(newId);
            }

            setCart({});
            setMessage(
                `Order submitted for ${selectedTable.name} (${itemsPayload.length} items).`
            );
        } catch (err) {
            setError(err.message || 'Failed to create order.');
        } finally {
            setSaving(false);
        }
    }

    async function handleStatusChange(order, newStatus) {
        const id = getOrderId(order);
        if (newStatus === getOrderStatus(order)) return;

        setError('');
        setMessage('');
        setSaving(true);

        try {
            await updateOrderStatus(id, newStatus);
            setOrders((current) =>
                current.map((item) =>
                    getOrderId(item) === id
                        ? { ...item, status: newStatus, Status: newStatus }
                        : item
                )
            );
            setMessage(`Order status updated for order #${id}.`);
        } catch (err) {
            setError(err.message || 'Failed to update order status.');
        } finally {
            setSaving(false);
        }
    }

    function openCancelItemModal(order, item) {
        const detailId = getOrderDetailId(item);
        if (!detailId) return;
        setCancelItemModal({
            orderDetailID: detailId,
            orderID: getOrderId(order),
            itemName:
                item.itemName ??
                item.ItemName ??
                `Item #${item.menuItemID ?? item.MenuItemID}`,
            quantity: item.quantity ?? item.Quantity ?? 1,
        });
    }

    async function handleConfirmCancelItem() {
        if (!cancelItemModal || saving) return;

        setError('');
        setMessage('');
        setSaving(true);

        try {
            const res = await cancelOrderItem(cancelItemModal.orderDetailID);
            await Promise.all([
                loadOrders(),
                loadMenuItems(),
                loadTablesAndAreas(),
            ]);

            setMessage(
                res?.orderCancelled
                    ? `Cancelled "${cancelItemModal.itemName}" × ${cancelItemModal.quantity}. All items were cancelled, so Order #${cancelItemModal.orderID} is Cancelled and the table is now Available.`
                    : `Cancelled "${cancelItemModal.itemName}" × ${cancelItemModal.quantity} from Order #${cancelItemModal.orderID}.`
            );
            setCancelItemModal(null);
        } catch (err) {
            setError(err.message || 'Failed to cancel item.');
            setCancelItemModal(null);
            await Promise.all([loadOrders(), loadTablesAndAreas()]);
        } finally {
            setSaving(false);
        }
    }

    const activeServingCount = useMemo(
        () => orders.filter((o) => getOrderStatus(o) === 'Serving').length,
        [orders]
    );

    return (
        <div className="mx-auto max-w-[1400px] space-y-5 px-4 py-6 font-sans">
            {/* Header */}
            <header className="relative overflow-hidden rounded-2xl border border-[#DCC8A8]/20 bg-[#081126] p-6 text-white shadow-lg">
                <div className="pointer-events-none absolute -top-10 -right-10 h-60 w-60 rounded-full bg-amber-400/5 blur-3xl" />
                <div className="relative z-10 flex flex-col items-start justify-between gap-4 md:flex-row md:items-center">
                    <div>
                        <p className="text-[10px] font-bold uppercase tracking-[.2em] text-[#DCC8A8]">
                            ✦ Lumière Restaurant ✦
                        </p>
                        <h1 className="mt-0.5 font-serif text-2xl font-bold text-[#F5F2EA]">
                            Order Management
                        </h1>
                        <p className="mt-1 text-[11px] text-[#8995AD]">
                            Select an Occupied table to take orders, track inventory & cancel pending items
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <div className="flex rounded-lg border border-white/10 bg-white/10 p-0.5">
                            <button
                                type="button"
                                onClick={() => setActiveTab('tables')}
                                className={`cursor-pointer rounded-md px-3 py-1.5 text-[11px] font-semibold transition
                                    ${activeTab === 'tables'
                                        ? 'bg-[#DCC8A8] text-[#081126] shadow'
                                        : 'text-slate-400 hover:text-white'}`}
                            >
                                <IconGlyph glyph="🪑" size={14} /> Occupied Tables ({occupiedTables.length})
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab('orders')}
                                className={`cursor-pointer rounded-md px-3 py-1.5 text-[11px] font-semibold transition
                                    ${activeTab === 'orders'
                                        ? 'bg-[#DCC8A8] text-[#081126] shadow'
                                        : 'text-slate-400 hover:text-white'}`}
                            >
                                <IconGlyph glyph="📋" size={14} /> Order List ({orders.length})
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={refreshAll}
                            disabled={loading || saving}
                            className="cursor-pointer rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-[#DCC8A8] transition hover:bg-white/15 disabled:opacity-50"
                        >
                            {loading ? 'Loading...' : '↻ Refresh'}
                        </button>
                    </div>
                </div>

                {/* Stats */}
                <div className="relative z-10 mt-5 flex flex-wrap gap-2">
                    {[
                        { l: 'Occupied Tables', v: occupiedTables.length, c: 'text-rose-400' },
                        { l: 'Serving Orders', v: activeServingCount, c: 'text-amber-400' },
                        { l: 'Active Menu', v: menuItems.length, c: 'text-emerald-400' },
                        { l: 'Total Orders', v: orders.length, c: 'text-white/90' },
                    ].map((s) => (
                        <div
                            key={s.l}
                            className="min-w-[100px] rounded-lg border border-white/10 bg-white/5 px-3.5 py-2"
                        >
                            <span className={`block text-lg font-bold leading-none ${s.c}`}>
                                {s.v}
                            </span>
                            <span className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                                {s.l}
                            </span>
                        </div>
                    ))}
                </div>
            </header>

            {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-medium text-rose-800">
                    <strong>Error:</strong> {error}
                </div>
            )}

            {message && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-medium text-emerald-800">
                    {message}
                </div>
            )}

            {/* ═══ TAB 1: OCCUPIED TABLES & ORDER MENU ═══ */}
            {activeTab === 'tables' && (
                <div className="space-y-4">
                    {/* Area Filter Tabs */}
                    <div className="flex gap-2 overflow-x-auto pb-0.5">
                        <button
                            type="button"
                            onClick={() => {
                                setSelectedAreaId('ALL');
                                setSelectedTable(null);
                                setCart({});
                            }}
                            className={`flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl border px-4 py-2.5 text-left transition
                                ${selectedAreaId === 'ALL'
                                    ? 'border-[#DCC8A8]/40 bg-[#081126] text-[#F5F2EA] shadow-md'
                                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}`}
                        >
                            <IconGlyph glyph="🏛️" size={16} />
                            <div>
                                <div className="text-xs font-bold">All Areas</div>
                                <div
                                    className={`text-[10px] ${selectedAreaId === 'ALL' ? 'text-[#DCC8A8]/70' : 'text-slate-400'}`}
                                >
                                    {occupiedTables.length} occupied
                                </div>
                            </div>
                        </button>

                        {areas.map((area) => {
                            const count = occupiedTables.filter(
                                (t) => t.areaId === area.id
                            ).length;
                            return (
                                <button
                                    key={area.id}
                                    type="button"
                                    onClick={() => {
                                        setSelectedAreaId(area.id);
                                        setSelectedTable(null);
                                        setCart({});
                                    }}
                                    className={`flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl border px-4 py-2.5 text-left transition
                                        ${selectedAreaId === area.id
                                            ? 'border-[#DCC8A8]/40 bg-[#081126] text-[#F5F2EA] shadow-md'
                                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}`}
                                >
                                    <IconGlyph glyph="🏛️" size={16} />
                                    <div>
                                        <div className="text-xs font-bold">{area.name}</div>
                                        <div
                                            className={`text-[10px] ${selectedAreaId === area.id ? 'text-[#DCC8A8]/70' : 'text-slate-400'}`}
                                        >
                                            {count} occupied
                                        </div>
                                    </div>
                                </button>
                            );
                        })}
                    </div>

                    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                        {/* Cột trái: Danh sách bàn đang Occupied */}
                        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5">
                            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                                <div>
                                    <h2 className="text-sm font-bold text-slate-800">
                                        Occupied Tables
                                    </h2>
                                    <p className="text-[11px] text-slate-400">
                                        Only tables with status "Occupied" appear here
                                    </p>
                                </div>
                                <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                                    {visibleOccupiedTables.length}
                                </span>
                            </div>

                            {loading ? (
                                <p className="py-12 text-center text-xs text-slate-400">
                                    Loading tables...
                                </p>
                            ) : visibleOccupiedTables.length === 0 ? (
                                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-12 text-center">
                                    <IconGlyph glyph="🪑" size={32} className="mb-2 opacity-40" />
                                    <p className="text-xs font-semibold text-slate-500">
                                        No Occupied tables in this area
                                    </p>
                                    <p className="mt-1 text-[11px] text-slate-400">
                                        Set a table status to "Occupied" in Table Layout to start ordering.
                                    </p>
                                </div>
                            ) : (
                                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
                                    {visibleOccupiedTables.map((tbl) => (
                                        <OccupiedTableCard
                                            key={tbl.id}
                                            table={tbl}
                                            areaName={areaMap[tbl.areaId]}
                                            activeOrder={getActiveTableOrder(orders, tbl.id)}
                                            isSelected={selectedTable?.id === tbl.id}
                                            onSelect={handleSelectOccupiedTable}
                                        />
                                    ))}
                                </div>
                            )}
                        </section>

                        {/* Cột phải: Thông tin Bàn + Nhân viên + Active Order + Menu */}
                        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7">
                            {!selectedTable ? (
                                <div className="flex h-full min-h-[380px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center">
                                    <IconGlyph glyph="🖱️" size={34} className="mb-2 opacity-40" />
                                    <p className="text-sm font-semibold text-slate-600">
                                        Select an Occupied table on the left
                                    </p>
                                    <p className="mt-1 text-xs text-slate-400">
                                        Table & staff names will be auto-filled and the menu will appear here.
                                    </p>
                                </div>
                            ) : (
                                <form onSubmit={handleCreateOrder} className="space-y-4">
                                    {/* Thông tin Table & Employee */}
                                    <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                                        <div>
                                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                                Selected Table
                                            </p>
                                            <p className="mt-0.5 text-sm font-bold text-slate-900">
                                                {selectedTable.name}
                                                <span className="ml-1.5 text-xs font-normal text-slate-500">
                                                    ({areaMap[selectedTable.areaId] || 'Area'} · {selectedTable.seats} seats)
                                                </span>
                                            </p>
                                        </div>

                                        <div>
                                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                                Employee
                                            </p>
                                            {hasExplicitEmployeeId ? (
                                                <p className="mt-0.5 text-sm font-bold text-slate-900">
                                                    {authEmployeeName || `Employee #${authEmployeeId}`}
                                                </p>
                                            ) : (
                                                <div className="mt-0.5 flex items-center gap-2">
                                                    <span className="text-sm font-bold text-slate-900">
                                                        {authEmployeeName || 'Staff'}
                                                    </span>
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        required
                                                        value={employeeIdInput}
                                                        onChange={(e) => setEmployeeIdInput(e.target.value)}
                                                        placeholder="Emp ID"
                                                        className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold"
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {/* Đơn Serving hiện tại của bàn + nút Cancel món Pending */}
                                    {selectedTableActiveOrder && (
                                        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <p className="text-xs font-bold text-amber-900">
                                                    Active {getOrderStatus(selectedTableActiveOrder)} Order #
                                                    {getOrderId(selectedTableActiveOrder)}
                                                </p>
                                                <span className="text-xs font-bold text-amber-900">
                                                    Current Total: {formatMoney(calcOrderTotal(selectedTableActiveOrder))}
                                                </span>
                                            </div>

                                            <div className="mt-2.5 max-h-44 space-y-1.5 overflow-y-auto pr-1">
                                                {getOrderItems(selectedTableActiveOrder).map((it, idx) => {
                                                    const detailId = getOrderDetailId(it);
                                                    const itemStatus = getOrderItemStatus(it);
                                                    const isCancelled = itemStatus === 'Cancelled';
                                                    const canCancel =
                                                        itemStatus === 'Pending' &&
                                                        getOrderStatus(selectedTableActiveOrder) !== 'Completed' &&
                                                        getOrderStatus(selectedTableActiveOrder) !== 'Cancelled';
                                                    const itemName =
                                                        it.itemName ??
                                                        it.ItemName ??
                                                        `Item #${it.menuItemID ?? it.MenuItemID}`;
                                                    const qty = it.quantity ?? it.Quantity ?? 0;

                                                    return (
                                                        <div
                                                            key={detailId ?? idx}
                                                            className="flex items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-white px-3 py-2"
                                                        >
                                                            <div className="min-w-0 flex-1">
                                                                <p
                                                                    className={`text-xs font-semibold ${isCancelled
                                                                            ? 'text-slate-400 line-through'
                                                                            : 'text-slate-800'
                                                                        }`}
                                                                >
                                                                    {itemName} × {qty}
                                                                </p>
                                                                {(it.note ?? it.Note) && (
                                                                    <p className="text-[10px] text-slate-400">
                                                                        Note: {it.note ?? it.Note}
                                                                    </p>
                                                                )}
                                                            </div>

                                                            <div className="flex shrink-0 items-center gap-2">
                                                                <span
                                                                    className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${ITEM_STATUS_BADGE[itemStatus] ||
                                                                        'border-slate-200 bg-slate-50 text-slate-600'
                                                                        }`}
                                                                >
                                                                    {itemStatus}
                                                                </span>
                                                                {canCancel && detailId && (
                                                                    <button
                                                                        type="button"
                                                                        disabled={saving}
                                                                        onClick={() =>
                                                                            openCancelItemModal(
                                                                                selectedTableActiveOrder,
                                                                                it
                                                                            )
                                                                        }
                                                                        className="cursor-pointer rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-40"
                                                                    >
                                                                        Cancel
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                            <p className="mt-2 text-[10px] text-amber-700">
                                                Only items in "Pending" status (not yet cooked) can be cancelled.
                                            </p>
                                        </div>
                                    )}

                                    {/* Thanh tìm kiếm Menu */}
                                    <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                                        <h3 className="text-sm font-bold text-slate-800">
                                            Menu Items
                                        </h3>
                                        <input
                                            type="text"
                                            value={menuSearch}
                                            onChange={(e) => setMenuSearch(e.target.value)}
                                            placeholder="Search dish name..."
                                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-[#DCC8A8] focus:bg-white focus:outline-none sm:w-64"
                                        />
                                    </div>

                                    {/* Danh sách Menu */}
                                    {menuLoading ? (
                                        <p className="rounded-xl bg-slate-50 p-6 text-center text-xs text-slate-400">
                                            Loading menu items...
                                        </p>
                                    ) : filteredMenuItems.length === 0 ? (
                                        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
                                            No matching active menu items found.
                                        </p>
                                    ) : (
                                        <div className="max-h-[400px] space-y-2.5 overflow-y-auto pr-1">
                                            {filteredMenuItems.map((item) => {
                                                const id = String(getMenuId(item));
                                                const name = getMenuName(item);
                                                const price = getMenuPrice(item);
                                                const inv = getMenuInventory(item, inventoryMap);
                                                const remaining = inv ? inv.remainingQuantity : null;
                                                const cartEntry = cart[id];
                                                const qty = cartEntry?.quantity || 0;
                                                const outOfStock = remaining !== null && remaining <= 0;

                                                return (
                                                    <div
                                                        key={id}
                                                        className={`rounded-xl border p-3 transition
                                                            ${qty > 0
                                                                ? 'border-[#081126] bg-amber-50/30'
                                                                : 'border-slate-200 bg-white'}`}
                                                    >
                                                        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                                                            <div className="min-w-0 flex-1">
                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    <p className="text-xs font-bold text-slate-900">
                                                                        {name}
                                                                    </p>
                                                                    {inv ? (
                                                                        <span
                                                                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold
                                                                                ${outOfStock
                                                                                    ? 'bg-rose-100 text-rose-700'
                                                                                    : remaining <= 5
                                                                                        ? 'bg-amber-100 text-amber-800'
                                                                                        : 'bg-emerald-100 text-emerald-700'}`}
                                                                        >
                                                                            {outOfStock
                                                                                ? 'Out of stock (0)'
                                                                                : inv.initialQuantity != null
                                                                                    ? `Remaining: ${remaining}/${inv.initialQuantity}`
                                                                                    : `Remaining: ${remaining}`}
                                                                        </span>
                                                                    ) : (
                                                                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">
                                                                            No daily limit
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <p className="mt-0.5 text-xs font-semibold text-slate-600">
                                                                    {formatMoney(price)}
                                                                </p>
                                                            </div>

                                                            <div className="flex items-center gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    disabled={qty <= 0 || saving}
                                                                    onClick={() => updateCartQuantity(item, qty - 1)}
                                                                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-sm font-bold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                                                                >
                                                                    -
                                                                </button>
                                                                <input
                                                                    type="number"
                                                                    min="0"
                                                                    max={remaining !== null ? remaining : 1000}
                                                                    disabled={outOfStock || saving}
                                                                    value={qty}
                                                                    onChange={(e) =>
                                                                        updateCartQuantity(item, e.target.value)
                                                                    }
                                                                    className="h-8 w-14 rounded-lg border border-slate-200 bg-white text-center text-xs font-bold text-slate-900"
                                                                />
                                                                <button
                                                                    type="button"
                                                                    disabled={
                                                                        outOfStock ||
                                                                        saving ||
                                                                        (remaining !== null && qty >= remaining)
                                                                    }
                                                                    onClick={() => updateCartQuantity(item, qty + 1)}
                                                                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-[#081126] text-sm font-bold text-[#DCC8A8] hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                                                                >
                                                                    +
                                                                </button>
                                                            </div>
                                                        </div>

                                                        {qty > 0 && (
                                                            <div className="mt-2.5 flex items-center gap-2 border-t border-slate-100 pt-2.5">
                                                                <input
                                                                    type="text"
                                                                    maxLength={255}
                                                                    value={cartEntry?.note || ''}
                                                                    onChange={(e) =>
                                                                        updateCartNote(id, e.target.value)
                                                                    }
                                                                    placeholder="Note for kitchen (e.g. less ice, less spicy)..."
                                                                    className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-[#DCC8A8] focus:outline-none"
                                                                />
                                                                <span className="shrink-0 text-xs font-bold text-slate-800">
                                                                    {formatMoney(price * qty)}
                                                                </span>
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}

                                    {/* Footer tổng tiền & Submit */}
                                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#081126] p-4 text-white">
                                        <div>
                                            <p className="text-[10px] font-bold uppercase tracking-wider text-[#DCC8A8]">
                                                New Items ({cartEntries.length}) · Estimated Total
                                            </p>
                                            <p className="mt-0.5 text-xl font-black">
                                                {formatMoney(estimatedTotal)}
                                            </p>
                                        </div>

                                        <button
                                            type="submit"
                                            disabled={saving || cartEntries.length === 0}
                                            className="cursor-pointer rounded-xl bg-[#DCC8A8] px-5 py-2.5 text-xs font-bold text-[#081126] shadow transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                                        >
                                            {saving ? 'Submitting...' : 'Submit Order'}
                                        </button>
                                    </div>
                                </form>
                            )}
                        </section>
                    </div>
                </div>
            )}

            {/* ═══ TAB 2: ORDER LIST & STATUS MANAGEMENT ═══ */}
            {activeTab === 'orders' && (
                <div className="space-y-4">
                    <section className="flex flex-wrap gap-2">
                        {['All', ...STATUSES].map((status) => (
                            <button
                                type="button"
                                key={status}
                                onClick={() => setFilterStatus(status)}
                                className={`cursor-pointer rounded-xl border px-4 py-2 text-xs font-bold transition
                                    ${filterStatus === status
                                        ? 'border-[#081126] bg-[#081126] text-[#DCC8A8]'
                                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
                            >
                                {status}
                            </button>
                        ))}
                    </section>

                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-2">
                            <div className="flex items-center justify-between border-b bg-slate-50 p-4">
                                <h2 className="text-sm font-bold text-slate-900">Order List</h2>
                                <span className="text-xs text-slate-500">
                                    {filteredOrders.length} orders
                                </span>
                            </div>

                            {loading ? (
                                <p className="p-8 text-center text-xs text-slate-500">
                                    Loading data...
                                </p>
                            ) : filteredOrders.length === 0 ? (
                                <div className="p-10 text-center">
                                    <p className="text-sm font-bold text-slate-700">No orders available</p>
                                    <p className="mt-1 text-xs text-slate-500">
                                        Switch to "Occupied Tables" tab to create a new order.
                                    </p>
                                </div>
                            ) : (
                                <div className="divide-y divide-slate-100">
                                    {filteredOrders.map((order) => {
                                        const id = getOrderId(order);
                                        const items = getOrderItems(order);
                                        const activeCount = items.filter(
                                            (d) => getOrderItemStatus(d) !== 'Cancelled'
                                        ).length;
                                        const orderTableNames = getOrderTables(order).map(
                                            (tid) => tableMap[String(tid)] || `Table #${tid}`
                                        );
                                        const orderEmpId = order.employeeID ?? order.EmployeeID;
                                        const orderEmpName =
                                            order.employeeName ??
                                            order.EmployeeName ??
                                            (String(orderEmpId) === String(authEmployeeId)
                                                ? authEmployeeName
                                                : null);

                                        return (
                                            <button
                                                type="button"
                                                key={id}
                                                onClick={() => setSelectedOrderId(id)}
                                                className={`flex w-full cursor-pointer items-center justify-between gap-4 p-4 text-left hover:bg-slate-50
                                                    ${selectedOrderId === id
                                                        ? 'border-l-4 border-[#081126] bg-amber-50/50'
                                                        : ''}`}
                                            >
                                                <div>
                                                    <p className="font-mono text-sm font-bold text-slate-900">
                                                        Order #{id}
                                                    </p>
                                                    <p className="mt-0.5 text-xs font-medium text-slate-600">
                                                        Tables:{' '}
                                                        {orderTableNames.length
                                                            ? orderTableNames.join(', ')
                                                            : 'No tables assigned'}
                                                    </p>
                                                    <p className="mt-0.5 text-[11px] text-slate-500">
                                                        {orderEmpName || `Employee #${orderEmpId}`} ·{' '}
                                                        {activeCount} active items
                                                    </p>
                                                    <span className="mt-2 inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                                                        {getOrderStatus(order)}
                                                    </span>
                                                </div>

                                                <div className="shrink-0 text-right">
                                                    <p className="text-sm font-bold text-slate-900">
                                                        {formatMoney(calcOrderTotal(order))}
                                                    </p>
                                                    <p className="mt-1 text-[11px] text-slate-500">
                                                        {order.orderTime || order.OrderTime
                                                            ? new Date(
                                                                order.orderTime ?? order.OrderTime
                                                            ).toLocaleString('en-US')
                                                            : ''}
                                                    </p>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </section>

                        <aside className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                            {!selectedOrder ? (
                                <div className="py-8 text-center">
                                    <p className="text-sm font-bold text-slate-700">No Order Selected</p>
                                    <p className="mt-1 text-xs text-slate-500">
                                        Select an order from the list to view its details.
                                    </p>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    <div className="border-b border-slate-100 pb-3">
                                        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                                            Order Details
                                        </p>
                                        <h2 className="mt-0.5 text-xl font-bold text-slate-900">
                                            Order #{getOrderId(selectedOrder)}
                                        </h2>
                                        <p className="mt-1 text-xs text-slate-500">
                                            Tables:{' '}
                                            {getOrderTables(selectedOrder)
                                                .map((tid) => tableMap[String(tid)] || `Table #${tid}`)
                                                .join(', ') || '—'}
                                        </p>
                                    </div>

                                    <div>
                                        <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                                            Order Items
                                        </h3>

                                        {getOrderItems(selectedOrder).length === 0 ? (
                                            <p className="text-xs text-slate-500">
                                                This order has no item details.
                                            </p>
                                        ) : (
                                            <div className="space-y-2.5">
                                                {getOrderItems(selectedOrder).map((item, index) => {
                                                    const detailId = getOrderDetailId(item);
                                                    const itemStatus = getOrderItemStatus(item);
                                                    const isCancelled = itemStatus === 'Cancelled';
                                                    const canCancel =
                                                        itemStatus === 'Pending' &&
                                                        getOrderStatus(selectedOrder) !== 'Completed' &&
                                                        getOrderStatus(selectedOrder) !== 'Cancelled';
                                                    const name =
                                                        item.itemName ??
                                                        item.ItemName ??
                                                        `Item #${item.menuItemID ?? item.MenuItemID}`;
                                                    const quantity = item.quantity ?? item.Quantity ?? 0;
                                                    const price = item.unitPrice ?? item.UnitPrice ?? 0;

                                                    return (
                                                        <div
                                                            key={detailId ?? index}
                                                            className={`rounded-xl border p-3 ${isCancelled
                                                                    ? 'border-slate-200 bg-slate-100/70 opacity-75'
                                                                    : 'border-slate-200 bg-slate-50'
                                                                }`}
                                                        >
                                                            <div className="flex items-start justify-between gap-2">
                                                                <div className="min-w-0 flex-1">
                                                                    <p
                                                                        className={`text-xs font-bold ${isCancelled
                                                                                ? 'text-slate-400 line-through'
                                                                                : 'text-slate-900'
                                                                            }`}
                                                                    >
                                                                        {name} × {quantity}
                                                                    </p>
                                                                    <p
                                                                        className={`mt-0.5 text-xs ${isCancelled
                                                                                ? 'text-slate-400 line-through'
                                                                                : 'text-slate-700'
                                                                            }`}
                                                                    >
                                                                        {formatMoney(Number(price) * Number(quantity))}
                                                                    </p>
                                                                    {(item.note ?? item.Note) && (
                                                                        <p className="mt-1 text-[11px] text-slate-500">
                                                                            Note: {item.note ?? item.Note}
                                                                        </p>
                                                                    )}
                                                                </div>

                                                                <span
                                                                    className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${ITEM_STATUS_BADGE[itemStatus] ||
                                                                        'border-slate-200 bg-white text-slate-600'
                                                                        }`}
                                                                >
                                                                    {itemStatus}
                                                                </span>
                                                            </div>

                                                            {canCancel && detailId && (
                                                                <div className="mt-2 flex justify-end border-t border-slate-200/70 pt-2">
                                                                    <button
                                                                        type="button"
                                                                        disabled={saving}
                                                                        onClick={() =>
                                                                            openCancelItemModal(
                                                                                selectedOrder,
                                                                                item
                                                                            )
                                                                        }
                                                                        className="cursor-pointer rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-40"
                                                                    >
                                                                        Cancel Item
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>

                                    <div className="rounded-2xl bg-[#081126] p-4 text-white">
                                        <p className="text-[10px] font-bold uppercase text-[#DCC8A8]">
                                            Total Amount
                                        </p>
                                        <p className="mt-1 text-xl font-black">
                                            {formatMoney(calcOrderTotal(selectedOrder))}
                                        </p>
                                    </div>

                                    <label className="block text-xs font-bold text-slate-700">
                                        Update Status
                                        <select
                                            value={getOrderStatus(selectedOrder)}
                                            disabled={saving}
                                            onChange={(event) =>
                                                handleStatusChange(selectedOrder, event.target.value)
                                            }
                                            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs"
                                        >
                                            {STATUSES.map((status) => (
                                                <option key={status} value={status}>
                                                    {status}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                </div>
                            )}
                        </aside>
                    </div>
                </div>
            )}

            {/* Modal xác nhận hủy món */}
            {cancelItemModal && (
                <div
                    className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
                    onClick={() => !saving && setCancelItemModal(null)}
                >
                    <div
                        className="w-full max-w-sm overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
                            <h3 className="text-sm font-bold text-slate-800">Cancel Order Item</h3>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => setCancelItemModal(null)}
                                className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-slate-100 text-[10px] text-slate-500 hover:bg-slate-200"
                            >
                                ✕
                            </button>
                        </div>
                        <div className="space-y-4 p-5">
                            <div className="rounded-xl border border-rose-100 bg-rose-50 p-3 text-xs font-medium leading-relaxed text-rose-800">
                                Are you sure you want to cancel{' '}
                                <strong>
                                    {cancelItemModal.itemName} × {cancelItemModal.quantity}
                                </strong>{' '}
                                from Order #{cancelItemModal.orderID}? Inventory quantity will be
                                restored.
                            </div>
                            <div className="flex justify-end gap-2">
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => setCancelItemModal(null)}
                                    className="cursor-pointer rounded-lg bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200 disabled:opacity-50"
                                >
                                    Keep Item
                                </button>
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={handleConfirmCancelItem}
                                    className="cursor-pointer rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-rose-700 disabled:opacity-50"
                                >
                                    {saving ? 'Cancelling...' : 'Confirm Cancel'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}