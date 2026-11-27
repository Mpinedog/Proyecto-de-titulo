import { after, NextRequest, NextResponse } from "next/server";
import { isValidJobKey, kickJob, processNext } from "@/lib/gradingJobs";

// 27-nov-2026: corrige UNA entrega de un trabajo de corrección y, si quedan,
// se vuelve a llamar para la siguiente (ver src/lib/gradingJobs.ts). Solo la
// llama el propio servidor: exige la clave derivada de SESSION_SECRET. Responde
// de inmediato y corrige en after(), así quien la llamó no queda esperando.

export const maxDuration = 300;

export async function POST(request: NextRequest, context: { params: Promise<{ jobId: string }> }) {
    const { jobId } = await context.params;
    if (!isValidJobKey(jobId, request.headers.get("x-grading-job-key"))) {
        return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
    }
    const origin = request.nextUrl.origin;
    after(async () => {
        try {
            if (await processNext(jobId)) await kickJob(origin, jobId);
        } catch (e) {
            console.error("[gradingJobs] error al procesar", jobId, e);
        }
    });
    return NextResponse.json({ success: true }, { status: 202 });
}
