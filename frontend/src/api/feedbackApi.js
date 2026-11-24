const API_BASE_URL =
    import.meta.env.VITE_API_BASE_URL || 'http://localhost:5249/api';

async function request(path, options = {}) {
    const response = await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        credentials: 'include',
        headers: {
            'Content-Type': 'application/json',
            ...(options.headers || {}),
        },
    });

    if (!response.ok) {
        let message = `API Error (${response.status})`;
        try {
            const body = await response.json();
            message = body.message || body.title || message;
            if (body.detail) message += ` - ${body.detail}`;
        } catch {
            // Non-JSON response
        }
        throw new Error(message);
    }

    if (response.status === 204) return null;
    return response.json();
}

function buildQuery(params = {}) {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, val]) => {
        if (val !== undefined && val !== null && val !== '') {
            query.set(key, val);
        }
    });
    const qs = query.toString();
    return qs ? `?${qs}` : '';
}

export const feedbackApi = {
    // UC-52: Get feedback list
    getFeedbacks: (filter = {}) => request(`/Feedback${buildQuery(filter)}`),

    // UC-53: Get feedback detail
    getFeedback: (id) => request(`/Feedback/${id}`),

    // UC-51: Submit feedback (Customer after dining)
    submitFeedback: (payload) =>
        request('/Feedback/submit', {
            method: 'POST',
            body: JSON.stringify(payload),
        }),

    // UC-54: Create feedback
    createFeedback: (payload) =>
        request('/Feedback', {
            method: 'POST',
            body: JSON.stringify(payload),
        }),

    // UC-55: Update feedback
    updateFeedback: (id, payload) =>
        request(`/Feedback/${id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
        }),

    // UC-56: Delete feedback
    deleteFeedback: (id) =>
        request(`/Feedback/${id}`, {
            method: 'DELETE',
        }),

    // UC-57: Reply to feedback
    replyFeedback: (id, payload) =>
        request(`/Feedback/${id}/replies`, {
            method: 'POST',
            body: JSON.stringify(payload),
        }),

    // UC-58: Hide feedback
    hideFeedback: (id, hiddenReason) =>
        request(`/Feedback/${id}/hide`, {
            method: 'PUT',
            body: JSON.stringify({ hiddenReason }),
        }),

    // UC-58: Unhide feedback
    unhideFeedback: (id) =>
        request(`/Feedback/${id}/unhide`, {
            method: 'PUT',
        }),
};

export default feedbackApi;
