export const TABLE_STATUSES = {
    AVAILABLE: 'Available',
    OCCUPIED: 'Occupied',
    RESERVED: 'Reserved',
    CLEANING: 'Cleaning',
};

export const STATUS_STYLES = {
    Available: { bg: 'bg-emerald-500', border: 'border-emerald-400', text: 'text-emerald-700', light: 'bg-emerald-50', dot: '🟢' },
    Occupied: { bg: 'bg-rose-500', border: 'border-rose-400', text: 'text-rose-700', light: 'bg-rose-50', dot: '🔴' },
    Reserved: { bg: 'bg-amber-500', border: 'border-amber-400', text: 'text-amber-700', light: 'bg-amber-50', dot: '🟡' },
    Cleaning: { bg: 'bg-sky-400', border: 'border-sky-300', text: 'text-sky-700', light: 'bg-sky-50', dot: '🔵' },
};
