const API_BASE_URL =
    import.meta.env.VITE_API_BASE_URL || 'http://localhost:5249/api';

async function request(path, options = {}) {
    const isExport = options.isExport;
    const { isExport: _, ...fetchOptions } = options;

    const response = await fetch(`${API_BASE_URL}${path}`, {
        ...fetchOptions,
        headers: {
            ...(!isExport ? { 'Content-Type': 'application/json' } : {}),
            ...(fetchOptions.headers || {}),
        },
    });

    if (!response.ok) {
        let message = `API Error (${response.status})`;
        try {
            const body = await response.json();
            message = body.message || body.title || message;
            if (body.detail) message += ` - ${body.detail}`;
        } catch {
            // Non-JSON error
        }
        throw new Error(message);
    }

    if (response.status === 204) return null;
    if (isExport || response.headers.get('content-type')?.includes('text/csv')) {
        return response.blob();
    }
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

export function getDashboard() {
    return request('/reports/dashboard');
}

export function getRevenueReport(filter = {}) {
    return request(`/reports/revenue${buildQuery(filter)}`);
}

export function getBestSellers(filter = {}) {
    return request(`/reports/dishes/best-sellers${buildQuery(filter)}`);
}

export function getWorstSellers(filter = {}) {
    return request(`/reports/dishes/worst-sellers${buildQuery(filter)}`);
}

export function getOrderStatistics(filter = {}) {
    return request(`/reports/orders${buildQuery(filter)}`);
}

export function getTableUsage(filter = {}) {
    return request(`/reports/tables${buildQuery(filter)}`);
}

export function getDailyFoodQuantities(date) {
    const filter = date ? { date } : {};
    return request(`/reports/daily-food-quantities${buildQuery(filter)}`);
}

export function getServiceStatus(filter = {}) {
    return request(`/reports/service-status${buildQuery(filter)}`);
}

export function getEmployeePerformance(filter = {}) {
    return request(`/reports/employee-performance${buildQuery(filter)}`);
}

export function getPromotionEffectiveness(filter = {}) {
    return request(`/reports/promotion-effectiveness${buildQuery(filter)}`);
}

export function exportReport(payload) {
    return request('/reports/export', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        isExport: true,
    });
}

export const reportApi = {
    getDashboard,
    getRevenueReport,
    getBestSellers,
    getWorstSellers,
    getOrderStatistics,
    getTableUsage,
    getDailyFoodQuantities,
    getServiceStatus,
    getEmployeePerformance,
    getPromotionEffectiveness,
    exportReport,
};

export default reportApi;
