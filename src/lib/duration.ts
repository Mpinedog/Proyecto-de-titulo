// 27-sep-2026: duraciones legibles en español ("56 s", "3,8 min", "1 h 12 min").
// Sin dependencias de servidor: la usan páginas de cliente y de servidor.
export function formatDuration(ms: number | null | undefined): string {
    if (ms == null || !Number.isFinite(ms)) return "—";
    const s = ms / 1000;
    if (s < 60) return `${Math.round(s)} s`;
    const min = s / 60;
    if (min < 60) return `${min.toFixed(1).replace(".", ",")} min`;
    const h = Math.floor(min / 60);
    return `${h} h ${Math.round(min - h * 60)} min`;
}
