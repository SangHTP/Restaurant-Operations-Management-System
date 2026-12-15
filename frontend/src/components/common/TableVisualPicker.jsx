import { useEffect, useMemo, useState } from 'react';
import IconGlyph from './IconGlyph';
import { getAreas } from '../../api/areaApi';
import { getTables } from '../../api/tableApi';

export default function TableVisualPicker({
    selectedTableId,
    onSelectTable,
    guests = 1,
    bookedTableIds = [],
    selectedDateTime = null,
    allowUnassigned = false,
}) {
    const [areas, setAreas] = useState([]);
    const [tables, setTables] = useState([]);
    const [activeAreaId, setActiveAreaId] = useState('');
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        let active = true;
        setIsLoading(true);
        Promise.all([getAreas(), getTables()])
            .then(([apiAreas, apiTables]) => {
                if (!active) return;
                const mappedAreas = apiAreas.map((area, index) => ({
                    id: String(area.areaID ?? area.AreaID),
                    name: area.areaName ?? area.AreaName ?? 'Dining Area',
                    icon: ['🏛️', '🌿', '🍸', '👑'][index % 4],
                }));
                const mappedTables = apiTables
                    .filter(t => !(t.isDeleted ?? t.IsDeleted ?? false))
                    .map(table => ({
                        id: String(table.tableID ?? table.TableID),
                        areaId: String(table.areaID ?? table.AreaID),
                        name: table.tableName ?? table.TableName ?? `Table ${table.tableID ?? ''}`,
                        seats: Number(table.capacity ?? table.Capacity ?? 2),
                        rawStatus: String(table.status ?? table.Status ?? 'Available').toLowerCase(),
                        areaName: table.areaName ?? table.AreaName ?? '',
                    }));

                setAreas(mappedAreas);
                setTables(mappedTables);
                if (mappedAreas.length > 0) {
                    const selectedTbl = mappedTables.find(t => t.id === String(selectedTableId));
                    setActiveAreaId(selectedTbl ? selectedTbl.areaId : mappedAreas[0].id);
                }
                setError('');
            })
            .catch(err => {
                if (active) setError(err.message || 'Could not load floor map.');
            })
            .finally(() => {
                if (active) setIsLoading(false);
            });

        return () => { active = false; };
    }, []);

    useEffect(() => {
        if (!selectedTableId || tables.length === 0) return;
        const found = tables.find(t => t.id === String(selectedTableId));
        if (found) setActiveAreaId(found.areaId);
    }, [selectedTableId, tables]);

    const bookedSet = useMemo(
        () => new Set(bookedTableIds.map(id => String(id))),
        [bookedTableIds]
    );

    const areaTables = useMemo(
        () => tables.filter(t => t.areaId === activeAreaId),
        [tables, activeAreaId]
    );

    // Chỉ khóa bàn Occupied khi đặt gần hiện tại (<= 2 tiếng); đặt ngày mai thì chỉ check bookedTableIds
    const isNearPresent = !selectedDateTime ||
        Number.isNaN(new Date(selectedDateTime).getTime()) ||
        new Date(selectedDateTime).getTime() <= Date.now() + 2 * 60 * 60 * 1000;

    if (isLoading) {
        return (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                Loading interactive table map...
            </div>
        );
    }

    if (error) {
        return (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
                {error}
            </div>
        );
    }

    return (
        <div className="space-y-3">
            {/* Thanh chọn Khu vực + Nút bỏ chọn bàn (cho Nhân viên) */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                    {areas.map(area => {
                        const isActive = activeAreaId === area.id;
                        const availCount = tables.filter(t =>
                            t.areaId === area.id &&
                            t.seats >= Number(guests) &&
                            !(isNearPresent && t.rawStatus === 'occupied') &&
                            !bookedSet.has(t.id)
                        ).length;

                        return (
                            <button
                                key={area.id}
                                type="button"
                                onClick={() => setActiveAreaId(area.id)}
                                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold border transition cursor-pointer ${isActive
                                    ? 'bg-[#081126] text-[#DCC8A8] border-[#DCC8A8] shadow'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                    }`}
                            >
                                <IconGlyph glyph={area.icon} size={13} />
                                <span>{area.name}</span>
                                <span className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] ${isActive ? 'bg-[#DCC8A8]/20 text-[#DCC8A8]' : 'bg-slate-100 text-slate-500'
                                    }`}>
                                    {availCount}
                                </span>
                            </button>
                        );
                    })}
                </div>

                {allowUnassigned && (
                    <button
                        type="button"
                        onClick={() => onSelectTable(null)}
                        className={`rounded-xl px-3 py-1.5 text-[11px] font-bold border transition cursor-pointer ${!selectedTableId
                            ? 'bg-amber-100 text-amber-900 border-amber-400'
                            : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                            }`}
                    >
                        {!selectedTableId ? '✓ Unassigned' : 'Leave Unassigned'}
                    </button>
                )}
            </div>

            {/* Sơ đồ bàn trực quan */}
            <div className="rounded-2xl border border-[#DCC8A8]/30 bg-[#081126] p-4 shadow-inner">
                {/* Chú thích màu */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5 text-[10px] font-semibold text-slate-300">
                    <div className="flex flex-wrap items-center gap-3">
                        <span className="inline-flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-emerald-400" /> Available
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-[#DCC8A8]" /> Selected
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-rose-400" /> Occupied / Booked
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <span className="h-2 w-2 rounded-full bg-slate-500" /> Too small (&lt; {guests}p)
                        </span>
                    </div>
                    <span className="font-mono text-[9px] text-[#DCC8A8] uppercase tracking-wider">
                        Click a table to select
                    </span>
                </div>

                {areaTables.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                        No tables available in this dining area.
                    </div>
                ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-64 overflow-y-auto pr-1">
                        {areaTables.map(tbl => {
                            const isSelected = String(selectedTableId) === tbl.id;
                            const isOccupied = isNearPresent && tbl.rawStatus === 'occupied';
                            const isBookedAtTime = bookedSet.has(tbl.id);
                            const isTooSmall = tbl.seats < Number(guests || 1);
                            const isDisabled = isOccupied || isBookedAtTime || isTooSmall;

                            const chairCount = Math.min(Math.max(tbl.seats, 2), 8);
                            const isRound = tbl.seats >= 6;
                            const chairs = Array.from({ length: chairCount }, (_, idx) => {
                                const angle = ((360 / chairCount) * idx - 90) * Math.PI / 180;
                                return { x: Math.cos(angle) * 26, y: Math.sin(angle) * 22 };
                            });

                            let statusLabel = 'Available';
                            if (isSelected) statusLabel = 'Selected ✓';
                            else if (isBookedAtTime) statusLabel = 'Booked';
                            else if (isOccupied) statusLabel = 'Occupied';
                            else if (isTooSmall) statusLabel = `Max ${tbl.seats}p`;

                            return (
                                <button
                                    key={tbl.id}
                                    type="button"
                                    disabled={isDisabled}
                                    onClick={() => onSelectTable(isSelected && allowUnassigned ? null : tbl)}
                                    className={`group relative flex flex-col items-center rounded-xl border p-2.5 text-center transition-all ${isSelected
                                        ? 'border-[#DCC8A8] bg-[#132956] ring-2 ring-[#DCC8A8]/40 shadow-lg cursor-pointer'
                                        : isOccupied || isBookedAtTime
                                            ? 'border-rose-900/40 bg-slate-950/70 opacity-45 cursor-not-allowed'
                                            : isTooSmall
                                                ? 'border-slate-800 bg-slate-950/40 opacity-40 cursor-not-allowed'
                                                : 'border-white/10 bg-white/[0.04] hover:border-[#DCC8A8]/60 hover:bg-white/[0.09] cursor-pointer'
                                        }`}
                                >
                                    <div className="relative flex h-16 w-20 items-center justify-center">
                                        {chairs.map((c, idx) => (
                                            <span
                                                key={idx}
                                                className={`absolute h-2 w-2 rounded-[2px] ${isSelected
                                                    ? 'bg-[#DCC8A8]'
                                                    : isOccupied || isBookedAtTime
                                                        ? 'bg-rose-400/70'
                                                        : isTooSmall
                                                            ? 'bg-slate-500'
                                                            : 'bg-emerald-300'
                                                    }`}
                                                style={{
                                                    left: `calc(50% + ${c.x}px - 4px)`,
                                                    top: `calc(50% + ${c.y}px - 4px)`,
                                                }}
                                            />
                                        ))}
                                        <div className={`relative z-10 flex flex-col items-center justify-center border text-[10px] font-black ${isRound ? 'h-9 w-9 rounded-full' : 'h-8 w-10 rounded-lg'
                                            } ${isSelected
                                                ? 'border-[#DCC8A8] bg-[#DCC8A8] text-[#081126]'
                                                : isOccupied || isBookedAtTime
                                                    ? 'border-rose-500/60 bg-rose-950/80 text-rose-200'
                                                    : isTooSmall
                                                        ? 'border-slate-600 bg-slate-900 text-slate-400'
                                                        : 'border-emerald-400 bg-slate-900 text-emerald-200'
                                            }`}>
                                            <span>{tbl.seats}p</span>
                                        </div>
                                    </div>

                                    <span className="mt-1 w-full truncate text-[11px] font-bold text-[#F5F2EA]">
                                        {tbl.name}
                                    </span>
                                    <span className={`mt-1 rounded-md px-1.5 py-0.5 text-[9px] font-extrabold uppercase ${isSelected
                                        ? 'bg-[#DCC8A8] text-[#081126]'
                                        : isOccupied || isBookedAtTime
                                            ? 'bg-rose-950/80 text-rose-300'
                                            : isTooSmall
                                                ? 'bg-slate-800 text-slate-400'
                                                : 'bg-emerald-950/70 text-emerald-300'
                                        }`}>
                                        {statusLabel}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}