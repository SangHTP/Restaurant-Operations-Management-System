import { useCallback, useEffect, useMemo, useState } from 'react';
import IconGlyph from '../../components/common/IconGlyph';
import { employeeApi } from '../../api/employeeApi';
import { useConfirm } from '../../context/ConfirmContext';
import { useAuth } from '../../context/AuthContext';

const DAY_FORMATTER = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
const DATE_FORMATTER = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

function toLocalDateString(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function mondayOf(date) {
    const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    return monday;
}

function shiftDate(date, days) {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
}

function assignmentKey(shiftId, workDate) {
    return `${shiftId}-${workDate}`;
}

function formatTime(value) {
    return String(value ?? '').slice(0, 5);
}

function makeScheduleCells(assignments) {
    return assignments.reduce((cells, assignment) => {
        const key = assignmentKey(assignment.shiftId, assignment.workDate);
        cells[key] ??= [];
        if (!cells[key].some(item => item.employeeId === assignment.employeeId)) {
            cells[key].push({
                employeeId: assignment.employeeId,
                fullName: assignment.employeeName,
                roleName: assignment.roleName,
                areaId: assignment.areaId ?? null,
                areaName: assignment.areaName ?? null,
            });
        }
        return cells;
    }, {});
}

function makeShiftForm(shift = null) {
    return {
        shiftName: shift?.shiftName ?? '',
        startTime: formatTime(shift?.startTime) || '09:00',
        endTime: formatTime(shift?.endTime) || '13:00',
        requiredStaff: shift?.requiredStaff ?? 6,
        registrationOpen: shift?.registrationOpen ?? false,
    };
}

export default function ShiftManagement() {
    const confirm = useConfirm();
    const { currentUser } = useAuth();
    const role = (currentUser?.role || currentUser?.roleName || '').trim().toLowerCase();
    const currentUserId = Number(currentUser?.employeeId || currentUser?.id || 0);

    const isManager = ['manager', 'owner', 'admin'].includes(role);
    const canRegister = ['staff', 'kitchen'].includes(role);

    const [activeTab, setActiveTab] = useState(isManager ? 'weekly' : 'schedule');
    const [requestSubTab, setRequestSubTab] = useState('Staff');
    const [onlyMyShifts, setOnlyMyShifts] = useState(false);

    const [weekStartDate, setWeekStartDate] = useState(() => mondayOf(new Date()));
    const weekStart = toLocalDateString(weekStartDate);
    const weekEndDate = shiftDate(weekStartDate, 6);
    const weekEnd = toLocalDateString(weekEndDate);
    const todayStr = toLocalDateString(new Date());

    const weekDays = useMemo(() => Array.from({ length: 7 }, (_, index) => {
        const date = shiftDate(weekStartDate, index);
        const dateStr = toLocalDateString(date);
        return {
            date: dateStr,
            label: DAY_FORMATTER.format(date),
            displayDate: DATE_FORMATTER.format(date),
            isPast: dateStr < todayStr,
        };
    }), [weekStartDate, todayStr]);

    const [shifts, setShifts] = useState([]);
    const [employees, setEmployees] = useState([]);
    const [areas, setAreas] = useState([]);
    const [assignments, setAssignments] = useState([]);
    const [registrations, setRegistrations] = useState([]);
    const [scheduleCells, setScheduleCells] = useState({});
    const [isDirty, setIsDirty] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [pageError, setPageError] = useState('');
    const [toast, setToast] = useState('');

    const [shiftModal, setShiftModal] = useState(null);
    const [shiftForm, setShiftForm] = useState(() => makeShiftForm());
    const [registrationModal, setRegistrationModal] = useState(null);
    const [registrationNote, setRegistrationNote] = useState('');
    const [editingRegistrationId, setEditingRegistrationId] = useState(null);

    // Modal gán nhân viên + khu vực
    const [assignModal, setAssignModal] = useState(null);
    const [assignEmpId, setAssignEmpId] = useState('');
    const [assignAreaId, setAssignAreaId] = useState('');

    // Modal đổi khu vực nhanh trên lịch tuần
    const [editAreaModal, setEditAreaModal] = useState(null);
    const [editAreaId, setEditAreaId] = useState('');

    // Modal duyệt đơn đăng ký có chọn khu vực
    const [approveModal, setApproveModal] = useState(null);
    const [approveAreaId, setApproveAreaId] = useState('');

    const loadData = useCallback(async () => {
        setIsLoading(true);
        setPageError('');
        try {
            const requests = [
                employeeApi.getShifts(),
                employeeApi.getShiftSchedule(weekStart),
                employeeApi.getShiftRegistrations(weekStart, weekEnd),
            ];
            if (isManager) {
                requests.push(employeeApi.getShiftEmployees());
                requests.push(employeeApi.getShiftAreas());
            }
            const [shiftRows, assignmentRows, registrationRows, employeeRows = [], areaRows = []] = await Promise.all(requests);
            setShifts(shiftRows);
            setAssignments(assignmentRows);
            setScheduleCells(makeScheduleCells(assignmentRows));
            setRegistrations(registrationRows);
            setEmployees(employeeRows);
            setAreas(areaRows);
            setIsDirty(false);
        } catch (error) {
            setPageError(error.message);
        } finally {
            setIsLoading(false);
        }
    }, [isManager, weekEnd, weekStart]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    useEffect(() => {
        if (!toast) return undefined;
        const timeout = setTimeout(() => setToast(''), 3500);
        return () => clearTimeout(timeout);
    }, [toast]);

    useEffect(() => {
        if (isManager && !['weekly', 'shifts', 'requests'].includes(activeTab)) setActiveTab('weekly');
        if (canRegister && !['schedule', 'register'].includes(activeTab)) setActiveTab('schedule');
    }, [activeTab, canRegister, isManager]);

    const registrationsByShiftDate = useMemo(() => {
        const byShiftDate = new Map();
        registrations.forEach((registration) => {
            byShiftDate.set(assignmentKey(registration.shiftId, registration.workDate), registration);
        });
        return byShiftDate;
    }, [registrations]);

    const myShiftCount = useMemo(() => {
        if (!currentUserId) return 0;
        return assignments.filter(a => a.employeeId === currentUserId && a.status === 'Published').length;
    }, [assignments, currentUserId]);

    const currentScheduleState = assignments.length === 0
        ? 'Not saved'
        : assignments.some((assignment) => assignment.status === 'Draft')
            ? 'Draft'
            : 'Published';

    const showToast = (message) => setToast(message);

    const changeWeek = (direction) => {
        setWeekStartDate((current) => shiftDate(current, direction * 7));
    };

    const openAssignModal = (shift, day) => {
        setAssignEmpId('');
        setAssignAreaId('');
        setAssignModal({ shift, day });
    };

    const handleConfirmAssign = (e) => {
        e.preventDefault();
        if (!assignModal || !assignEmpId) return;
        const key = assignmentKey(assignModal.shift.shiftId, assignModal.day.date);
        const currentList = scheduleCells[key] ?? [];
        const empId = Number(assignEmpId);

        if (currentList.some(item => item.employeeId === empId)) {
            showToast('Nhân viên này đã có trong ca.');
            return;
        }

        const selectedEmp = employees.find(emp => emp.employeeId === empId);
        const isKitchen = (selectedEmp?.roleName || '').toLowerCase() === 'kitchen';
        const selectedAreaObj = areas.find(a => a.areaId === Number(assignAreaId));

        const updated = [
            ...currentList,
            {
                employeeId: empId,
                fullName: selectedEmp?.fullName || '',
                roleName: selectedEmp?.roleName || 'Staff',
                areaId: isKitchen ? null : (assignAreaId ? Number(assignAreaId) : null),
                areaName: isKitchen ? null : (selectedAreaObj?.areaName || null),
            }
        ];

        setScheduleCells(prev => ({ ...prev, [key]: updated }));
        setIsDirty(true);
        setAssignModal(null);
    };

    // Mở modal đổi khu vực cho nhân viên đã có trong ca
    const openEditAreaModal = (shiftId, date, item) => {
        setEditAreaId(item.areaId ? String(item.areaId) : '');
        setEditAreaModal({ shiftId, date, item });
    };

    const handleSaveChangedArea = (e) => {
        e.preventDefault();
        if (!editAreaModal) return;
        const key = assignmentKey(editAreaModal.shiftId, editAreaModal.date);
        const selectedAreaObj = areas.find(a => a.areaId === Number(editAreaId));

        setScheduleCells(prev => ({
            ...prev,
            [key]: (prev[key] ?? []).map(empItem => {
                if (empItem.employeeId === editAreaModal.item.employeeId) {
                    return {
                        ...empItem,
                        areaId: editAreaId ? Number(editAreaId) : null,
                        areaName: editAreaId ? (selectedAreaObj?.areaName || 'General Area') : null,
                    };
                }
                return empItem;
            }),
        }));

        setIsDirty(true);
        setEditAreaModal(null);
        showToast(`Đã đổi khu vực của ${editAreaModal.item.fullName} thành ${selectedAreaObj?.areaName || 'General Area'}.`);
    };

    const removeEmployeeFromCell = (shiftId, workDate, empId) => {
        const key = assignmentKey(shiftId, workDate);
        setScheduleCells(prev => ({
            ...prev,
            [key]: (prev[key] ?? []).filter(item => item.employeeId !== empId),
        }));
        setIsDirty(true);
    };

    const handleSaveSchedule = async () => {
        const body = shifts.flatMap((shift) => weekDays.map(({ date }) => {
            const cellItems = scheduleCells[assignmentKey(shift.shiftId, date)] ?? [];
            return {
                shiftId: shift.shiftId,
                workDate: date,
                assignedStaff: cellItems.map(item => ({
                    employeeId: item.employeeId,
                    areaId: item.areaId,
                })),
            };
        }));
        try {
            setIsSaving(true);
            setPageError('');
            await employeeApi.saveShiftSchedule(weekStart, body);
            await loadData();
            showToast('Lịch tuần đã được lưu nháp (Draft).');
        } catch (error) {
            showToast(error.message);
        } finally {
            setIsSaving(false);
        }
    };

    const handlePublishSchedule = async () => {
        const shouldPublish = await confirm({
            title: 'Xuất bản lịch tuần?',
            message: 'Sau khi xuất bản, toàn bộ nhân viên Phục vụ và Bếp sẽ xem được lịch làm việc chính thức.',
            confirmText: 'Xuất bản ngay',
        });
        if (!shouldPublish) return;
        try {
            setIsSaving(true);
            setPageError('');
            await employeeApi.publishShiftSchedule(weekStart);
            await loadData();
            showToast('Đã xuất bản lịch tuần thành công!');
        } catch (error) {
            showToast(error.message);
        } finally {
            setIsSaving(false);
        }
    };

    const openCreateShift = () => {
        setShiftForm(makeShiftForm());
        setShiftModal({ type: 'create' });
    };

    const openEditShift = (shift) => {
        setShiftForm(makeShiftForm(shift));
        setShiftModal({ type: 'edit', shift });
    };

    const handleSaveShift = async (event) => {
        event.preventDefault();
        try {
            setIsSaving(true);
            const payload = {
                ...shiftForm,
                startTime: `${shiftForm.startTime}:00`,
                endTime: `${shiftForm.endTime}:00`,
                requiredStaff: Number(shiftForm.requiredStaff),
            };
            if (shiftModal.type === 'create') {
                await employeeApi.createShift(payload);
                showToast('Đã tạo ca làm mới.');
            } else {
                await employeeApi.updateShift(shiftModal.shift.shiftId, payload);
                showToast('Đã cập nhật ca làm.');
            }
            setShiftModal(null);
            await loadData();
        } catch (error) {
            showToast(error.message);
        } finally {
            setIsSaving(false);
        }
    };

    const handleDeleteShift = async (shift) => {
        const shouldDelete = await confirm({
            title: 'Xóa ca làm?',
            message: `Hủy ca ${shift.shiftName}? Nếu ca đã có dữ liệu sẽ chuyển sang trạng thái Cancelled để bảo toàn lịch sử.`,
            confirmText: 'Xác nhận xóa',
        });
        if (!shouldDelete) return;
        try {
            setIsSaving(true);
            const result = await employeeApi.deleteShift(shift.shiftId);
            await loadData();
            showToast(result?.action === 'cancelled' ? 'Ca đã được đánh dấu hủy.' : 'Đã xóa ca thành công.');
        } catch (error) {
            showToast(error.message);
        } finally {
            setIsSaving(false);
        }
    };

    const openRegistration = (shift, workDate, registration = null) => {
        setEditingRegistrationId(registration?.registrationId ?? null);
        setRegistrationNote(registration?.note ?? '');
        setRegistrationModal({ shift, workDate });
    };

    const handleSaveRegistration = async (event) => {
        event.preventDefault();
        if (!registrationModal) return;
        try {
            setIsSaving(true);
            if (editingRegistrationId) {
                await employeeApi.updateShiftRegistration(editingRegistrationId, registrationNote.trim() || null);
                showToast('Đã cập nhật ghi chú đăng ký.');
            } else {
                await employeeApi.registerForShift({
                    shiftId: registrationModal.shift.shiftId,
                    workDate: registrationModal.workDate,
                    note: registrationNote.trim() || null,
                });
                showToast('Đã đăng ký ca làm thành công. Đang chờ Quản lý duyệt.');
            }
            setRegistrationModal(null);
            await loadData();
        } catch (error) {
            showToast(error.message);
        } finally {
            setIsSaving(false);
        }
    };

    const handleCancelRegistration = async (registration) => {
        const shouldCancel = await confirm({
            title: 'Hủy đăng ký ca?',
            message: `Hủy nguyện vọng ca ${registration.shiftName} ngày ${registration.workDate}?`,
            confirmText: 'Xác nhận hủy',
        });
        if (!shouldCancel) return;
        try {
            await employeeApi.cancelShiftRegistration(registration.registrationId);
            await loadData();
            showToast('Đã hủy đăng ký.');
        } catch (error) {
            showToast(error.message);
        }
    };

    // Khi bấm Approve ở tab Registrations
    const handleTriggerReview = (registration, status) => {
        if (status === 'Approved' && (registration.roleName || '').toLowerCase() === 'staff') {
            // Nếu là Staff -> mở modal chọn khu vực
            setApproveAreaId('');
            setApproveModal(registration);
        } else {
            // Kitchen hoặc Reject -> thực hiện luôn
            executeReviewRegistration(registration.registrationId, status, null);
        }
    };

    const executeReviewRegistration = async (registrationId, status, areaId = null) => {
        try {
            setIsSaving(true);
            await employeeApi.reviewShiftRegistration(registrationId, status, areaId);
            await loadData();
            showToast(status === 'Approved' ? `Đã duyệt đơn và tự động thêm vào lịch tuần (Draft).` : 'Đã từ chối đơn.');
            setApproveModal(null);
        } catch (error) {
            showToast(error.message);
        } finally {
            setIsSaving(false);
        }
    };

    const pendingCount = registrations.filter((item) => item.status === 'Pending').length;

    const tabs = isManager
        ? [
            { id: 'weekly', label: 'Weekly Schedule', icon: '📅' },
            { id: 'shifts', label: 'Shift Setup', icon: '⚙️' },
            { id: 'requests', label: `Registrations${pendingCount ? ` (${pendingCount})` : ''}`, icon: '📝' },
        ]
        : [
            { id: 'schedule', label: 'Weekly Shift Schedule', icon: '📅' },
            { id: 'register', label: 'Register Shift', icon: '✍️' },
        ];

    const staffRegistrations = useMemo(() => registrations.filter(r => (r.roleName || '').toLowerCase() === 'staff'), [registrations]);
    const kitchenRegistrations = useMemo(() => registrations.filter(r => (r.roleName || '').toLowerCase() === 'kitchen'), [registrations]);

    if (!isManager && !canRegister) {
        return (
            <div className="mx-auto max-w-2xl rounded-3xl border border-rose-200 bg-white p-8 text-center shadow-sm">
                <h1 className="text-xl font-bold text-slate-900">Access denied</h1>
                <p className="mt-2 text-sm text-slate-600">Shift management is available to Staff, Kitchen, Manager, Owner, and Admin roles.</p>
            </div>
        );
    }

    return (
        <div className="mx-auto max-w-7xl space-y-7 px-4 py-8 font-sans">
            {toast && (
                <div role="status" aria-live="polite" className="fixed right-6 top-20 z-[60] flex items-center gap-3 rounded-2xl border border-[#DCC8A8]/40 bg-[#081126] px-5 py-3 text-[#DCC8A8] shadow-2xl">
                    <span className="font-black">✦</span>
                    <span className="text-xs font-bold">{toast}</span>
                </div>
            )}

            <header className="relative overflow-hidden rounded-3xl border border-[#DCC8A8]/20 bg-[#081126] p-7 text-white shadow-xl">
                <span className="text-[10px] font-black uppercase tracking-[0.3em] text-[#DCC8A8]">Lumière Restaurant · Workforce</span>
                <h1 className="mt-2 font-serif text-3xl font-bold text-[#F5F2EA]">Shift Management</h1>
                <p className="mt-2 max-w-3xl text-sm text-[#AAB3C3]">
                    {isManager
                        ? 'Build weekly rosters with dining area assignments, review staff & kitchen requests, then publish.'
                        : 'View the official weekly shift roster and see your colleagues assigned to each shift.'}
                </p>
            </header>

            <div className="flex gap-5 overflow-x-auto border-b border-slate-200">
                {tabs.map((tab) => (
                    <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id)}
                        className={`inline-flex cursor-pointer items-center gap-2 whitespace-nowrap border-b-2 pb-3 text-xs font-bold transition ${activeTab === tab.id ? 'border-[#081126] text-[#081126]' : 'border-transparent text-slate-400 hover:text-slate-700'
                            }`}
                    >
                        <IconGlyph glyph={tab.icon} size={15} />{tab.label}
                    </button>
                ))}
            </div>

            {pageError && (
                <div role="alert" className="flex items-center justify-between gap-4 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3 text-sm text-rose-800">
                    <span>{pageError}</span>
                    <button onClick={loadData} className="font-bold underline">Retry</button>
                </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Selected week</p>
                    <p className="mt-1 font-bold text-slate-900">
                        {DATE_FORMATTER.format(weekStartDate)} – {DATE_FORMATTER.format(weekEndDate)}, {weekStartDate.getFullYear()}
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <button onClick={() => changeWeek(-1)} aria-label="Previous week" className="rounded-xl border border-slate-200 px-3 py-2 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">←</button>
                    <button onClick={() => setWeekStartDate(mondayOf(new Date()))} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">This week</button>
                    <button onClick={() => changeWeek(1)} aria-label="Next week" className="rounded-xl border border-slate-200 px-3 py-2 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">→</button>
                </div>
            </div>

            {isLoading ? (
                <div className="rounded-3xl border border-stone-200 bg-white p-12 text-center text-sm text-slate-500">Loading shift schedule…</div>
            ) : (
                <>
                    {/* 1. LỊCH TUẦN CHO MANAGER (CÓ THỂ GÁN / ĐỔI KHU VỰC TRỰC TIẾP) */}
                    {activeTab === 'weekly' && isManager && (
                        <section className="space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div>
                                    <h2 className="font-serif text-xl font-bold text-[#081126]">Weekly Shift Assignment</h2>
                                    <p className="mt-1 text-xs text-slate-500">
                                        Tip: Click on <span className="font-semibold text-sky-800 bg-sky-100 px-1.5 py-0.5 rounded border border-sky-300">📍 Area ✎</span> on any staff badge to quickly change their assigned area.
                                    </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className={`rounded-full px-3 py-2 text-[10px] font-black uppercase ${isDirty ? 'bg-amber-100 text-amber-800' :
                                            currentScheduleState === 'Published' ? 'bg-emerald-100 text-emerald-800' :
                                                currentScheduleState === 'Draft' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'
                                        }`}>{isDirty ? 'Unsaved changes' : currentScheduleState}</span>
                                    <button disabled={isSaving || !isDirty} onClick={handleSaveSchedule} className="rounded-xl bg-[#081126] px-4 py-2.5 text-xs font-bold text-[#DCC8A8] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer">
                                        {isSaving ? 'Saving…' : 'Save Schedule (Draft)'}
                                    </button>
                                    <button disabled={isSaving || currentScheduleState !== 'Draft' || isDirty} onClick={handlePublishSchedule} className="rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer">
                                        Publish Schedule
                                    </button>
                                </div>
                            </div>

                            {shifts.length === 0 ? (
                                <EmptyState message="Create a shift in Shift Setup before preparing the weekly schedule." />
                            ) : employees.length === 0 ? (
                                <EmptyState message="No active Staff or Kitchen employees found." />
                            ) : (
                                <div className="overflow-x-auto rounded-3xl border border-stone-200 bg-white shadow-sm">
                                    <table className="w-full min-w-[1050px] border-collapse text-xs">
                                        <thead>
                                            <tr className="bg-[#fff8e7] text-slate-800">
                                                <th className="sticky left-0 z-10 min-w-56 border-b border-r border-amber-200 bg-[#fff8e7] px-4 py-3 text-left">Shift · Required staff</th>
                                                {weekDays.map((day) => <th key={day.date} className="min-w-36 border-b border-r border-amber-200 px-3 py-3 text-center">{day.label}<span className="mt-1 block font-normal text-slate-500">{day.displayDate}</span></th>)}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {shifts.map((shift) => (
                                                <tr key={shift.shiftId} className="align-top odd:bg-white even:bg-slate-50/60">
                                                    <th className="sticky left-0 z-10 border-b border-r border-slate-200 bg-inherit px-4 py-4 text-left">
                                                        <span className="block font-bold text-slate-900">{shift.shiftName}</span>
                                                        <span className="mt-1 block font-mono text-[10px] font-normal text-slate-500">{formatTime(shift.startTime)} – {formatTime(shift.endTime)} · up to {shift.requiredStaff}</span>
                                                    </th>
                                                    {weekDays.map((day) => {
                                                        const key = assignmentKey(shift.shiftId, day.date);
                                                        const assignedList = scheduleCells[key] ?? [];
                                                        const assignedEmpIds = assignedList.map(a => a.employeeId);
                                                        const availableEmployees = employees.filter(emp => !assignedEmpIds.includes(emp.employeeId));

                                                        return (
                                                            <td key={day.date} className="border-b border-r border-slate-200 p-2 align-top">
                                                                <div className="mb-2 flex flex-col gap-1.5">
                                                                    {assignedList.map((item) => {
                                                                        const isKitchen = (item.roleName || '').toLowerCase() === 'kitchen';

                                                                        return (
                                                                            <span
                                                                                key={item.employeeId}
                                                                                className={`inline-flex max-w-full items-center justify-between gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-semibold ${isKitchen
                                                                                        ? 'border-amber-300 bg-amber-50 text-amber-950'
                                                                                        : 'border-sky-300 bg-sky-50 text-sky-950'
                                                                                    }`}
                                                                            >
                                                                                <div className="truncate">
                                                                                    <span className="font-bold">{item.fullName}</span>
                                                                                    {/* BẤM TRỰC TIẾP ĐỂ ĐỔI KHU VỰC CHO STAFF */}
                                                                                    {!isKitchen && (
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={() => openEditAreaModal(shift.shiftId, day.date, item)}
                                                                                            className="ml-1 text-[9px] text-sky-700 bg-sky-100 hover:bg-sky-200 px-1.5 py-0.5 rounded cursor-pointer border border-sky-300"
                                                                                            title="Click to change area"
                                                                                        >
                                                                                            📍 {item.areaName || 'General Area'} ✎
                                                                                        </button>
                                                                                    )}
                                                                                </div>
                                                                                <button
                                                                                    type="button"
                                                                                    aria-label={`Remove ${item.fullName}`}
                                                                                    onClick={() => removeEmployeeFromCell(shift.shiftId, day.date, item.employeeId)}
                                                                                    className="font-black text-slate-400 hover:text-rose-600 transition cursor-pointer"
                                                                                >×</button>
                                                                            </span>
                                                                        );
                                                                    })}
                                                                    {assignedList.length === 0 && <span className="block py-1 text-[10px] text-slate-400 italic">No staff assigned</span>}
                                                                </div>

                                                                {assignedList.length < shift.requiredStaff && availableEmployees.length > 0 && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => openAssignModal(shift, day)}
                                                                        className="w-full py-1.5 px-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[10px] rounded-lg border border-slate-300 transition cursor-pointer"
                                                                    >
                                                                        + Assign staff & area
                                                                    </button>
                                                                )}

                                                                <span className={`mt-1.5 block text-right text-[9px] font-bold ${assignedList.length >= shift.requiredStaff ? 'text-emerald-700' : 'text-slate-400'
                                                                    }`}>
                                                                    {assignedList.length}/{shift.requiredStaff} staff
                                                                </span>
                                                            </td>
                                                        );
                                                    })}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </section>
                    )}

                    {/* 2. LỊCH TUẦN DẠNG SHIFT CHO STAFF & KITCHEN */}
                    {activeTab === 'schedule' && canRegister && (
                        <section className="space-y-4">
                            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                                <div>
                                    <h2 className="font-serif text-xl font-bold text-[#081126]">Weekly Shift Schedule (Official)</h2>
                                    <p className="mt-1 text-xs text-slate-500">
                                        Your shifts are highlighted with <span className="font-bold text-amber-900 bg-amber-200/80 px-2 py-0.5 rounded border border-amber-400">⭐ You</span>. You have <strong>{myShiftCount}</strong> assigned shifts this week.
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setOnlyMyShifts(!onlyMyShifts)}
                                        className={`px-3.5 py-2 text-xs font-bold rounded-xl border transition cursor-pointer ${onlyMyShifts
                                                ? 'bg-[#081126] text-[#DCC8A8] border-[#081126]'
                                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                            }`}
                                    >
                                        {onlyMyShifts ? '✓ Showing Only My Shifts' : 'Show Only My Shifts'}
                                    </button>
                                </div>
                            </div>

                            {shifts.length === 0 ? (
                                <EmptyState message="No shifts setup yet." />
                            ) : assignments.length === 0 ? (
                                <EmptyState message="The weekly schedule has not been published by your manager yet." />
                            ) : (
                                <div className="overflow-x-auto rounded-3xl border border-stone-200 bg-white shadow-sm">
                                    <table className="w-full min-w-[1050px] border-collapse text-xs">
                                        <thead>
                                            <tr className="bg-[#fff8e7] text-slate-800">
                                                <th className="sticky left-0 z-10 min-w-56 border-b border-r border-amber-200 bg-[#fff8e7] px-4 py-3 text-left">Shift</th>
                                                {weekDays.map((day) => (
                                                    <th key={day.date} className="min-w-36 border-b border-r border-amber-200 px-3 py-3 text-center">
                                                        {day.label}
                                                        <span className="mt-1 block font-normal text-slate-500">{day.displayDate}</span>
                                                    </th>
                                                ))}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {shifts.map((shift) => (
                                                <tr key={shift.shiftId} className="align-top odd:bg-white even:bg-slate-50/60">
                                                    <th className="sticky left-0 z-10 border-b border-r border-slate-200 bg-inherit px-4 py-4 text-left">
                                                        <span className="block font-bold text-slate-900">{shift.shiftName}</span>
                                                        <span className="mt-1 block font-mono text-[10px] font-normal text-slate-500">
                                                            {formatTime(shift.startTime)} – {formatTime(shift.endTime)}
                                                        </span>
                                                    </th>
                                                    {weekDays.map((day) => {
                                                        const key = assignmentKey(shift.shiftId, day.date);
                                                        const allAssigned = scheduleCells[key] ?? [];
                                                        const displayedList = onlyMyShifts
                                                            ? allAssigned.filter(item => item.employeeId === currentUserId)
                                                            : allAssigned;

                                                        return (
                                                            <td key={day.date} className="border-b border-r border-slate-200 p-2.5 align-top">
                                                                <div className="flex flex-col gap-1.5">
                                                                    {displayedList.map((item) => {
                                                                        const isMe = item.employeeId === currentUserId;
                                                                        const isKitchen = (item.roleName || '').toLowerCase() === 'kitchen';

                                                                        return (
                                                                            <div
                                                                                key={item.employeeId}
                                                                                className={`rounded-lg border px-2 py-1.5 text-[10px] font-semibold transition ${isMe
                                                                                        ? 'border-amber-400 bg-amber-100/90 text-amber-950 font-black shadow-sm ring-2 ring-amber-300'
                                                                                        : isKitchen
                                                                                            ? 'border-amber-200 bg-amber-50 text-amber-900'
                                                                                            : 'border-sky-200 bg-sky-50 text-sky-900'
                                                                                    }`}
                                                                            >
                                                                                <div className="flex items-center justify-between gap-1">
                                                                                    <span className="truncate">
                                                                                        {isMe && <span className="text-amber-700 mr-1">⭐</span>}
                                                                                        {item.fullName} {isMe && '(You)'}
                                                                                    </span>
                                                                                    <span className="text-[9px] font-normal opacity-75">
                                                                                        {isKitchen ? 'Kitchen' : 'Staff'}
                                                                                    </span>
                                                                                </div>
                                                                                {!isKitchen && item.areaName && (
                                                                                    <span className="block text-[9px] font-normal text-slate-500 mt-0.5">
                                                                                        📍 {item.areaName}
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        );
                                                                    })}

                                                                    {displayedList.length === 0 && (
                                                                        <span className="block py-2 text-center text-[10px] text-slate-300 italic">
                                                                            —
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </td>
                                                        );
                                                    })}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </section>
                    )}

                    {/* 3. SHIFT SETUP (MANAGER) */}
                    {activeTab === 'shifts' && isManager && (
                        <section className="space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div>
                                    <h2 className="font-serif text-xl font-bold text-[#081126]">Shift Setup</h2>
                                    <p className="mt-1 text-xs text-slate-500">Maintain reusable shift times, capacity, and voluntary registration availability.</p>
                                </div>
                                <button onClick={openCreateShift} className="rounded-xl bg-[#081126] px-4 py-2.5 text-xs font-bold text-[#DCC8A8] cursor-pointer">+ Create Shift</button>
                            </div>
                            <div className="overflow-x-auto rounded-3xl border border-stone-200 bg-white shadow-sm">
                                <table className="w-full min-w-[760px] text-xs">
                                    <thead className="bg-slate-50 text-left uppercase tracking-wider text-slate-400">
                                        <tr>{['Shift', 'Time', 'Required staff', 'Registration', 'Actions'].map((header) => <th key={header} className="px-5 py-3 text-[10px]">{header}</th>)}</tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {shifts.map((shift) => (
                                            <tr key={shift.shiftId}>
                                                <td className="px-5 py-4 font-bold text-slate-900">{shift.shiftName}</td>
                                                <td className="px-5 py-4 font-mono text-slate-600">{formatTime(shift.startTime)} – {formatTime(shift.endTime)}</td>
                                                <td className="px-5 py-4 text-slate-700">{shift.requiredStaff}</td>
                                                <td className="px-5 py-4">
                                                    <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${shift.registrationOpen ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                                                        {shift.registrationOpen ? 'Open' : 'Closed'}
                                                    </span>
                                                </td>
                                                <td className="px-5 py-4">
                                                    <div className="flex gap-2">
                                                        <button onClick={() => openEditShift(shift)} className="rounded-lg border border-slate-200 px-3 py-1.5 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">Edit</button>
                                                        <button onClick={() => handleDeleteShift(shift)} className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 font-bold text-rose-700 hover:bg-rose-100 cursor-pointer">Delete</button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                {shifts.length === 0 && <EmptyState message="No shifts created yet." />}
                            </div>
                        </section>
                    )}

                    {/* 4. DUYỆT ĐĂNG KÝ (MANAGER) */}
                    {activeTab === 'requests' && isManager && (
                        <section className="space-y-4">
                            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                                <div>
                                    <h2 className="font-serif text-xl font-bold text-[#081126]">Staff Shift Registrations</h2>
                                    <p className="mt-1 text-xs text-slate-500">
                                        Approving a request automatically assigns the employee to the Weekly Schedule as Draft.
                                    </p>
                                </div>
                                <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200">
                                    <button
                                        type="button"
                                        onClick={() => setRequestSubTab('Staff')}
                                        className={`px-4 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${requestSubTab === 'Staff' ? 'bg-sky-700 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                                            }`}
                                    >
                                        🍽️ Staff (Phục vụ) ({staffRegistrations.filter(r => r.status === 'Pending').length})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setRequestSubTab('Kitchen')}
                                        className={`px-4 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${requestSubTab === 'Kitchen' ? 'bg-amber-700 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                                            }`}
                                    >
                                        👨‍🍳 Kitchen (Bếp) ({kitchenRegistrations.filter(r => r.status === 'Pending').length})
                                    </button>
                                </div>
                            </div>

                            <RegistrationList
                                registrations={requestSubTab === 'Staff' ? staffRegistrations : kitchenRegistrations}
                                manager
                                isSaving={isSaving}
                                onReview={handleTriggerReview}
                            />
                        </section>
                    )}

                    {/* 5. ĐĂNG KÝ CA LÀM (STAFF / KITCHEN) - KHÓA NGÀY QUÁ KHỨ */}
                    {activeTab === 'register' && canRegister && (
                        <section className="space-y-5">
                            <div>
                                <h2 className="font-serif text-xl font-bold text-[#081126]">Register for an Open Shift</h2>
                                <p className="mt-1 text-xs text-slate-500">Volunteer for available shifts. Past days are locked.</p>
                            </div>
                            {shifts.length === 0 ? (
                                <EmptyState message="There are no shifts open for registration. Check back when a manager opens registration." />
                            ) : (
                                <div className="grid gap-3 lg:grid-cols-2">
                                    {weekDays.flatMap((day) => shifts.map((shift) => {
                                        const registration = registrationsByShiftDate.get(assignmentKey(shift.shiftId, day.date));
                                        const canEdit = registration?.status === 'Pending';
                                        const isLocked = day.isPast;

                                        return (
                                            <div
                                                key={`${day.date}-${shift.shiftId}`}
                                                className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 shadow-sm transition ${isLocked ? 'bg-slate-50/70 border-slate-200 opacity-60' : 'bg-white border-stone-200'
                                                    }`}
                                            >
                                                <div>
                                                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                                                        {day.label} · {day.displayDate} {isLocked && '(Past day)'}
                                                    </p>
                                                    <p className="mt-1 font-bold text-slate-900">{shift.shiftName}</p>
                                                    <p className="mt-1 font-mono text-xs text-slate-500">{formatTime(shift.startTime)} – {formatTime(shift.endTime)}</p>
                                                    {registration && (
                                                        <p className="mt-2 text-[10px] font-bold text-indigo-700">
                                                            Request: {registration.status}{registration.note ? ` · ${registration.note}` : ''}
                                                        </p>
                                                    )}
                                                </div>
                                                <div className="flex gap-2">
                                                    {isLocked ? (
                                                        <span className="rounded-xl bg-slate-100 px-3 py-2 text-[10px] font-bold text-slate-400">Locked</span>
                                                    ) : !registration || ['Cancelled', 'Rejected'].includes(registration.status) ? (
                                                        <button onClick={() => openRegistration(shift, day.date)} className="rounded-xl bg-[#081126] px-3 py-2 text-[10px] font-bold text-[#DCC8A8] cursor-pointer">Register</button>
                                                    ) : (
                                                        <>
                                                            {canEdit && <button onClick={() => openRegistration(shift, day.date, registration)} className="rounded-xl border border-slate-200 px-3 py-2 text-[10px] font-bold text-slate-700 cursor-pointer">Edit note</button>}
                                                            {['Pending', 'Approved'].includes(registration.status) && <button onClick={() => handleCancelRegistration(registration)} className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[10px] font-bold text-rose-700 cursor-pointer">Cancel</button>}
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    }))}
                                </div>
                            )}
                            <div>
                                <h3 className="mb-3 font-serif text-lg font-bold text-[#081126]">My Registration History</h3>
                                <RegistrationList registrations={registrations} />
                            </div>
                        </section>
                    )}
                </>
            )}

            {/* MODAL GÁN NHÂN VIÊN + KHU VỰC VÀO CA (MỚI) */}
            {assignModal && (
                <Modal title={`Assign Staff to ${assignModal.shift.shiftName}`} onClose={() => setAssignModal(null)}>
                    <form onSubmit={handleConfirmAssign} className="space-y-4 text-xs">
                        <div className="rounded-xl bg-slate-50 p-3.5 space-y-1">
                            <span className="font-bold text-slate-900 block">{assignModal.shift.shiftName}</span>
                            <span className="text-slate-500 block">
                                {assignModal.day.label} · {assignModal.day.displayDate} ({formatTime(assignModal.shift.startTime)} – {formatTime(assignModal.shift.endTime)})
                            </span>
                        </div>

                        <div>
                            <label className="block font-bold text-slate-700 uppercase mb-1">Select Employee *</label>
                            <select
                                required
                                value={assignEmpId}
                                onChange={(e) => setAssignEmpId(e.target.value)}
                                className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-semibold"
                            >
                                <option value="">-- Choose an employee --</option>
                                {employees
                                    .filter(emp => !(scheduleCells[assignmentKey(assignModal.shift.shiftId, assignModal.day.date)] ?? []).some(item => item.employeeId === emp.employeeId))
                                    .map(emp => (
                                        <option key={emp.employeeId} value={emp.employeeId}>
                                            {emp.fullName} · {emp.roleName} ({emp.departmentName || 'No dept'})
                                        </option>
                                    ))}
                            </select>
                        </div>

                        {(() => {
                            const emp = employees.find(e => e.employeeId === Number(assignEmpId));
                            const isStaff = (emp?.roleName || '').toLowerCase() === 'staff';
                            if (!isStaff) return null;

                            return (
                                <div>
                                    <label className="block font-bold text-slate-700 uppercase mb-1">
                                        Assigned Dining Area (Optional for Staff)
                                    </label>
                                    <select
                                        value={assignAreaId}
                                        onChange={(e) => setAssignAreaId(e.target.value)}
                                        className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-semibold"
                                    >
                                        <option value="">General / All Areas</option>
                                        {areas.map(area => (
                                            <option key={area.areaId} value={area.areaId}>
                                                {area.areaName}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            );
                        })()}

                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                            <button type="button" onClick={() => setAssignModal(null)} className="rounded-xl bg-slate-100 px-4 py-2.5 font-bold text-slate-700 cursor-pointer">Cancel</button>
                            <button type="submit" disabled={!assignEmpId} className="rounded-xl bg-[#081126] px-5 py-2.5 font-bold text-[#DCC8A8] disabled:opacity-50 cursor-pointer">Assign to Shift</button>
                        </div>
                    </form>
                </Modal>
            )}

            {/* MODAL ĐỔI KHU VỰC NHANH TRÊN LỊCH TUẦN */}
            {editAreaModal && (
                <Modal title={`Change Area for ${editAreaModal.item.fullName}`} onClose={() => setEditAreaModal(null)}>
                    <form onSubmit={handleSaveChangedArea} className="space-y-4 text-xs">
                        <div className="rounded-xl bg-slate-50 p-3.5 space-y-1">
                            <span className="font-bold text-slate-900 block">{editAreaModal.item.fullName}</span>
                            <span className="text-slate-500 block">Date: {editAreaModal.date}</span>
                        </div>

                        <div>
                            <label className="block font-bold text-slate-700 uppercase mb-1">Assigned Dining Area</label>
                            <select
                                value={editAreaId}
                                onChange={(e) => setEditAreaId(e.target.value)}
                                className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-semibold"
                            >
                                <option value="">General / All Areas</option>
                                {areas.map(area => (
                                    <option key={area.areaId} value={area.areaId}>
                                        {area.areaName}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                            <button type="button" onClick={() => setEditAreaModal(null)} className="rounded-xl bg-slate-100 px-4 py-2.5 font-bold text-slate-700 cursor-pointer">Cancel</button>
                            <button type="submit" className="rounded-xl bg-[#081126] px-5 py-2.5 font-bold text-[#DCC8A8] cursor-pointer">Update Area</button>
                        </div>
                    </form>
                </Modal>
            )}

            {/* MODAL DUYỆT ĐƠN STAFF VÀ CHỌN KHU VỰC */}
            {approveModal && (
                <Modal title={`Approve Shift for ${approveModal.employeeName}`} onClose={() => setApproveModal(null)}>
                    <form onSubmit={(e) => {
                        e.preventDefault();
                        executeReviewRegistration(approveModal.registrationId, 'Approved', approveAreaId ? Number(approveAreaId) : null);
                    }} className="space-y-4 text-xs">
                        <div className="rounded-xl bg-slate-50 p-3.5 space-y-1">
                            <span className="font-bold text-slate-900 block">{approveModal.shiftName}</span>
                            <span className="text-slate-500 block">
                                Date: {approveModal.workDate} ({formatTime(approveModal.startTime)} – {formatTime(approveModal.endTime)})
                            </span>
                            {approveModal.note && <span className="text-indigo-800 italic block mt-1">Staff Note: &ldquo;{approveModal.note}&rdquo;</span>}
                        </div>

                        <div>
                            <label className="block font-bold text-slate-700 uppercase mb-1">Assign Dining Area for this shift</label>
                            <select
                                value={approveAreaId}
                                onChange={(e) => setApproveAreaId(e.target.value)}
                                className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-semibold"
                            >
                                <option value="">General / All Areas</option>
                                {areas.map(area => (
                                    <option key={area.areaId} value={area.areaId}>
                                        {area.areaName}
                                    </option>
                                ))}
                            </select>
                            <p className="mt-1 text-[11px] text-slate-400">You can also change this area later directly on the weekly schedule table.</p>
                        </div>

                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                            <button type="button" onClick={() => setApproveModal(null)} className="rounded-xl bg-slate-100 px-4 py-2.5 font-bold text-slate-700 cursor-pointer">Cancel</button>
                            <button type="submit" disabled={isSaving} className="rounded-xl bg-emerald-700 px-5 py-2.5 font-bold text-white hover:bg-emerald-800 cursor-pointer disabled:opacity-50">Approve & Add to Draft Schedule</button>
                        </div>
                    </form>
                </Modal>
            )}

            {/* MODAL TẠO / SỬA CA LÀM */}
            {shiftModal && (
                <Modal title={shiftModal.type === 'create' ? 'Create shift' : 'Edit shift'} onClose={() => setShiftModal(null)}>
                    <form onSubmit={handleSaveShift} className="space-y-4">
                        <label className="block text-xs font-bold text-slate-700">
                            Shift name
                            <input required maxLength={50} value={shiftForm.shiftName} onChange={(event) => setShiftForm({ ...shiftForm, shiftName: event.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal" />
                        </label>
                        <div className="grid grid-cols-2 gap-3">
                            <label className="block text-xs font-bold text-slate-700">
                                Start time
                                <input required type="time" value={shiftForm.startTime} onChange={(event) => setShiftForm({ ...shiftForm, startTime: event.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal" />
                            </label>
                            <label className="block text-xs font-bold text-slate-700">
                                End time
                                <input required type="time" value={shiftForm.endTime} onChange={(event) => setShiftForm({ ...shiftForm, endTime: event.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal" />
                            </label>
                        </div>
                        <label className="block text-xs font-bold text-slate-700">
                            Required staff
                            <input required type="number" min="1" max="200" value={shiftForm.requiredStaff} onChange={(event) => setShiftForm({ ...shiftForm, requiredStaff: event.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal" />
                        </label>
                        <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                            <input type="checkbox" checked={shiftForm.registrationOpen} onChange={(event) => setShiftForm({ ...shiftForm, registrationOpen: event.target.checked })} className="mt-0.5" />
                            <span><strong>Open voluntary registration</strong><span className="mt-1 block text-slate-500">Staff can request this shift. It does not create an assignment.</span></span>
                        </label>
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setShiftModal(null)} className="rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-700 cursor-pointer">Cancel</button>
                            <button disabled={isSaving} className="rounded-xl bg-[#081126] px-5 py-2.5 text-xs font-bold text-[#DCC8A8] disabled:opacity-50 cursor-pointer">{isSaving ? 'Saving…' : 'Save shift'}</button>
                        </div>
                    </form>
                </Modal>
            )}

            {/* MODAL ĐĂNG KÝ CA LÀM */}
            {registrationModal && (
                <Modal title={editingRegistrationId ? 'Edit registration' : 'Register for shift'} onClose={() => setRegistrationModal(null)}>
                    <form onSubmit={handleSaveRegistration} className="space-y-4">
                        <div className="rounded-xl bg-slate-50 p-4 text-sm">
                            <p className="font-bold text-slate-900">{registrationModal.shift.shiftName}</p>
                            <p className="mt-1 text-slate-600">{registrationModal.workDate} · {formatTime(registrationModal.shift.startTime)} – {formatTime(registrationModal.shift.endTime)}</p>
                        </div>
                        <label className="block text-xs font-bold text-slate-700">
                            Note (optional)
                            <textarea maxLength={500} rows={3} value={registrationNote} onChange={(event) => setRegistrationNote(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal" placeholder="Add availability details for the manager" />
                        </label>
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setRegistrationModal(null)} className="rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-700 cursor-pointer">Close</button>
                            <button disabled={isSaving} className="rounded-xl bg-[#081126] px-5 py-2.5 text-xs font-bold text-[#DCC8A8] disabled:opacity-50 cursor-pointer">{isSaving ? 'Saving…' : 'Submit request'}</button>
                        </div>
                    </form>
                </Modal>
            )}
        </div>
    );
}

function EmptyState({ message }) {
    return <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">{message}</div>;
}

function Modal({ title, onClose, children }) {
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
            <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-lg rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl">
                <div className="mb-5 flex items-center justify-between border-b border-slate-100 pb-3">
                    <h2 className="font-serif text-lg font-bold text-[#081126]">{title}</h2>
                    <button onClick={onClose} aria-label="Close dialog" className="rounded-lg px-2 py-1 font-bold text-slate-400 hover:bg-slate-100 cursor-pointer">×</button>
                </div>
                {children}
            </div>
        </div>
    );
}

function RegistrationList({ registrations, manager = false, isSaving = false, onReview }) {
    if (registrations.length === 0) return <EmptyState message="No shift registration requests found." />;
    return (
        <div className="overflow-x-auto rounded-3xl border border-stone-200 bg-white shadow-sm">
            <table className="w-full min-w-[720px] text-xs">
                <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wider text-slate-400">
                    <tr>{[...(manager ? ['Employee', 'Role'] : []), 'Shift', 'Date & time', 'Status', 'Note', ...(manager ? ['Decision'] : [])].map((heading) => <th key={heading} className="px-4 py-3">{heading}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                    {registrations.map((registration) => (
                        <tr key={registration.registrationId}>
                            {manager && <td className="px-4 py-3 font-semibold text-slate-800">{registration.employeeName}</td>}
                            {manager && (
                                <td className="px-4 py-3">
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${(registration.roleName || '').toLowerCase() === 'kitchen' ? 'bg-amber-100 text-amber-900' : 'bg-sky-100 text-sky-900'
                                        }`}>
                                        {registration.roleName}
                                    </span>
                                </td>
                            )}
                            <td className="px-4 py-3 font-bold text-slate-900">{registration.shiftName}</td>
                            <td className="px-4 py-3 text-slate-600">{registration.workDate} · {formatTime(registration.startTime)}–{formatTime(registration.endTime)}</td>
                            <td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${registration.status === 'Approved' ? 'bg-emerald-100 text-emerald-800' :
                                    registration.status === 'Rejected' || registration.status === 'Cancelled' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                                }`}>{registration.status}</span></td>
                            <td className="max-w-48 px-4 py-3 text-slate-500">{registration.note || '—'}</td>
                            {manager && (
                                <td className="px-4 py-3">
                                    {registration.status === 'Pending' ? (
                                        <div className="flex gap-2">
                                            <button disabled={isSaving} onClick={() => onReview(registration, 'Approved')} className="rounded-lg bg-emerald-700 px-2.5 py-1.5 font-bold text-white disabled:opacity-50 cursor-pointer">Approve</button>
                                            <button disabled={isSaving} onClick={() => onReview(registration, 'Rejected')} className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 font-bold text-rose-700 disabled:opacity-50 cursor-pointer">Reject</button>
                                        </div>
                                    ) : <span className="text-slate-400">Reviewed</span>}
                                </td>
                            )}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}