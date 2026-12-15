export const API_BASE_URL =
    import.meta.env.VITE_API_BASE_URL || "http://localhost:5249/api";

async function readResponse(response) {
    const text = await response.text();
    let data = null;

    if (text) {
        try {
            data = JSON.parse(text);
        } catch {
            data = { message: text };
        }
    }

    if (!response.ok) {
        throw new Error(
            data?.message ||
            data?.title ||
            `Request failed (HTTP ${response.status})`
        );
    }

    return data;
}

export async function getCustomerReservations() {
    return readResponse(await fetch(`${API_BASE_URL}/customer-reservations`, {
        credentials: "include",
    }));
}

export async function createCustomerReservation({
    numberOfGuests,
    reservationTime,
    tableID,
    preorderItems = [],
}) {
    return readResponse(await fetch(`${API_BASE_URL}/customer-reservations`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            numberOfGuests: Number(numberOfGuests),
            reservationTime,
            tableID: tableID ? Number(tableID) : null,
            preorderItems,
        }),
    }));
}

export async function cancelCustomerReservation(reservationId) {
    return readResponse(await fetch(
        `${API_BASE_URL}/customer-reservations/${reservationId}/cancel`,
        {
            method: "PATCH",
            credentials: "include",
        }
    ));
}

export async function getBookedTables(reservationTime) {
    if (!reservationTime) return [];
    return readResponse(await fetch(
        `${API_BASE_URL}/customer-reservations/booked-tables?reservationTime=${encodeURIComponent(reservationTime)}`,
        { credentials: "include" }
    ));
}
