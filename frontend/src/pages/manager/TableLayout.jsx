import { useState, useMemo, useEffect, useRef } from 'react';
import { STATUS_STYLES } from '../../data/tableStatusStyles';
import { useAuth } from '../../context/AuthContext';
import { getAreas, createArea, updateArea, deleteArea } from '../../api/areaApi';
import { getTables, createTable, updateTable, deleteTable } from '../../api/tableApi';
import IconGlyph from '../../components/common/IconGlyph';

/* ─── Khớp đúng CHECK constraint của dbo.Tables trong SQL Server ─── */
const DB_TABLE_STATUSES = ['Available', 'Occupied', 'Reserved', 'Merged'];

const FALLBACK_STATUS_STYLES = {
    Available: { bg: 'bg-emerald-500', light: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200' },
    Occupied: { bg: 'bg-rose-500', light: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-200' },
    Reserved: { bg: 'bg-amber-500', light: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200' },
    Merged: { bg: 'bg-violet-500', light: 'bg-violet-50', text: 'text-violet-700', border: 'border-violet-200' },
};

const getStatusStyle = (status) =>
    STATUS_STYLES?.[status] || FALLBACK_STATUS_STYLES[status] || FALLBACK_STATUS_STYLES.Available;

/* ─── Refined Status Badge ─── */
function StatusBadge({ status, small = false }) {
    const s = getStatusStyle(status);
    return (
        <span
            className={`inline-flex items-center gap-1.5 font-semibold rounded-md border
                ${small ? 'text-[9px] px-1.5 py-0.5' : 'text-[10px] px-2 py-0.5'}
                ${s.light} ${s.text} ${s.border}`}
        >
            <span className={`w-1.5 h-1.5 rounded-full ${s.bg}`} />
            {status}
        </span>
    );
}

/* ─── Elegant Table on Floor Plan ─── */
function FloorTable({ table, posX, posY, isSelected, onSelect, onRightClick }) {
    const s = getStatusStyle(table.status);
    const seats = Number(table.seats) || 4;
    const isLarge = seats >= 6;

    // Generate chair positions around table
    const chairs = [];
    for (let i = 0; i < seats; i++) {
        const angle = (360 / seats) * i - 90;
        const rad = (angle * Math.PI) / 180;
        const dist = isLarge ? 38 : 32;
        chairs.push({
            x: Math.cos(rad) * dist,
            y: Math.sin(rad) * dist,
        });
    }

    return (
        <div
            className="absolute cursor-pointer group"
            style={{
                left: `${posX}%`,
                top: `${posY}px`,
                transform: 'translate(-50%, -50%)',
            }}
            onClick={() => onSelect(table)}
            onContextMenu={(e) => {
                e.preventDefault();
                onRightClick(table);
            }}
        >
            {/* Chairs around table */}
            {chairs.map((c, i) => (
                <div
                    key={i}
                    className={`absolute w-3 h-3 rounded-sm border transition-colors duration-300 ${s.light} ${s.border}`}
                    style={{
                        left: `calc(50% + ${c.x}px - 6px)`,
                        top: `calc(50% + ${c.y}px - 6px)`,
                        borderRadius: '3px',
                    }}
                />
            ))}

            {/* Table body */}
            <div
                className={`
                    relative z-10 flex flex-col items-center justify-center
                    transition-all duration-300 border-2 shadow-md
                    ${isLarge ? 'w-16 h-12 rounded-xl' : 'w-14 h-14 rounded-full'}
                    ${isSelected
                        ? 'ring-[3px] ring-offset-2 ring-[#DCC8A8] shadow-lg scale-110 z-30'
                        : 'group-hover:scale-105 group-hover:shadow-lg'}
                    ${s.light} ${s.border} ${s.text}
                `}
            >
                <span className="text-[11px] font-bold leading-none">{table.name}</span>
                <span className="text-[8px] font-medium opacity-70 mt-0.5">{seats}p</span>
            </div>

            {/* Hover tooltip */}
            <div className="absolute left-1/2 -translate-x-1/2 -bottom-5 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-40">
                <span className="text-[9px] font-medium bg-slate-800 text-white px-2 py-0.5 rounded shadow-lg">
                    {table.status}
                </span>
            </div>
        </div>
    );
}

/* ─── Main Component ─── */
export default function TableLayout() {
    const { currentUser } = useAuth();
    const isManager = currentUser?.role === 'Manager' || currentUser?.role === 'Owner';
    const isStaff = currentUser?.role === 'Staff' || isManager;

    const [areas, setAreas] = useState([]);
    const [tables, setTables] = useState([]);
    const [selectedAreaId, setSelectedAreaId] = useState('');
    const [selectedTable, setSelectedTable] = useState(null);
    const [viewMode, setViewMode] = useState('floorplan');
    const [listTab, setListTab] = useState('tables'); // 'tables' | 'areas'
    const [isLoading, setIsLoading] = useState(true);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const [toast, setToast] = useState(null);
    const toastTimerRef = useRef(null);
    const showToast = (msg, type = 'info') => {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        setToast({ msg, type });
        toastTimerRef.current = setTimeout(() => setToast(null), 3000);
    };

    useEffect(() => {
        return () => {
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        };
    }, []);

    // Modals
    const [areaModal, setAreaModal] = useState(null);
    const [tableModal, setTableModal] = useState(null);
    const [statusModal, setStatusModal] = useState(null);
    const [confirmModal, setConfirmModal] = useState(null);

    // Forms
    const [areaForm, setAreaForm] = useState({ name: '', description: '' });
    const [tableForm, setTableForm] = useState({ name: '', seats: 4, areaId: '', status: 'Available' });

    const currentArea = useMemo(
        () => areas.find(a => a.id === selectedAreaId),
        [areas, selectedAreaId]
    );

    const areaTableMap = useMemo(() => {
        const m = {};
        areas.forEach(a => {
            m[a.id] = tables.filter(t => t.areaId === a.id);
        });
        return m;
    }, [areas, tables]);

    const floorTables = areaTableMap[selectedAreaId] || [];

    // Tính chiều cao canvas động theo số hàng bàn (5 bàn / hàng)
    const totalRows = Math.max(1, Math.ceil(floorTables.length / 5));
    const canvasMinHeight = Math.max(480, 90 + totalRows * 135 + 40);

    const stats = useMemo(() => {
        const t = floorTables;
        return {
            total: t.length,
            available: t.filter(x => x.status === 'Available').length,
            occupied: t.filter(x => x.status === 'Occupied').length,
            reserved: t.filter(x => x.status === 'Reserved').length,
            merged: t.filter(x => x.status === 'Merged').length,
        };
    }, [floorTables]);

    // ── Load Areas & Tables from API ──
    useEffect(() => {
        async function loadData() {
            setIsLoading(true);
            try {
                const [apiAreas, apiTables] = await Promise.all([getAreas(), getTables()]);

                if (Array.isArray(apiAreas)) {
                    const formattedAreas = apiAreas.map(a => ({
                        id: String(a.areaID || a.id),
                        name: a.areaName || a.name,
                        description: a.description || '',
                    }));
                    setAreas(formattedAreas);
                    if (formattedAreas.length > 0) {
                        setSelectedAreaId(prev =>
                            formattedAreas.some(a => a.id === prev) ? prev : formattedAreas[0].id
                        );
                    }
                }

                if (Array.isArray(apiTables)) {
                    const formattedTables = apiTables.map(t => ({
                        id: String(t.tableID || t.id),
                        areaId: String(t.areaID || t.areaId),
                        name: t.tableName || t.name,
                        seats: Number(t.capacity || t.seats || 4),
                        status: DB_TABLE_STATUSES.includes(t.status) ? t.status : 'Available',
                    }));
                    setTables(formattedTables);
                }
            } catch (err) {
                console.error('Error loading floor data:', err);
                showToast(`Failed to load data: ${err.message}`, 'error');
            } finally {
                setIsLoading(false);
            }
        }
        loadData();
    }, []);

    // ── Area Handlers ──
    const handleCreateArea = async (e) => {
        e.preventDefault();
        if (isSubmitting) return;

        const trimmedName = areaForm.name.trim();
        if (!trimmedName) {
            showToast('Area name cannot be empty', 'error');
            return;
        }

        setIsSubmitting(true);
        try {
            const created = await createArea({
                name: trimmedName,
                description: areaForm.description.trim(),
            });
            const newArea = {
                id: String(created.areaID || created.id || `area-${Date.now()}`),
                name: created.areaName || created.name || trimmedName,
                description: created.description ?? areaForm.description.trim(),
            };
            setAreas(prev => [...prev, newArea]);
            setSelectedAreaId(newArea.id);
            setSelectedTable(null);
            setAreaModal(null);
            showToast(`Area "${newArea.name}" created`);
        } catch (err) {
            console.error('Error creating area:', err);
            showToast(`Database error: ${err.message}`, 'error');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleUpdateArea = async (e) => {
        e.preventDefault();
        if (isSubmitting || !areaModal) return;

        const trimmedName = areaModal.name.trim();
        if (!trimmedName) {
            showToast('Area name cannot be empty', 'error');
            return;
        }

        setIsSubmitting(true);
        try {
            const trimmedDesc = (areaModal.description || '').trim();
            await updateArea(areaModal.id, {
                name: trimmedName,
                description: trimmedDesc,
            });
            setAreas(prev =>
                prev.map(a =>
                    a.id === areaModal.id
                        ? { ...a, name: trimmedName, description: trimmedDesc }
                        : a
                )
            );
            setAreaModal(null);
            showToast('Area updated successfully');
        } catch (err) {
            console.error('Error updating area:', err);
            showToast(`Error: ${err.message}`, 'error');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleDeleteArea = (id, name) => {
        setConfirmModal({
            title: 'Delete Area',
            message: `Are you sure you want to delete area "${name}"? If there are active tables linked to this area, it will be soft-deleted.`,
            actionText: 'Delete Area',
            onConfirm: async () => {
                if (isSubmitting) return;
                setIsSubmitting(true);
                try {
                    const res = await deleteArea(id);
                    const remainingAreas = areas.filter(a => a.id !== String(id));
                    setAreas(remainingAreas);

                    if (!res?.softDeleted) {
                        setTables(prev => prev.filter(t => t.areaId !== String(id)));
                    }
                    if (selectedAreaId === String(id)) {
                        setSelectedAreaId(remainingAreas[0]?.id || '');
                        setSelectedTable(null);
                    }
                    setConfirmModal(null);
                    showToast(res?.message || `Area "${name}" deleted`, res?.softDeleted ? 'info' : 'error');
                } catch (err) {
                    console.error('Error deleting area:', err);
                    showToast(`Error: ${err.message}`, 'error');
                } finally {
                    setIsSubmitting(false);
                }
            },
        });
    };

    // ── Table Handlers ──
    const handleCreateTable = async (e) => {
        e.preventDefault();
        if (isSubmitting) return;

        const targetAreaId = tableForm.areaId || selectedAreaId;
        if (!targetAreaId) {
            showToast('Please create or select an area first', 'error');
            return;
        }

        const trimmedName = tableForm.name.trim();
        if (!trimmedName) {
            showToast('Table name cannot be empty', 'error');
            return;
        }

        const parsedSeats = Math.max(1, parseInt(tableForm.seats, 10) || 4);

        setIsSubmitting(true);
        try {
            const created = await createTable({
                areaId: targetAreaId,
                name: trimmedName,
                seats: parsedSeats,
                status: 'Available',
            });
            const newTable = {
                id: String(created.tableID || created.id || `T-${Date.now()}`),
                areaId: String(created.areaID || created.areaId || targetAreaId),
                name: created.tableName || created.name || trimmedName,
                seats: Number(created.capacity || created.seats || parsedSeats),
                status: DB_TABLE_STATUSES.includes(created.status) ? created.status : 'Available',
            };
            setTables(prev => [...prev, newTable]);
            setSelectedAreaId(newTable.areaId);
            setTableModal(null);
            showToast(`Table "${newTable.name}" created (Available)`);
        } catch (err) {
            console.error('Error creating table:', err);
            showToast(`Database error: ${err.message}`, 'error');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleUpdateTable = async (e) => {
        e.preventDefault();
        if (isSubmitting || !tableModal) return;

        const trimmedName = tableModal.name.trim();
        if (!trimmedName) {
            showToast('Table name cannot be empty', 'error');
            return;
        }

        const parsedSeats = Math.max(1, parseInt(tableModal.seats, 10) || 4);
        const validStatus = DB_TABLE_STATUSES.includes(tableModal.status)
            ? tableModal.status
            : 'Available';

        setIsSubmitting(true);
        try {
            await updateTable(tableModal.id, {
                areaId: tableModal.areaId,
                name: trimmedName,
                seats: parsedSeats,
                status: validStatus,
            });
            setTables(prev =>
                prev.map(t =>
                    t.id === tableModal.id
                        ? {
                            ...t,
                            areaId: String(tableModal.areaId),
                            name: trimmedName,
                            seats: parsedSeats,
                            status: validStatus,
                        }
                        : t
                )
            );
            setTableModal(null);
            setSelectedTable(null);
            showToast('Table updated successfully');
        } catch (err) {
            console.error('Error updating table:', err);
            showToast(`Database error: ${err.message}`, 'error');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleDeleteTable = (t) => {
        setConfirmModal({
            title: 'Delete Table',
            message: `Are you sure you want to delete table "${t.name}"? (If the table has historical records, it will be soft-deleted).`,
            actionText: 'Delete Table',
            onConfirm: async () => {
                if (isSubmitting) return;
                setIsSubmitting(true);
                try {
                    const res = await deleteTable(t.id);
                    setTables(prev => prev.filter(x => x.id !== t.id));
                    if (selectedTable?.id === t.id) setSelectedTable(null);
                    setConfirmModal(null);
                    showToast(res?.message || `Table "${t.name}" deleted`, res?.softDeleted ? 'info' : 'error');
                } catch (err) {
                    console.error('Error deleting table:', err);
                    showToast(`Error: ${err.message}`, 'error');
                } finally {
                    setIsSubmitting(false);
                }
            },
        });
    };

    const handleSetStatus = async (tbl, newStatus) => {
        if (!tbl || isSubmitting) return;

        if (!DB_TABLE_STATUSES.includes(newStatus)) {
            showToast(`Invalid status "${newStatus}"`, 'error');
            return;
        }

        if (tbl.status === newStatus) {
            setStatusModal(null);
            return;
        }

        setIsSubmitting(true);
        try {
            await updateTable(tbl.id, {
                areaId: tbl.areaId,
                name: tbl.name,
                seats: Number(tbl.seats),
                status: newStatus,
            });

            setTables(prev =>
                prev.map(t => (t.id === tbl.id ? { ...t, status: newStatus } : t))
            );
            if (selectedTable?.id === tbl.id) {
                setSelectedTable(p => ({ ...p, status: newStatus }));
            }

            setStatusModal(null);
            showToast(`Status → ${newStatus}`);
        } catch (err) {
            console.error('Error updating status:', err);
            showToast(`Database error: ${err.message}`, 'error');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="max-w-[1400px] mx-auto px-4 py-6 space-y-5 font-sans">
            {/* Toast */}
            {toast && (
                <div
                    className={`fixed top-20 right-6 z-[100] px-5 py-3 rounded-xl shadow-xl text-xs font-semibold flex items-center gap-2 border animate-bounce
                    ${toast.type === 'error'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-[#081126] text-[#DCC8A8] border-[#DCC8A8]/30'}`}
                >
                    <IconGlyph glyph={toast.type === 'error' ? '⚠' : '✓'} size={15} /> {toast.msg}
                </div>
            )}

            {/* Header */}
            <div className="bg-[#081126] rounded-2xl p-6 border border-[#DCC8A8]/20 shadow-lg relative overflow-hidden">
                <div className="absolute -top-10 -right-10 w-60 h-60 bg-amber-400/5 rounded-full blur-3xl pointer-events-none" />
                <div className="relative z-10 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                    <div>
                        <p className="text-[10px] font-bold text-[#DCC8A8] tracking-[.2em] uppercase">
                            ✦ Lumière Restaurant ✦
                        </p>
                        <h1 className="text-2xl font-serif font-bold text-[#F5F2EA] mt-0.5">
                            Table & Floor Plan
                        </h1>
                        <p className="text-[11px] text-[#8995AD] mt-1">
                            Interactive layout with real-time status management
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <div className="flex bg-white/10 rounded-lg p-0.5 border border-white/10">
                            {['floorplan', 'list'].map(m => (
                                <button
                                    key={m}
                                    onClick={() => setViewMode(m)}
                                    className={`px-3 py-1.5 rounded-md text-[11px] font-semibold transition cursor-pointer
                                        ${viewMode === m
                                            ? 'bg-[#DCC8A8] text-[#081126] shadow'
                                            : 'text-slate-400 hover:text-white'}`}
                                >
                                    {m === 'floorplan' ? (
                                        <>
                                            <IconGlyph glyph="🗺️" size={14} /> Floor Plan
                                        </>
                                    ) : (
                                        <>
                                            <IconGlyph glyph="📋" size={14} /> List
                                        </>
                                    )}
                                </button>
                            ))}
                        </div>
                        {isManager && (
                            <>
                                <button
                                    onClick={() => {
                                        setAreaForm({ name: '', description: '' });
                                        setAreaModal('create');
                                    }}
                                    className="px-3 py-1.5 bg-white/10 hover:bg-white/15 border border-white/15 text-[#DCC8A8] text-[11px] font-semibold rounded-lg transition cursor-pointer"
                                >
                                    + Area
                                </button>
                                <button
                                    onClick={() => {
                                        setTableForm({
                                            name: '',
                                            seats: 4,
                                            areaId: selectedAreaId || areas[0]?.id || '',
                                            status: 'Available',
                                        });
                                        setTableModal('create');
                                    }}
                                    disabled={areas.length === 0}
                                    className="px-3.5 py-1.5 bg-[#DCC8A8] text-[#081126] text-[11px] font-bold rounded-lg shadow hover:brightness-110 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                    + Table
                                </button>
                            </>
                        )}
                    </div>
                </div>

                {/* Stats row (khớp 4 trạng thái trong dbo.Tables) */}
                <div className="relative z-10 mt-5 flex flex-wrap gap-2">
                    {[
                        { l: 'Total', v: stats.total, c: 'text-white/90' },
                        { l: 'Available', v: stats.available, c: 'text-emerald-400' },
                        { l: 'Occupied', v: stats.occupied, c: 'text-rose-400' },
                        { l: 'Reserved', v: stats.reserved, c: 'text-amber-400' },
                        { l: 'Merged', v: stats.merged, c: 'text-violet-400' },
                    ].map(s => (
                        <div
                            key={s.l}
                            className="bg-white/5 border border-white/10 rounded-lg px-3.5 py-2 min-w-[80px]"
                        >
                            <span className={`text-lg font-bold block leading-none ${s.c}`}>{s.v}</span>
                            <span className="text-[9px] text-slate-500 uppercase font-semibold tracking-wide">
                                {s.l}
                            </span>
                        </div>
                    ))}
                </div>
            </div>

            {/* Area Tabs */}
            <div className="flex gap-2 overflow-x-auto pb-0.5">
                {areas.map(area => (
                    <button
                        key={area.id}
                        onClick={() => {
                            setSelectedAreaId(area.id);
                            setSelectedTable(null);
                        }}
                        className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border text-left whitespace-nowrap transition cursor-pointer group
                            ${selectedAreaId === area.id
                                ? 'bg-[#081126] text-[#F5F2EA] border-[#DCC8A8]/40 shadow-md'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'}`}
                    >
                        <IconGlyph glyph="🏛️" size={18} />
                        <div>
                            <div className="text-xs font-bold">{area.name}</div>
                            <div
                                className={`text-[10px] ${selectedAreaId === area.id ? 'text-[#DCC8A8]/60' : 'text-slate-400'}`}
                            >
                                {areaTableMap[area.id]?.length || 0} tables
                            </div>
                        </div>
                        {isManager && (
                            <div className="flex gap-0.5 ml-1 opacity-0 group-hover:opacity-100 transition-opacity text-[10px]">
                                <span
                                    onClick={e => {
                                        e.stopPropagation();
                                        setAreaModal({ ...area });
                                    }}
                                    className="hover:bg-white/20 p-1 rounded cursor-pointer"
                                >
                                    <IconGlyph glyph="✏️" size={14} />
                                </span>
                                <span
                                    onClick={e => {
                                        e.stopPropagation();
                                        handleDeleteArea(area.id, area.name);
                                    }}
                                    className="hover:bg-rose-100 p-1 rounded cursor-pointer"
                                >
                                    <IconGlyph glyph="🗑" size={14} />
                                </span>
                            </div>
                        )}
                    </button>
                ))}
            </div>

            {/* ═══ FLOOR PLAN ═══ */}
            {viewMode === 'floorplan' && (
                <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5">
                    {/* Canvas */}
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                        {/* Header bar */}
                        <div className="px-4 py-3 border-b border-slate-100 flex justify-between items-center">
                            <div className="flex items-center gap-2">
                                <IconGlyph glyph="🏛️" size={18} />
                                <div>
                                    <h2 className="text-sm font-bold text-slate-800">
                                        {currentArea?.name || 'No Area Selected'}
                                    </h2>
                                    <p className="text-[10px] text-slate-400">
                                        {currentArea?.description || 'No description'}
                                    </p>
                                </div>
                            </div>
                            <div className="text-[10px] text-slate-400 hidden sm:block">
                                Click table to select · Right-click for quick status
                            </div>
                        </div>

                        {/* Legend */}
                        <div className="px-4 py-2 border-b border-slate-50 flex flex-wrap gap-3">
                            {DB_TABLE_STATUSES.map(status => {
                                const s = getStatusStyle(status);
                                return (
                                    <div key={status} className="flex items-center gap-1 text-[9px] font-medium text-slate-500">
                                        <span className={`w-2 h-2 rounded-full ${s.bg}`} />
                                        {status}
                                    </div>
                                );
                            })}
                        </div>

                        {/* Canvas area */}
                        <div
                            className="relative bg-gradient-to-br from-slate-50 via-white to-slate-50"
                            style={{ minHeight: `${canvasMinHeight}px` }}
                        >
                            {/* Subtle dot grid */}
                            <div
                                className="absolute inset-0"
                                style={{
                                    backgroundImage: 'radial-gradient(circle, #cbd5e1 0.6px, transparent 0.6px)',
                                    backgroundSize: '24px 24px',
                                    opacity: 0.4,
                                }}
                            />

                            {/* Entrance label */}
                            <div className="absolute top-2.5 left-1/2 -translate-x-1/2 text-[8px] font-semibold text-slate-300 tracking-[.15em] uppercase pointer-events-none select-none">
                                ▼ Entrance
                            </div>

                            {/* Tables */}
                            {!isLoading &&
                                floorTables.map((t, idx) => {
                                    const col = idx % 5;
                                    const row = Math.floor(idx / 5);
                                    const posX = 12 + col * 19;
                                    const posY = 90 + row * 135;

                                    return (
                                        <FloorTable
                                            key={t.id}
                                            table={t}
                                            posX={posX}
                                            posY={posY}
                                            isSelected={selectedTable?.id === t.id}
                                            onSelect={setSelectedTable}
                                            onRightClick={tbl => {
                                                setSelectedTable(tbl);
                                                setStatusModal(tbl);
                                            }}
                                        />
                                    );
                                })}

                            {isLoading && (
                                <div className="absolute inset-0 flex items-center justify-center text-slate-400 text-xs font-medium">
                                    Loading floor plan...
                                </div>
                            )}

                            {!isLoading && floorTables.length === 0 && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-300">
                                    <IconGlyph glyph="🪑" size={36} className="mb-2" />
                                    <p className="text-sm font-medium">
                                        {currentArea ? 'No tables in this area' : 'No areas available'}
                                    </p>
                                    {isManager && currentArea && (
                                        <button
                                            onClick={() => {
                                                setTableForm({
                                                    name: '',
                                                    seats: 4,
                                                    areaId: selectedAreaId,
                                                    status: 'Available',
                                                });
                                                setTableModal('create');
                                            }}
                                            className="mt-3 text-xs font-semibold px-4 py-2 bg-[#081126] text-[#DCC8A8] rounded-lg cursor-pointer"
                                        >
                                            + Add First Table
                                        </button>
                                    )}
                                </div>
                            )}

                            {/* Kitchen label */}
                            <div className="absolute bottom-2.5 right-4 text-[8px] font-semibold text-slate-300 tracking-[.15em] uppercase pointer-events-none select-none">
                                Kitchen & Bar ▸
                            </div>
                        </div>
                    </div>

                    {/* Sidebar */}
                    <div className="space-y-4">
                        {selectedTable ? (
                            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                                <div
                                    className={`px-4 py-4 border-b ${getStatusStyle(selectedTable.status).light}`}
                                >
                                    <div className="flex justify-between items-start">
                                        <div>
                                            <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">
                                                Selected Table
                                            </p>
                                            <h3 className="text-xl font-serif font-bold text-slate-900 mt-0.5">
                                                {selectedTable.name}
                                            </h3>
                                            <div className="flex items-center gap-1.5 mt-1.5">
                                                <StatusBadge status={selectedTable.status} />
                                                <span className="text-[10px] font-medium text-slate-500">
                                                    {selectedTable.seats} seats
                                                </span>
                                            </div>
                                        </div>
                                        <button
                                            onClick={() => setSelectedTable(null)}
                                            className="w-6 h-6 rounded-full bg-slate-200/70 text-slate-500 flex items-center justify-center text-xs cursor-pointer hover:bg-slate-300"
                                        >
                                            ✕
                                        </button>
                                    </div>
                                </div>

                                <div className="p-4 space-y-3">
                                    <div className="bg-slate-50 rounded-lg p-3 border border-slate-100">
                                        <p className="text-[9px] font-bold text-slate-400 uppercase">Area</p>
                                        <p className="text-xs font-semibold text-slate-800 mt-0.5">
                                            {areas.find(a => a.id === selectedTable.areaId)?.name || '—'}
                                        </p>
                                    </div>

                                    <div className="space-y-1.5 pt-1">
                                        {isStaff && (
                                            <button
                                                onClick={() => setStatusModal(selectedTable)}
                                                className="w-full py-2 bg-[#081126] text-[#DCC8A8] text-[11px] font-semibold rounded-lg hover:bg-slate-800 cursor-pointer transition"
                                            >
                                                <IconGlyph glyph="⚡" size={14} /> Update Status
                                            </button>
                                        )}
                                        {isManager && (
                                            <div className="grid grid-cols-2 gap-1.5 pt-1">
                                                <button
                                                    onClick={() => setTableModal({ ...selectedTable })}
                                                    className="py-1.5 bg-slate-50 border border-slate-200 text-slate-700 text-[10px] font-semibold rounded-lg cursor-pointer hover:bg-slate-100 transition"
                                                >
                                                    <IconGlyph glyph="✏" size={14} /> Edit
                                                </button>
                                                <button
                                                    onClick={() => handleDeleteTable(selectedTable)}
                                                    className="py-1.5 bg-rose-50 border border-rose-200 text-rose-600 text-[10px] font-semibold rounded-lg cursor-pointer hover:bg-rose-100 transition"
                                                >
                                                    <IconGlyph glyph="🗑" size={14} /> Delete
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="bg-slate-50 rounded-2xl border border-dashed border-slate-200 p-6 text-center">
                                <IconGlyph glyph="🖱️" size={30} className="mb-2 opacity-40" />
                                <p className="text-xs font-medium text-slate-500">
                                    Select a table on the floor plan
                                </p>
                                <p className="text-[10px] text-slate-400 mt-0.5">
                                    to view details and take actions
                                </p>
                            </div>
                        )}

                        {/* Table list in sidebar */}
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                            <div className="px-4 py-2.5 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                                <h4 className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">
                                    Tables Overview
                                </h4>
                                <span className="text-[10px] text-slate-400">{floorTables.length}</span>
                            </div>
                            <div className="divide-y divide-slate-50 max-h-64 overflow-y-auto">
                                {floorTables.map(t => (
                                    <div
                                        key={t.id}
                                        onClick={() => setSelectedTable(t)}
                                        className={`px-4 py-2 flex items-center justify-between cursor-pointer transition hover:bg-slate-50
                                            ${selectedTable?.id === t.id ? 'bg-amber-50/50' : ''}`}
                                    >
                                        <div className="flex items-center gap-2">
                                            <div
                                                className={`w-6 h-6 rounded-md flex items-center justify-center text-white text-[9px] font-bold ${getStatusStyle(t.status).bg}`}
                                            >
                                                {t.name.slice(-2)}
                                            </div>
                                            <div>
                                                <span className="text-[11px] font-semibold text-slate-800 block leading-tight">
                                                    {t.name}
                                                </span>
                                                <span className="text-[9px] text-slate-400">
                                                    {t.seats} seats
                                                </span>
                                            </div>
                                        </div>
                                        <StatusBadge status={t.status} small />
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ═══ LIST VIEW ═══ */}
            {viewMode === 'list' && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                        <div className="flex items-center gap-2">
                            <button
                                onClick={() => setListTab('tables')}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer
                                    ${listTab === 'tables'
                                        ? 'bg-[#081126] text-[#DCC8A8] shadow'
                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                            >
                                🪑 Tables List ({floorTables.length})
                            </button>
                            <button
                                onClick={() => setListTab('areas')}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer
                                    ${listTab === 'areas'
                                        ? 'bg-[#081126] text-[#DCC8A8] shadow'
                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                            >
                                🏛️ Areas List ({areas.length})
                            </button>
                        </div>
                        <span className="text-[11px] text-slate-400 font-medium">
                            {listTab === 'tables'
                                ? `Showing tables in "${currentArea?.name || '—'}"`
                                : 'All Dining Areas Overview'}
                        </span>
                    </div>

                    {listTab === 'tables' ? (
                        <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                                <thead>
                                    <tr className="border-b border-slate-100 bg-slate-50/30">
                                        {['Table', 'Seats', 'Status', 'Actions'].map(h => (
                                            <th
                                                key={h}
                                                className="px-4 py-2.5 text-left text-[9px] font-bold uppercase tracking-wider text-slate-400"
                                            >
                                                {h}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50">
                                    {floorTables.map(t => (
                                        <tr key={t.id} className="hover:bg-slate-50/60 transition">
                                            <td className="px-4 py-2.5 font-bold text-slate-800 font-mono">
                                                {t.name}
                                            </td>
                                            <td className="px-4 py-2.5 text-slate-600">{t.seats}</td>
                                            <td className="px-4 py-2.5">
                                                <StatusBadge status={t.status} small />
                                            </td>
                                            <td className="px-4 py-2.5">
                                                <div className="flex gap-1">
                                                    {isStaff && (
                                                        <button
                                                            onClick={() => {
                                                                setSelectedTable(t);
                                                                setStatusModal(t);
                                                            }}
                                                            className="px-2 py-1 bg-[#081126] text-[#DCC8A8] rounded text-[10px] font-semibold cursor-pointer hover:bg-slate-800"
                                                        >
                                                            Status
                                                        </button>
                                                    )}
                                                    {isManager && (
                                                        <>
                                                            <button
                                                                onClick={() => {
                                                                    setSelectedTable(t);
                                                                    setTableModal({ ...t });
                                                                }}
                                                                className="px-2 py-1 bg-slate-100 text-slate-700 border border-slate-200 rounded text-[10px] font-semibold cursor-pointer hover:bg-slate-200"
                                                            >
                                                                Edit
                                                            </button>
                                                            <button
                                                                onClick={() => handleDeleteTable(t)}
                                                                className="px-2 py-1 bg-rose-50 text-rose-600 border border-rose-200 rounded text-[10px] font-semibold cursor-pointer hover:bg-rose-100"
                                                            >
                                                                Del
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                    {floorTables.length === 0 && (
                                        <tr>
                                            <td colSpan={4} className="text-center py-8 text-slate-400 text-xs">
                                                No tables in this area.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                                <thead>
                                    <tr className="border-b border-slate-100 bg-slate-50/30">
                                        {['Area Name', 'Description', 'Total Tables', 'Actions'].map(h => (
                                            <th
                                                key={h}
                                                className="px-4 py-2.5 text-left text-[9px] font-bold uppercase tracking-wider text-slate-400"
                                            >
                                                {h}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50">
                                    {areas.map(a => (
                                        <tr key={a.id} className="hover:bg-slate-50/60 transition">
                                            <td className="px-4 py-3 font-bold text-slate-800">
                                                <span className="mr-2 text-sm">🏛️</span>
                                                {a.name}
                                            </td>
                                            <td className="px-4 py-3 text-slate-500">
                                                {a.description || (
                                                    <span className="text-slate-300">No description</span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[10px]">
                                                    {(areaTableMap[a.id] || []).length} tables
                                                </span>
                                            </td>
                                            <td className="px-4 py-3">
                                                {isManager && (
                                                    <div className="flex gap-1">
                                                        <button
                                                            onClick={() => setAreaModal({ ...a })}
                                                            className="px-2.5 py-1 bg-slate-100 text-slate-700 border border-slate-200 rounded text-[10px] font-semibold cursor-pointer hover:bg-slate-200 transition"
                                                        >
                                                            ✏ Edit
                                                        </button>
                                                        <button
                                                            onClick={() => handleDeleteArea(a.id, a.name)}
                                                            className="px-2.5 py-1 bg-rose-50 text-rose-600 border border-rose-200 rounded text-[10px] font-semibold cursor-pointer hover:bg-rose-100 transition"
                                                        >
                                                            🗑 Delete
                                                        </button>
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}

            {/* ═══ MODALS ═══ */}
            {statusModal && (
                <ModalShell title={`Status: ${statusModal.name}`} onClose={() => setStatusModal(null)}>
                    <p className="text-[11px] text-slate-500 mb-3">
                        Select new status for <strong>{statusModal.name}</strong>:
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                        {DB_TABLE_STATUSES.map(status => {
                            const s = getStatusStyle(status);
                            return (
                                <button
                                    key={status}
                                    type="button"
                                    disabled={isSubmitting}
                                    onClick={() => handleSetStatus(statusModal, status)}
                                    className={`py-2.5 px-3 rounded-lg border text-[11px] font-semibold cursor-pointer flex items-center gap-2 transition disabled:opacity-50
                                        ${status === statusModal.status ? 'ring-2 ring-[#081126]' : 'hover:brightness-95'}
                                        ${s.light} ${s.text} ${s.border}`}
                                >
                                    <span className={`w-2 h-2 rounded-full ${s.bg}`} />
                                    {status}
                                </button>
                            );
                        })}
                    </div>
                </ModalShell>
            )}

            {areaModal && (
                <ModalShell
                    title={typeof areaModal === 'string' ? 'New Area' : `Edit: ${areaModal.name}`}
                    onClose={() => setAreaModal(null)}
                >
                    <form
                        onSubmit={typeof areaModal === 'string' ? handleCreateArea : handleUpdateArea}
                        className="space-y-3"
                    >
                        <InputField
                            label="Area Name"
                            required
                            value={typeof areaModal === 'string' ? areaForm.name : areaModal.name}
                            onChange={e =>
                                typeof areaModal === 'string'
                                    ? setAreaForm({ ...areaForm, name: e.target.value })
                                    : setAreaModal({ ...areaModal, name: e.target.value })
                            }
                        />
                        <InputField
                            label="Description"
                            value={typeof areaModal === 'string' ? areaForm.description : areaModal.description}
                            onChange={e =>
                                typeof areaModal === 'string'
                                    ? setAreaForm({ ...areaForm, description: e.target.value })
                                    : setAreaModal({ ...areaModal, description: e.target.value })
                            }
                        />
                        <button
                            type="submit"
                            disabled={isSubmitting}
                            className="w-full py-2 bg-[#081126] text-[#DCC8A8] text-[11px] font-semibold rounded-lg cursor-pointer hover:bg-slate-800 disabled:opacity-50"
                        >
                            {isSubmitting ? 'Saving...' : typeof areaModal === 'string' ? 'Create' : 'Save'}
                        </button>
                    </form>
                </ModalShell>
            )}

            {tableModal && (
                <ModalShell
                    title={typeof tableModal === 'string' ? 'New Table' : `Edit: ${tableModal.name}`}
                    onClose={() => setTableModal(null)}
                >
                    <form
                        onSubmit={typeof tableModal === 'string' ? handleCreateTable : handleUpdateTable}
                        className="space-y-3"
                    >
                        <div className="grid grid-cols-2 gap-2">
                            <InputField
                                label="Table Name"
                                required
                                value={typeof tableModal === 'string' ? tableForm.name : tableModal.name}
                                onChange={e =>
                                    typeof tableModal === 'string'
                                        ? setTableForm({ ...tableForm, name: e.target.value })
                                        : setTableModal({ ...tableModal, name: e.target.value })
                                }
                            />
                            <InputField
                                label="Seats"
                                type="number"
                                min="1"
                                max="20"
                                required
                                value={typeof tableModal === 'string' ? tableForm.seats : tableModal.seats}
                                onChange={e => {
                                    const val = e.target.value === '' ? '' : Number(e.target.value);
                                    if (typeof tableModal === 'string') {
                                        setTableForm({ ...tableForm, seats: val });
                                    } else {
                                        setTableModal({ ...tableModal, seats: val });
                                    }
                                }}
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                                Area
                            </label>
                            <select
                                value={typeof tableModal === 'string' ? tableForm.areaId : tableModal.areaId}
                                onChange={e =>
                                    typeof tableModal === 'string'
                                        ? setTableForm({ ...tableForm, areaId: e.target.value })
                                        : setTableModal({ ...tableModal, areaId: e.target.value })
                                }
                                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs cursor-pointer focus:ring-1 focus:ring-[#DCC8A8]"
                            >
                                {areas.map(a => (
                                    <option key={a.id} value={a.id}>
                                        🏛️ {a.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <button
                            type="submit"
                            disabled={isSubmitting}
                            className="w-full py-2 bg-[#081126] text-[#DCC8A8] text-[11px] font-semibold rounded-lg cursor-pointer hover:bg-slate-800 disabled:opacity-50"
                        >
                            {isSubmitting ? 'Saving...' : typeof tableModal === 'string' ? 'Create' : 'Save'}
                        </button>
                    </form>
                </ModalShell>
            )}

            {confirmModal && (
                <ModalShell title={confirmModal.title} onClose={() => setConfirmModal(null)}>
                    <div className="space-y-4 font-sans">
                        <div className="p-3 bg-rose-50 border border-rose-100 rounded-xl text-xs text-rose-800 leading-relaxed font-medium">
                            {confirmModal.message}
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => setConfirmModal(null)}
                                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg cursor-pointer transition disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={confirmModal.onConfirm}
                                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg shadow-md cursor-pointer transition disabled:opacity-50"
                            >
                                {isSubmitting ? 'Processing...' : confirmModal.actionText || 'Confirm'}
                            </button>
                        </div>
                    </div>
                </ModalShell>
            )}
        </div>
    );
}

/* ─── Reusable Components ─── */
function ModalShell({ title, children, onClose }) {
    return (
        <div
            className="fixed inset-0 z-[200] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={onClose}
        >
            <div
                className="bg-white rounded-2xl max-w-sm w-full shadow-2xl border border-slate-200 overflow-hidden"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex justify-between items-center px-5 py-3.5 border-b border-slate-100">
                    <h3 className="text-sm font-bold text-slate-800">{title}</h3>
                    <button
                        onClick={onClose}
                        className="w-6 h-6 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center text-[10px] cursor-pointer hover:bg-slate-200"
                    >
                        ✕
                    </button>
                </div>
                <div className="p-5">{children}</div>
            </div>
        </div>
    );
}

function InputField({ label, id, ...props }) {
    return (
        <div>
            {label && (
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                    {label}
                </label>
            )}
            <input
                id={id}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs focus:ring-1 focus:ring-[#DCC8A8] focus:outline-none transition"
                {...props}
            />
        </div>
    );
}