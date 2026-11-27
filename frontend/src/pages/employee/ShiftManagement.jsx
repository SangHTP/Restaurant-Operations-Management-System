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
        if (!cells[key].includes(assignment.employeeId)) cells[key].push(assignment.employeeId);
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
    const role = currentUser?.role;
    const isManager = ['Manager', 'Owner', 'Admin'].includes(role);
    const canRegister = ['Staff', 'Kitchen'].includes(role);
    const [activeTab, setActiveTab] = useState(isManager ? 'weekly' : 'schedule');
    const [weekStartDate, setWeekStartDate] = useState(() => mondayOf(new Date()));
    const weekStart = toLocalDateString(weekStartDate);
    const weekEndDate = shiftDate(weekStartDate, 6);
    const weekEnd = toLocalDateString(weekEndDate);
    const weekDays = useMemo(() => Array.from({ length: 7 }, (_, index) => {
        const date = shiftDate(weekStartDate, index);
        return {
            date: toLocalDateString(date),
            label: DAY_FORMATTER.format(date),
            displayDate: DATE_FORMATTER.format(date),
        };
    }), [weekStartDate]);

    const [shifts, setShifts] = useState([]);
    const [employees, setEmployees] = useState([]);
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

    const loadData = useCallback(async () => {
        setIsLoading(true);
        setPageError('');
        try {
            const requests = [
                employeeApi.getShifts(),
                employeeApi.getShiftSchedule(weekStart),
                employeeApi.getShiftRegistrations(weekStart, weekEnd),
            ];
            if (isManager) requests.push(employeeApi.getShiftEmployees());
            const [shiftRows, assignmentRows, registrationRows, employeeRows = []] = await Promise.all(requests);
            setShifts(shiftRows);
            setAssignments(assignmentRows);
            setScheduleCells(makeScheduleCells(assignmentRows));
            setRegistrations(registrationRows);
            setEmployees(employeeRows);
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

    const currentScheduleState = assignments.length === 0
        ? 'Not saved'
        : assignments.some((assignment) => assignment.status === 'Draft')
            ? 'Draft'
            : 'Published';

    const showToast = (message) => setToast(message);

    const changeWeek = (direction) => {
        setWeekStartDate((current) => shiftDate(current, direction * 7));
    };

    const updateScheduleCell = (shiftId, workDate, employeeIds) => {
        const key = assignmentKey(shiftId, workDate);
        setScheduleCells((current) => ({ ...current, [key]: employeeIds }));
        setIsDirty(true);
    };

    const handleSaveSchedule = async () => {
        const body = shifts.flatMap((shift) => weekDays.map(({ date }) => ({
            shiftId: shift.shiftId,
            workDate: date,
            employeeIds: scheduleCells[assignmentKey(shift.shiftId, date)] ?? [],
        })));
        try {
            setIsSaving(true);
            setPageError('');
            await employeeApi.saveShiftSchedule(weekStart, body);
            await loadData();
            showToast('Weekly schedule saved as a draft.');
        } catch (error) {
            showToast(error.message);
        } finally {
            setIsSaving(false);
        }
    };

    const handlePublishSchedule = async () => {
        const shouldPublish = await confirm({
            title: 'Publish weekly schedule?',
            message: 'Published assignments become the official schedule visible to employees.',
            confirmText: 'Publish schedule',
        });
        if (!shouldPublish) return;
        try {
            setIsSaving(true);
            setPageError('');
            await employeeApi.publishShiftSchedule(weekStart);
            await loadData();
            showToast('Schedule published. Staff can now view their assigned shifts.');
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
                showToast('Shift created.');
            } else {
                await employeeApi.updateShift(shiftModal.shift.shiftId, payload);
                showToast('Shift updated.');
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
            title: 'Remove shift?',
            message: `${shift.shiftName} will be cancelled if it has assignment or registration history.`,
            confirmText: 'Remove shift',
        });
        if (!shouldDelete) return;
        try {
            setIsSaving(true);
            const result = await employeeApi.deleteShift(shift.shiftId);
            await loadData();
            showToast(result?.action === 'cancelled' ? 'Shift cancelled to preserve history.' : 'Shift deleted.');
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
                showToast('Registration note updated.');
            } else {
                await employeeApi.registerForShift({
                    shiftId: registrationModal.shift.shiftId,
                    workDate: registrationModal.workDate,
                    note: registrationNote.trim() || null,
                });
                showToast('Shift registered. Your request is pending manager review.');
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
            title: 'Cancel registration?',
            message: `Cancel your request for ${registration.shiftName} on ${registration.workDate}?`,
            confirmText: 'Cancel registration',
        });
        if (!shouldCancel) return;
        try {
            await employeeApi.cancelShiftRegistration(registration.registrationId);
            await loadData();
            showToast('Registration cancelled.');
        } catch (error) {
            showToast(error.message);
        }
    };

    const handleReviewRegistration = async (registration, status) => {
        try {
            setIsSaving(true);
            await employeeApi.reviewShiftRegistration(registration.registrationId, status);
            await loadData();
            showToast(`Registration ${status.toLowerCase()}.`);
        } catch (error) {
            showToast(error.message);
        } finally {
            setIsSaving(false);
        }
    };

    const tabs = isManager
        ? [
            { id: 'weekly', label: 'Weekly Schedule', icon: '📅' },
            { id: 'shifts', label: 'Shift Setup', icon: '⚙️' },
            { id: 'requests', label: `Registrations${registrations.filter((item) => item.status === 'Pending').length ? ` (${registrations.filter((item) => item.status === 'Pending').length})` : ''}`, icon: '📝' },
        ]
        : [
            { id: 'schedule', label: 'My Published Schedule', icon: '📅' },
            { id: 'register', label: 'Register Shift', icon: '✍️' },
        ];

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
                        ? 'Build the weekly roster independently from voluntary shift registrations, then publish it for staff.'
                        : 'View your published work schedule or volunteer for shifts that are open for registration.'}
                </p>
            </header>

            <div className="flex gap-5 overflow-x-auto border-b border-slate-200">
                {tabs.map((tab) => (
                    <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id)}
                        className={`inline-flex cursor-pointer items-center gap-2 whitespace-nowrap border-b-2 pb-3 text-xs font-bold transition ${
                            activeTab === tab.id ? 'border-[#081126] text-[#081126]' : 'border-transparent text-slate-400 hover:text-slate-700'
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
                    <button onClick={() => changeWeek(-1)} aria-label="Previous week" className="rounded-xl border border-slate-200 px-3 py-2 font-bold text-slate-700 hover:bg-slate-50">←</button>
                    <button onClick={() => setWeekStartDate(mondayOf(new Date()))} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">This week</button>
                    <button onClick={() => changeWeek(1)} aria-label="Next week" className="rounded-xl border border-slate-200 px-3 py-2 font-bold text-slate-700 hover:bg-slate-50">→</button>
                </div>
            </div>

            {isLoading ? (
                <div className="rounded-3xl border border-stone-200 bg-white p-12 text-center text-sm text-slate-500">Loading shift schedule…</div>
            ) : (
                <>
                    {activeTab === 'weekly' && isManager && (
                        <section className="space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div>
                                    <h2 className="font-serif text-xl font-bold text-[#081126]">Weekly Shift Assignment</h2>
                                    <p className="mt-1 text-xs text-slate-500">Assign active staff directly. Registrations are optional and do not limit scheduling.</p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className={`rounded-full px-3 py-2 text-[10px] font-black uppercase ${
                                        isDirty ? 'bg-amber-100 text-amber-800' :
                                            currentScheduleState === 'Published' ? 'bg-emerald-100 text-emerald-800' :
                                                currentScheduleState === 'Draft' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'
                                    }`}>{isDirty ? 'Unsaved changes' : currentScheduleState}</span>
                                    <button disabled={isSaving || !isDirty} onClick={handleSaveSchedule} className="rounded-xl bg-[#081126] px-4 py-2.5 text-xs font-bold text-[#DCC8A8] disabled:cursor-not-allowed disabled:opacity-40">
                                        {isSaving ? 'Saving…' : 'Save Schedule'}
                                    </button>
                                    <button disabled={isSaving || currentScheduleState !== 'Draft' || isDirty} onClick={handlePublishSchedule} className="rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">
                                        Publish Schedule
                                    </button>
                                </div>
                            </div>

                            {shifts.length === 0 ? (
                                <EmptyState message="Create a shift in Shift Setup before preparing the weekly schedule." />
                            ) : employees.length === 0 ? (
                                <EmptyState message="No active Staff or Kitchen employees are available in your department." />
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
                                                        const assignedIds = scheduleCells[key] ?? [];
                                                        const assignedEmployees = employees.filter((employee) => assignedIds.includes(employee.employeeId));
                                                        const availableEmployees = employees.filter((employee) => !assignedIds.includes(employee.employeeId));
                                                        return (
                                                            <td key={day.date} className="border-b border-r border-slate-200 p-2 align-top">
                                                                <div className="mb-2 flex flex-wrap gap-1">
                                                                    {assignedEmployees.map((employee) => (
                                                                        <span key={employee.employeeId} className="inline-flex max-w-full items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-semibold text-indigo-900">
                                                                            <span className="max-w-24 truncate">{employee.fullName}</span>
                                                                            <button
                                                                                aria-label={`Remove ${employee.fullName}`}
                                                                                onClick={() => updateScheduleCell(shift.shiftId, day.date, assignedIds.filter((id) => id !== employee.employeeId))}
                                                                                className="font-black text-indigo-500 hover:text-rose-600"
                                                                            >×</button>
                                                                        </span>
                                                                    ))}
                                                                    {assignedEmployees.length === 0 && <span className="block py-1 text-[10px] text-slate-400">No assignment</span>}
                                                                </div>
                                                                {assignedIds.length < shift.requiredStaff && availableEmployees.length > 0 && (
                                                                    <select
                                                                        aria-label={`Assign employee to ${shift.shiftName} on ${day.date}`}
                                                                        value=""
                                                                        onChange={(event) => {
                                                                            const id = Number(event.target.value);
                                                                            if (id) updateScheduleCell(shift.shiftId, day.date, [...assignedIds, id]);
                                                                        }}
                                                                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[10px] text-slate-700"
                                                                    >
                                                                        <option value="">+ Assign staff</option>
                                                                        {availableEmployees.map((employee) => <option key={employee.employeeId} value={employee.employeeId}>{employee.fullName} · {employee.roleName}</option>)}
                                                                    </select>
                                                                )}
                                                                <span className="mt-1 block text-right text-[9px] text-slate-400">{assignedIds.length}/{shift.requiredStaff}</span>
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

                    {activeTab === 'shifts' && isManager && (
                        <section className="space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div>
                                    <h2 className="font-serif text-xl font-bold text-[#081126]">Shift Setup</h2>
                                    <p className="mt-1 text-xs text-slate-500">Maintain reusable shift times, capacity, and voluntary registration availability.</p>
                                </div>
                                <button onClick={openCreateShift} className="rounded-xl bg-[#081126] px-4 py-2.5 text-xs font-bold text-[#DCC8A8]">+ Create Shift</button>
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
                                                        <button onClick={() => openEditShift(shift)} className="rounded-lg border border-slate-200 px-3 py-1.5 font-bold text-slate-700 hover:bg-slate-50">Edit</button>
                                                        <button onClick={() => handleDeleteShift(shift)} className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 font-bold text-rose-700 hover:bg-rose-100">Delete</button>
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

                    {activeTab === 'requests' && isManager && (
                        <section className="space-y-4">
                            <div>
                                <h2 className="font-serif text-xl font-bold text-[#081126]">Staff Shift Registrations</h2>
                                <p className="mt-1 text-xs text-slate-500">Review voluntary requests separately; approving a request does not assign a shift.</p>
                            </div>
                            <RegistrationList
                                registrations={registrations}
                                manager
                                isSaving={isSaving}
                                onReview={handleReviewRegistration}
                            />
                        </section>
                    )}

                    {activeTab === 'schedule' && canRegister && (
                        <section className="space-y-4">
                            <div>
                                <h2 className="font-serif text-xl font-bold text-[#081126]">My Published Schedule</h2>
                                <p className="mt-1 text-xs text-slate-500">Only manager-published assignments are shown here.</p>
                            </div>
                            <PublishedSchedule assignments={assignments} weekDays={weekDays} />
                        </section>
                    )}

                    {activeTab === 'register' && canRegister && (
                        <section className="space-y-5">
                            <div>
                                <h2 className="font-serif text-xl font-bold text-[#081126]">Register for an Open Shift</h2>
                                <p className="mt-1 text-xs text-slate-500">Registrations are optional requests for special dates and remain separate from your assigned schedule.</p>
                            </div>
                            {shifts.length === 0 ? (
                                <EmptyState message="There are no shifts open for registration. Check back when a manager opens registration." />
                            ) : (
                                <div className="grid gap-3 lg:grid-cols-2">
                                    {weekDays.flatMap((day) => shifts.map((shift) => {
                                        const registration = registrationsByShiftDate.get(assignmentKey(shift.shiftId, day.date));
                                        const canEdit = registration?.status === 'Pending';
                                        return (
                                            <div key={`${day.date}-${shift.shiftId}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                                                <div>
                                                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{day.label} · {day.displayDate}</p>
                                                    <p className="mt-1 font-bold text-slate-900">{shift.shiftName}</p>
                                                    <p className="mt-1 font-mono text-xs text-slate-500">{formatTime(shift.startTime)} – {formatTime(shift.endTime)}</p>
                                                    {registration && <p className="mt-2 text-[10px] font-bold text-indigo-700">Request: {registration.status}{registration.note ? ` · ${registration.note}` : ''}</p>}
                                                </div>
                                                <div className="flex gap-2">
                                                    {!registration || ['Cancelled', 'Rejected'].includes(registration.status) ? (
                                                        <button onClick={() => openRegistration(shift, day.date)} className="rounded-xl bg-[#081126] px-3 py-2 text-[10px] font-bold text-[#DCC8A8]">Register</button>
                                                    ) : (
                                                        <>
                                                            {canEdit && <button onClick={() => openRegistration(shift, day.date, registration)} className="rounded-xl border border-slate-200 px-3 py-2 text-[10px] font-bold text-slate-700">Edit note</button>}
                                                            {['Pending', 'Approved'].includes(registration.status) && <button onClick={() => handleCancelRegistration(registration)} className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[10px] font-bold text-rose-700">Cancel</button>}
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
                            <button type="button" onClick={() => setShiftModal(null)} className="rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-700">Cancel</button>
                            <button disabled={isSaving} className="rounded-xl bg-[#081126] px-5 py-2.5 text-xs font-bold text-[#DCC8A8] disabled:opacity-50">{isSaving ? 'Saving…' : 'Save shift'}</button>
                        </div>
                    </form>
                </Modal>
            )}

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
                            <button type="button" onClick={() => setRegistrationModal(null)} className="rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-700">Close</button>
                            <button disabled={isSaving} className="rounded-xl bg-[#081126] px-5 py-2.5 text-xs font-bold text-[#DCC8A8] disabled:opacity-50">{isSaving ? 'Saving…' : 'Submit request'}</button>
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
                    <button onClick={onClose} aria-label="Close dialog" className="rounded-lg px-2 py-1 font-bold text-slate-400 hover:bg-slate-100">×</button>
                </div>
                {children}
            </div>
        </div>
    );
}

function RegistrationList({ registrations, manager = false, isSaving = false, onReview }) {
    if (registrations.length === 0) return <EmptyState message="No shift registration requests for this week." />;
    return (
        <div className="overflow-x-auto rounded-3xl border border-stone-200 bg-white shadow-sm">
            <table className="w-full min-w-[720px] text-xs">
                <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wider text-slate-400">
                    <tr>{[...(manager ? ['Employee'] : []), 'Shift', 'Date & time', 'Status', 'Note', ...(manager ? ['Decision'] : [])].map((heading) => <th key={heading} className="px-4 py-3">{heading}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                    {registrations.map((registration) => (
                        <tr key={registration.registrationId}>
                            {manager && <td className="px-4 py-3 font-semibold text-slate-800">{registration.employeeName}</td>}
                            <td className="px-4 py-3 font-bold text-slate-900">{registration.shiftName}</td>
                            <td className="px-4 py-3 text-slate-600">{registration.workDate} · {formatTime(registration.startTime)}–{formatTime(registration.endTime)}</td>
                            <td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${
                                registration.status === 'Approved' ? 'bg-emerald-100 text-emerald-800' :
                                    registration.status === 'Rejected' || registration.status === 'Cancelled' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                            }`}>{registration.status}</span></td>
                            <td className="max-w-48 px-4 py-3 text-slate-500">{registration.note || '—'}</td>
                            {manager && (
                                <td className="px-4 py-3">
                                    {registration.status === 'Pending' ? (
                                        <div className="flex gap-2">
                                            <button disabled={isSaving} onClick={() => onReview(registration, 'Approved')} className="rounded-lg bg-emerald-700 px-2.5 py-1.5 font-bold text-white disabled:opacity-50">Approve</button>
                                            <button disabled={isSaving} onClick={() => onReview(registration, 'Rejected')} className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 font-bold text-rose-700 disabled:opacity-50">Reject</button>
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

function PublishedSchedule({ assignments, weekDays }) {
    const published = assignments.filter((assignment) => assignment.status === 'Published');
    if (published.length === 0) return <EmptyState message="No published assignments for this week yet. Your manager will publish the official schedule here." />;

    return (
        <div className="overflow-x-auto rounded-3xl border border-stone-200 bg-white shadow-sm">
            <table className="w-full min-w-[680px] text-xs">
                <thead className="bg-[#fff8e7] text-left text-slate-700">
                    <tr><th className="px-5 py-3">Day</th><th className="px-5 py-3">Shift</th><th className="px-5 py-3">Time</th><th className="px-5 py-3">Status</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                    {published.map((assignment) => {
                        const day = weekDays.find((item) => item.date === assignment.workDate);
                        return (
                            <tr key={assignment.assignmentId}>
                                <td className="px-5 py-4 font-bold text-slate-900">{day?.label ?? assignment.workDate} · {day?.displayDate}</td>
                                <td className="px-5 py-4 font-semibold text-slate-800">{assignment.shiftName}</td>
                                <td className="px-5 py-4 font-mono text-slate-600">{formatTime(assignment.startTime)} – {formatTime(assignment.endTime)}</td>
                                <td className="px-5 py-4"><span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-bold text-emerald-800">Published</span></td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}
