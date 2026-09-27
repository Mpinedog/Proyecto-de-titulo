// 27-sep-2026: `STAGE=dev` desactiva el login (entra como ADMIN) y los
// límites de uso de IA. Solo se respeta fuera de producción: si alguien
// despliega con `STAGE=dev` puesto por error, se ignora y se avisa en el log
// en vez de dejar la app abierta.

let warned = false;

export function isDevStage(): boolean {
    if (process.env.STAGE !== "dev") return false;
    if (process.env.NODE_ENV === "production") {
        if (!warned) {
            console.error("[stage] STAGE=dev está puesto en producción: se ignora (login y límites de IA siguen activos).");
            warned = true;
        }
        return false;
    }
    return true;
}
