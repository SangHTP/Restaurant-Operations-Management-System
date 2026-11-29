const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5249/api').replace(/\/$/, '');

async function request(path, options) {
    const response = await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        credentials: options?.credentials || 'include',
        headers: {
            ...(options?.body ? { 'Content-Type': 'application/json' } : {}),
            ...options?.headers,
        },
    });

    if (!response.ok) {
        const responseText = await response.text();
        let message = responseText;
        try {
            const body = JSON.parse(responseText);
            const validationErrors = Object.values(body.errors ?? {})
                .flat()
                .filter(Boolean);
            message = [
                body.message || body.title,
                ...validationErrors,
            ].filter(Boolean).join(' ');
            if (!message) message = JSON.stringify(body);
        } catch {
            // Keep plain-text API errors readable.
        }
        const error = new Error(message || `Request failed (${response.status})`);
        error.status = response.status;
        throw error;
    }

    if (response.status === 204) return null;
    return response.json();
}

export const customerReservationsApi = {
    list: () => request('/customer-reservations'),
    create: (data) => request('/customer-reservations', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    cancel: (id) => request(`/customer-reservations/${id}/cancel`, {
        method: 'PATCH',
    }),
    cancelByStaff: (id) => request(`/customer-reservations/${id}/staff-cancel`, {
        method: 'PATCH',
        credentials: 'include',
    }),
};

export const reservationManagementApi = {
    list: () => request('/reservations'),
    tables: () => request('/reservations/tables'),
    create: (data) => request('/reservations', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    update: (id, data) => request(`/reservations/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
    updateStatus: (id, status) => request(`/reservations/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
    }),
    cancel: (id) => request(`/customer-reservations/${id}/staff-cancel`, {
        method: 'PATCH',
    }),
};

export const reservationFeedbackApi = {
    list: () => request('/reservation-feedback'),
    submit: (data) => request('/reservation-feedback', {
        method: 'POST',
        body: JSON.stringify(data),
    }),
    update: (id, data) => request(`/reservation-feedback/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    }),
};
