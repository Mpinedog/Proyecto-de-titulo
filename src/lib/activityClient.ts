// 27-nov-2026: avisa al registro de actividad de algo que pasó en el navegador
// (exportar a Excel). No espera la respuesta ni muestra errores: es solo registro.
export function reportActivity(action: "export.excel", target: { courseId?: string; assessmentId?: string; rows?: number }): void {
    try {
        void fetch("/api/activity", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action, ...target }),
            keepalive: true,
        }).catch(() => null);
    } catch {
        // sin registro, la exportación igual se hizo
    }
}
