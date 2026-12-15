import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { getMenuItems } from '../../api/menuApi';
import {
    createDailyInventory,
    getDailyInventories,
    updateDailyInventory,
} from '../../api/dailyInventoryApi';

function getToday() {
    const now = new Date();
    return [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, '0'),
        String(now.getDate()).padStart(2, '0'),
    ].join('-');
}

function shiftDate(dateStr, deltaDays) {
    const [year, month, day] = String(dateStr).slice(0, 10).split('-').map(Number);
    const dt = new Date(year, month - 1, day + deltaDays);
    return [
        dt.getFullYear(),
        String(dt.getMonth() + 1).padStart(2, '0'),
        String(dt.getDate()).padStart(2, '0'),
    ].join('-');
}

function getInventoryId(item) {
    return item.inventoryID ?? item.InventoryID;
}

function getMenuItemId(item) {
    return item.menuItemID ?? item.MenuItemID;
}

function getItemName(item) {
    return item.itemName ?? item.ItemName ?? 'Items';
}

function getInitialQuantity(item) {
    return Number(item.initialQuantity ?? item.InitialQuantity ?? 0);
}

function getRemainingQuantity(item) {
    return Number(item.remainingQuantity ?? item.RemainingQuantity ?? 0);
}

function formatDate(value) {
    if (!value) return '—';
    const [year, month, day] = String(value).slice(0, 10).split('-');
    return `${day}/${month}/${year}`;
}

export default function DailyInventoryManagement() {
    const { currentUser } = useAuth();
    const userRole = (currentUser?.role || currentUser?.roleName || '').trim().toLowerCase();
    // Chỉ Owner, Admin, Manager mới có quyền thêm/sửa. Kitchen chỉ được xem.
    const canEdit = ['owner', 'admin', 'manager'].includes(userRole);

    const today = getToday();
    const [selectedDate, setSelectedDate] = useState(today);
    const [inventories, setInventories] = useState([]);
    const [menuItems, setMenuItems] = useState([]);
    const [recentQuantities, setRecentQuantities] = useState({});
    const [loadingRecent, setLoadingRecent] = useState(false);

    const [menuSearch, setMenuSearch] = useState('');
    const [search, setSearch] = useState('');

    const [bulkQuantities, setBulkQuantities] = useState({});
    const [selectedIds, setSelectedIds] = useState(() => new Set());
    const selectedIdsRef = useRef(selectedIds);
    selectedIdsRef.current = selectedIds;

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [editingId, setEditingId] = useState(null);

    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');

    const [editForm, setEditForm] = useState({
        initialQuantity: '0',
    });

    const isPastDate = Boolean(selectedDate && selectedDate < today);
    const isReadOnly = !canEdit || isPastDate;

    const activeMenuItems = useMemo(() => {
        return menuItems.filter((item) => {
            const id = Number(getMenuItemId(item));
            const isActive = item.isActive ?? item.IsActive ?? true;
            return id > 0 && isActive;
        });
    }, [menuItems]);

    const todayInventoryMap = useMemo(() => {
        const map = new Map();
        inventories.forEach((item) => {
            map.set(Number(getMenuItemId(item)), item);
        });
        return map;
    }, [inventories]);

    const filteredMenuItems = useMemo(() => {
        const keyword = menuSearch.trim().toLowerCase();
        if (!keyword) return activeMenuItems;
        return activeMenuItems.filter((item) => {
            const name = getItemName(item).toLowerCase();
            const id = String(getMenuItemId(item));
            return name.includes(keyword) || id.includes(keyword);
        });
    }, [activeMenuItems, menuSearch]);

    const unsetMenuItemIds = useMemo(() => {
        return activeMenuItems
            .map((item) => Number(getMenuItemId(item)))
            .filter((id) => !todayInventoryMap.has(id));
    }, [activeMenuItems, todayInventoryMap]);

    const filteredInventories = useMemo(() => {
        const keyword = search.trim().toLowerCase();

        return inventories.filter((item) => {
            const name = getItemName(item).toLowerCase();
            const id = String(getInventoryId(item));

            return name.includes(keyword) || id.includes(keyword);
        });
    }, [inventories, search]);

    const loadMenuItems = useCallback(async () => {
        const result = await getMenuItems();

        const items = Array.isArray(result)
            ? result
            : Array.isArray(result?.data)
                ? result.data
                : Array.isArray(result?.value)
                    ? result.value
                    : [];

        setMenuItems(items);
    }, []);

    const loadInventories = useCallback(async () => {
        if (!selectedDate) return;

        setLoading(true);
        setError('');

        try {
            const result = await getDailyInventories(selectedDate);
            setInventories(Array.isArray(result) ? result : []);
        } catch (err) {
            setError(err.message || 'Failed to load inventory data.');
        } finally {
            setLoading(false);
        }
    }, [selectedDate]);

    // Chỉ tải lịch sử 30 ngày gần nhất nếu user có quyền chỉnh sửa và không phải ngày quá khứ
    useEffect(() => {
        if (!canEdit || !selectedDate || isPastDate || activeMenuItems.length === 0) {
            setRecentQuantities({});
            setLoadingRecent(false);
            return;
        }

        let cancelled = false;
        const targetIds = new Set(activeMenuItems.map((item) => Number(getMenuItemId(item))));

        async function fetchRecent() {
            setLoadingRecent(true);
            const found = {};
            const batchSize = 7;
            const maxLookbackDays = 30;

            try {
                for (let start = 1; start <= maxLookbackDays; start += batchSize) {
                    if (cancelled) return;

                    const offsets = [];
                    for (let d = start; d < start + batchSize && d <= maxLookbackDays; d += 1) {
                        offsets.push(d);
                    }

                    const dates = offsets.map((offset) => shiftDate(selectedDate, -offset));
                    const responses = await Promise.allSettled(
                        dates.map((date) => getDailyInventories(date))
                    );

                    if (cancelled) return;

                    responses.forEach((res, idx) => {
                        if (res.status !== 'fulfilled' || !Array.isArray(res.value)) return;
                        const pastDate = dates[idx];

                        res.value.forEach((inv) => {
                            const menuId = Number(getMenuItemId(inv));
                            if (menuId > 0 && !found[menuId]) {
                                found[menuId] = {
                                    initialQuantity: getInitialQuantity(inv),
                                    date: pastDate,
                                };
                            }
                        });
                    });

                    const allFound = [...targetIds].every((id) => Boolean(found[id]));
                    if (allFound) break;
                }

                if (!cancelled) {
                    setRecentQuantities(found);
                }
            } finally {
                if (!cancelled) {
                    setLoadingRecent(false);
                }
            }
        }

        fetchRecent();

        return () => {
            cancelled = true;
        };
    }, [canEdit, selectedDate, isPastDate, activeMenuItems]);

    useEffect(() => {
        if (!canEdit) return;
        setBulkQuantities((prev) => {
            const next = {};
            activeMenuItems.forEach((item) => {
                const id = Number(getMenuItemId(item));
                if (selectedIdsRef.current.has(id) && prev[id] !== undefined) {
                    next[id] = prev[id];
                } else if (todayInventoryMap.has(id)) {
                    next[id] = String(getInitialQuantity(todayInventoryMap.get(id)));
                } else if (recentQuantities[id]) {
                    next[id] = String(recentQuantities[id].initialQuantity);
                } else {
                    next[id] = '50';
                }
            });
            return next;
        });
    }, [canEdit, activeMenuItems, todayInventoryMap, recentQuantities]);

    useEffect(() => {
        if (!canEdit) return;
        loadMenuItems().catch((err) => {
            setError(err.message || 'Failed to load menu items.');
        });
    }, [canEdit, loadMenuItems]);

    useEffect(() => {
        loadInventories();
    }, [loadInventories]);

    function resetMessages() {
        setError('');
        setNotice('');
    }

    function handleBulkQuantityChange(menuItemID, value) {
        if (isReadOnly) return;

        setBulkQuantities((prev) => ({
            ...prev,
            [menuItemID]: value,
        }));

        setSelectedIds((prev) => {
            if (prev.has(menuItemID)) return prev;
            const next = new Set(prev);
            next.add(menuItemID);
            return next;
        });
    }

    function toggleSelectItem(menuItemID) {
        if (isReadOnly) return;

        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(menuItemID)) {
                next.delete(menuItemID);
            } else {
                next.add(menuItemID);
            }
            return next;
        });
    }

    function handleSelectUnset() {
        if (isReadOnly) return;
        setSelectedIds(new Set(unsetMenuItemIds));
        resetMessages();
    }

    function handleSelectAll() {
        if (isReadOnly) return;
        setSelectedIds(
            new Set(activeMenuItems.map((item) => Number(getMenuItemId(item))))
        );
        resetMessages();
    }

    function handleClearSelection() {
        setSelectedIds(new Set());
    }

    async function handleBulkSave(event) {
        event.preventDefault();
        resetMessages();

        if (!canEdit) {
            setError('You do not have permission to modify daily food quantities.');
            return;
        }
        if (isPastDate) {
            setError('Cannot add or update food quantities for a past date.');
            return;
        }

        const targetIds = [...selectedIds];
        if (targetIds.length === 0) {
            setError('Please select at least one menu item to save.');
            return;
        }

        const operations = [];
        for (const menuItemID of targetIds) {
            const qty = Number(bulkQuantities[menuItemID]);
            if (!Number.isInteger(qty) || qty < 0) {
                const item = activeMenuItems.find(
                    (m) => Number(getMenuItemId(m)) === menuItemID
                );
                setError(
                    `Quantity for "${getItemName(item || {})}" must be a non-negative integer.`
                );
                return;
            }
            operations.push({ menuItemID, initialQuantity: qty });
        }

        setSaving(true);

        try {
            const results = await Promise.allSettled(
                operations.map(({ menuItemID, initialQuantity }) => {
                    const existing = todayInventoryMap.get(menuItemID);
                    if (existing) {
                        return updateDailyInventory(getInventoryId(existing), {
                            initialQuantity,
                        });
                    }
                    return createDailyInventory({
                        menuItemID,
                        date: selectedDate,
                        initialQuantity,
                        remainingQuantity: initialQuantity,
                    });
                })
            );

            const failed = results.filter((r) => r.status === 'rejected');
            const succeededCount = results.length - failed.length;

            if (succeededCount > 0) {
                setSelectedIds(new Set());
                await loadInventories();
            }

            if (failed.length > 0) {
                setError(
                    `Saved ${succeededCount} item(s), but ${failed.length} item(s) failed: ${failed[0].reason?.message || 'Unknown error'}`
                );
            } else {
                setNotice(
                    `Saved food quantities for ${succeededCount} item(s) successfully.`
                );
            }
        } catch (err) {
            setError(err.message || 'Failed to save food quantities.');
        } finally {
            setSaving(false);
        }
    }

    function handleEdit(item) {
        if (!canEdit) {
            setError('You do not have permission to edit food quantities.');
            return;
        }
        if (isPastDate) {
            setError('Cannot edit food quantities for a past date.');
            return;
        }

        setEditingId(getInventoryId(item));
        setEditForm({
            initialQuantity: String(getInitialQuantity(item)),
        });
        resetMessages();
    }

    async function handleUpdate(id) {
        resetMessages();

        if (!canEdit) {
            setError('You do not have permission to update food quantities.');
            return;
        }
        if (isPastDate) {
            setError('Cannot edit food quantities for a past date.');
            return;
        }

        const initialQuantity = Number(editForm.initialQuantity);

        if (!Number.isInteger(initialQuantity) || initialQuantity < 0) {
            setError('Initial quantity must be a non-negative integer.');
            return;
        }

        setSaving(true);

        try {
            await updateDailyInventory(id, { initialQuantity });

            setEditingId(null);
            setNotice('Food quantity updated successfully.');
            await loadInventories();
        } catch (err) {
            setError(err.message || 'Failed to update food quantity.');
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="mx-auto max-w-7xl space-y-6 px-2 py-4 sm:px-4">
            {/* Header */}
            <section className="rounded-3xl border border-[#DCC8A8]/30 bg-[#081126] p-6 text-white shadow-xl sm:p-8">
                <p className="text-xs font-black uppercase tracking-[0.25em] text-[#DCC8A8]">
                    Menu & Inventory
                </p>

                <div className="mt-3 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
                    <div>
                        <h1 className="text-3xl font-bold sm:text-4xl">
                            Daily Food Quantity
                        </h1>
                        <p className="mt-2 text-sm text-slate-300">
                            {canEdit
                                ? 'Manage daily food preparation quantities across your entire menu.'
                                : 'View remaining daily food portions and stock status for kitchen preparation.'}
                        </p>
                    </div>

                    <div className="w-full sm:w-56">
                        <label
                            htmlFor="inventory-date"
                            className="mb-2 block text-xs font-bold text-[#DCC8A8]"
                        >
                            {canEdit ? 'Management Date' : 'View Date'}
                        </label>
                        <input
                            id="inventory-date"
                            type="date"
                            value={selectedDate}
                            onChange={(event) => {
                                setSelectedDate(event.target.value);
                                setEditingId(null);
                                setSelectedIds(new Set());
                                resetMessages();
                            }}
                            className="w-full rounded-xl border border-white/15 bg-white px-3 py-3 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-[#DCC8A8]"
                        />
                    </div>
                </div>
            </section>

            {/* Thông báo chế độ chỉ xem đối với Kitchen */}
            {!canEdit && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
                    Read-only mode: Your role can monitor daily food preparation quantities and remaining stock, while Managers and Owners update quantities.
                </div>
            )}

            {error && (
                <div
                    role="alert"
                    className="flex items-start justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800"
                >
                    <span>{error}</span>
                    <button
                        type="button"
                        onClick={() => setError('')}
                        className="font-bold"
                    >
                        ×
                    </button>
                </div>
            )}

            {notice && (
                <div
                    role="status"
                    className="flex items-start justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
                >
                    <span>{notice}</span>
                    <button
                        type="button"
                        onClick={() => setNotice('')}
                        className="font-bold"
                    >
                        ×
                    </button>
                </div>
            )}

            {/* CHỈ HIỂN THỊ KHU VỰC THÊM / SỬA HÀNG LOẠT CHO OWNER / ADMIN / MANAGER */}
            {canEdit && (
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                            <h2 className="text-lg font-bold text-slate-900">
                                Add / Update Food Quantity (Full Menu)
                            </h2>
                            <p className="mt-1 text-xs text-slate-500">
                                Adjust quantities for multiple items on {formatDate(selectedDate)} at once. Unset items automatically pre-fill from their most recent previous date.
                            </p>
                        </div>

                        <span className="rounded-xl bg-[#081126] px-3 py-2 text-xs font-black text-[#DCC8A8]">
                            {isPastDate
                                ? 'READ-ONLY (PAST DATE)'
                                : loadingRecent
                                    ? 'LOADING HISTORY...'
                                    : `${activeMenuItems.length} MENU ITEMS`}
                        </span>
                    </div>

                    {isPastDate && (
                        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
                            View-only mode: {formatDate(selectedDate)} is in the past. You can only add or modify food quantities for today ({formatDate(today)}) or future dates.
                        </div>
                    )}

                    <form onSubmit={handleBulkSave} className="mt-5 space-y-4">
                        {/* Bulk controls */}
                        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                            <input
                                type="search"
                                value={menuSearch}
                                onChange={(event) => setMenuSearch(event.target.value)}
                                placeholder="Filter menu items by name or ID..."
                                className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-100 sm:max-w-xs"
                            />

                            <div className="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    onClick={handleSelectUnset}
                                    disabled={isPastDate || saving || unsetMenuItemIds.length === 0}
                                    className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    Select Unset ({unsetMenuItemIds.length})
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSelectAll}
                                    disabled={isPastDate || saving || activeMenuItems.length === 0}
                                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    Select All
                                </button>
                                <button
                                    type="button"
                                    onClick={handleClearSelection}
                                    disabled={isPastDate || saving || selectedIds.size === 0}
                                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    Clear
                                </button>
                                <button
                                    type="submit"
                                    disabled={isPastDate || saving || !selectedDate || selectedIds.size === 0}
                                    className="rounded-xl bg-[#081126] px-4 py-2 text-xs font-bold text-[#DCC8A8] transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {saving ? 'Saving...' : `Save Selected (${selectedIds.size})`}
                                </button>
                            </div>
                        </div>

                        {activeMenuItems.length === 0 ? (
                            <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                                No active menu items found.
                            </p>
                        ) : filteredMenuItems.length === 0 ? (
                            <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                                No menu items match your search.
                            </p>
                        ) : (
                            <div className="max-h-[420px] overflow-auto rounded-xl border border-slate-200">
                                <table className="w-full min-w-[700px] text-left text-sm">
                                    <thead className="sticky top-0 z-10 bg-slate-50 text-xs uppercase tracking-wide text-slate-500 shadow-xs">
                                        <tr>
                                            <th className="w-12 px-4 py-3 text-center">Pick</th>
                                            <th className="px-4 py-3">Menu Item</th>
                                            <th className="px-4 py-3">Default Source</th>
                                            <th className="w-40 px-4 py-3">Initial Quantity</th>
                                            <th className="px-4 py-3">Date Status</th>
                                        </tr>
                                    </thead>

                                    <tbody className="divide-y divide-slate-100">
                                        {filteredMenuItems.map((item) => {
                                            const menuId = Number(getMenuItemId(item));
                                            const todayInv = todayInventoryMap.get(menuId);
                                            const recent = recentQuantities[menuId];
                                            const isSelected = selectedIds.has(menuId);
                                            const qtyValue = bulkQuantities[menuId] ?? (isPastDate ? '0' : '50');

                                            return (
                                                <tr
                                                    key={menuId}
                                                    className={`transition ${isSelected ? 'bg-amber-50/50' : 'hover:bg-slate-50/70'}`}
                                                >
                                                    <td className="px-4 py-3 text-center">
                                                        <input
                                                            type="checkbox"
                                                            aria-label={`Select ${getItemName(item)}`}
                                                            checked={isSelected}
                                                            disabled={isPastDate || saving}
                                                            onChange={() => toggleSelectItem(menuId)}
                                                            className="h-4 w-4 accent-[#081126] disabled:cursor-not-allowed disabled:opacity-50"
                                                        />
                                                    </td>

                                                    <td className="px-4 py-3 font-semibold text-slate-900">
                                                        <span>{getItemName(item)}</span>
                                                        <span className="ml-2 font-mono text-xs font-normal text-slate-400">
                                                            #{menuId}
                                                        </span>
                                                    </td>

                                                    <td className="px-4 py-3 text-xs">
                                                        {todayInv ? (
                                                            <span className="rounded-md bg-emerald-50 px-2 py-1 font-semibold text-emerald-700">
                                                                Current date ({getInitialQuantity(todayInv)})
                                                            </span>
                                                        ) : isPastDate ? (
                                                            <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-500">
                                                                Locked (past date)
                                                            </span>
                                                        ) : recent ? (
                                                            <span className="rounded-md bg-amber-50 px-2 py-1 font-semibold text-amber-800">
                                                                Latest: {recent.initialQuantity} ({formatDate(recent.date)})
                                                            </span>
                                                        ) : (
                                                            <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-500">
                                                                Default (no prior record)
                                                            </span>
                                                        )}
                                                    </td>

                                                    <td className="px-4 py-3">
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="1"
                                                            disabled={isPastDate || saving}
                                                            aria-label={`Quantity for ${getItemName(item)}`}
                                                            value={todayInv || !isPastDate ? qtyValue : ''}
                                                            placeholder={isPastDate ? '—' : undefined}
                                                            onChange={(event) =>
                                                                handleBulkQuantityChange(menuId, event.target.value)
                                                            }
                                                            className="w-28 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-900 outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                                                        />
                                                    </td>

                                                    <td className="px-4 py-3 text-xs">
                                                        {todayInv ? (
                                                            <span className="font-semibold text-slate-700">
                                                                Set · Remaining: {getRemainingQuantity(todayInv)}
                                                            </span>
                                                        ) : (
                                                            <span className="text-slate-400">
                                                                Not set for {formatDate(selectedDate)}
                                                            </span>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </form>
                </section>
            )}

            {/* Food Inventory List (Cả Manager và Kitchen đều xem được) */}
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
                    <div>
                        <h2 className="font-bold text-slate-900">
                            Food Inventory List
                        </h2>
                        <p className="mt-1 text-xs text-slate-500">
                            Total: {inventories.length} · Date{' '}
                            {formatDate(selectedDate)}
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={loadInventories}
                        disabled={loading}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                    >
                        {loading ? 'Loading...' : '↻ Refresh'}
                    </button>
                </div>

                <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center">
                    <input
                        type="search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Search by item name or inventory ID..."
                        className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-100 sm:max-w-sm"
                    />

                    <span className="text-xs text-slate-500">
                        Showing {filteredInventories.length} / {inventories.length} items
                    </span>
                </div>

                {loading ? (
                    <div className="p-10 text-center text-sm text-slate-500">
                        Loading data from API...
                    </div>
                ) : filteredInventories.length === 0 ? (
                    <div className="p-10 text-center">
                        <div className="text-3xl text-slate-300">▤</div>
                        <p className="mt-3 text-sm font-bold text-slate-700">
                            {inventories.length === 0
                                ? 'No inventory data available'
                                : 'No items found'}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                            {inventories.length === 0
                                ? isPastDate || !canEdit
                                    ? 'No food quantities were recorded on this date.'
                                    : 'Select items and save quantities using the menu table above.'
                                : 'Try a different search keyword.'}
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[760px] text-left text-sm">
                            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                                <tr>
                                    <th className="px-5 py-3">ID</th>
                                    <th className="px-5 py-3">Item Name</th>
                                    <th className="px-5 py-3">Date</th>
                                    <th className="px-5 py-3">Initial</th>
                                    <th className="px-5 py-3">Remaining</th>
                                    <th className="px-5 py-3">Status</th>
                                    {canEdit && <th className="px-5 py-3 text-right">Actions</th>}
                                </tr>
                            </thead>

                            <tbody className="divide-y divide-slate-100">
                                {filteredInventories.map((item) => {
                                    const id = getInventoryId(item);
                                    const initial = getInitialQuantity(item);
                                    const remaining = getRemainingQuantity(item);
                                    const isEditing = canEdit && !isPastDate && editingId === id;
                                    const lowStock =
                                        initial > 0 && remaining / initial <= 0.2;

                                    return (
                                        <tr
                                            key={id}
                                            className="transition hover:bg-slate-50/70"
                                        >
                                            <td className="px-5 py-4 font-mono text-slate-500">
                                                #{id}
                                            </td>

                                            <td className="px-5 py-4 font-semibold text-slate-900">
                                                {getItemName(item)}
                                            </td>

                                            <td className="whitespace-nowrap px-5 py-4 text-slate-500">
                                                {formatDate(item.date ?? item.Date)}
                                            </td>

                                            <td className="px-5 py-4">
                                                {isEditing ? (
                                                    <input
                                                        aria-label="Initial Quantity"
                                                        type="number"
                                                        min="0"
                                                        step="1"
                                                        value={editForm.initialQuantity}
                                                        onChange={(event) =>
                                                            setEditForm({
                                                                ...editForm,
                                                                initialQuantity: event.target.value,
                                                            })
                                                        }
                                                        className="w-20 rounded-lg border border-slate-300 px-2 py-2 outline-none focus:border-amber-600"
                                                    />
                                                ) : (
                                                    <span className="font-bold text-slate-800">
                                                        {initial}
                                                    </span>
                                                )}
                                            </td>

                                            <td className="px-5 py-4">
                                                <span className={`font-bold ${lowStock ? 'text-rose-600' : 'text-emerald-700'}`}>
                                                    {remaining}
                                                </span>
                                                {isEditing && (
                                                    <p className="mt-1 text-xs text-slate-500">
                                                        Remaining stock is recalculated automatically.
                                                    </p>
                                                )}
                                            </td>

                                            <td className="px-5 py-4">
                                                {isEditing ? (
                                                    <span className="rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-700">
                                                        Editing
                                                    </span>
                                                ) : initial === 0 ? (
                                                    <span className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-slate-600">
                                                        Not Set
                                                    </span>
                                                ) : remaining === 0 ? (
                                                    <span className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700">
                                                        Out of Stock
                                                    </span>
                                                ) : lowStock ? (
                                                    <span className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800">
                                                        Low Stock
                                                    </span>
                                                ) : (
                                                    <span className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-700">
                                                        In Stock
                                                    </span>
                                                )}
                                            </td>

                                            {canEdit && (
                                                <td className="px-5 py-4">
                                                    <div className="flex justify-end gap-2">
                                                        {isPastDate ? (
                                                            <span className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-400">
                                                                Locked
                                                            </span>
                                                        ) : isEditing ? (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    disabled={saving}
                                                                    onClick={() => handleUpdate(id)}
                                                                    className="rounded-lg border border-emerald-300 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                                                                >
                                                                    {saving ? 'Saving...' : 'Save'}
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    disabled={saving}
                                                                    onClick={() => setEditingId(null)}
                                                                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                                                                >
                                                                    Cancel
                                                                </button>
                                                            </>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                disabled={saving}
                                                                onClick={() => handleEdit(item)}
                                                                className="rounded-lg border border-amber-300 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                                                            >
                                                                Edit
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            )}
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
        </div>
    );
}