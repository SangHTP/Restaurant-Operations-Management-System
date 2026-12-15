import { API_BASE_URL } from './authApi';

async function request(path, options = {}) {
    let response;
    try {
        response = await fetch(`${API_BASE_URL}${path}`, {
            ...options,
            credentials: 'include',
            headers: {
                ...(options.body ? { 'Content-Type': 'application/json' } : {}),
                ...options.headers,
            },
        });
    } catch {
        throw new Error('Unable to connect to the employee service. Check that the API is running.');
    }

    if (!response.ok) {
        let message = `Employee request failed (${response.status}).`;
        try {
            const body = await response.json();
            const validationMessages = Object.values(body.errors ?? {}).flat().filter(Boolean).join(' ');
            message = body.message || validationMessages || body.title || message;
        } catch {
            // Keep the HTTP status message when the response is not JSON.
        }
        throw new Error(message);
    }

    if (response.status === 204) return null;
    return response.json();
}

export const employeeApi = {
    getEmployees: (filters = {}) => {
        const query = new URLSearchParams();
        Object.entries(filters).forEach(([key, value]) => {
            if (value && value !== 'All') query.set(key, value);
        });
        const suffix = query.size ? `?${query.toString()}` : '';
        return request(`/employees${suffix}`);
    },
    getEmployee: (id) => request(`/employees/${encodeURIComponent(id)}`),
    createEmployee: (employee) => request('/employees', {
        method: 'POST',
        body: JSON.stringify(employee),
    }),
    updateEmployee: (id, employee) => request(`/employees/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(employee),
    }),
    deleteEmployee: (id) => request(`/employees/${encodeURIComponent(id)}`, {
        method: 'DELETE',
    }),
    assignRole: (id, roleName) => request(`/employees/${encodeURIComponent(id)}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ roleName }),
    }),
    getRoles: () => request('/employee-roles'),
    getDepartments: () => request('/departments'),
    getShifts: () => request('/shifts'),
    createShift: (shift) => request('/shifts', {
        method: 'POST',
        body: JSON.stringify(shift),
    }),
    updateShift: (id, shift) => request(`/shifts/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(shift),
    }),
    deleteShift: (id) => request(`/shifts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
    }),
    getShiftEmployees: () => request('/shift-employees'),
    getShiftSchedule: (weekStart) => request(`/shift-schedules?weekStart=${encodeURIComponent(weekStart)}`),
    saveShiftSchedule: (weekStart, assignments) => request(`/shift-schedules/${encodeURIComponent(weekStart)}`, {
        method: 'PUT',
        body: JSON.stringify({ assignments }),
    }),
    publishShiftSchedule: (weekStart) => request(`/shift-schedules/${encodeURIComponent(weekStart)}/publish`, {
        method: 'POST',
    }),
    getShiftRegistrations: (from, to) => request(`/shift-registrations?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
    registerForShift: (registration) => request('/shift-registrations', {
        method: 'POST',
        body: JSON.stringify(registration),
    }),
    updateShiftRegistration: (id, note) => request(`/shift-registrations/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify({ note }),
    }),
    cancelShiftRegistration: (id) => request(`/shift-registrations/${encodeURIComponent(id)}`, {
        method: 'DELETE',
    }),
    reviewShiftRegistration: (id, status, areaId = null) => request(`/shift-registrations/${encodeURIComponent(id)}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ status, areaId }),
    }),
    getShiftAreas: () => request('/shift-areas'),
};
