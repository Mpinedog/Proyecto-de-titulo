import type { Prisma } from "@prisma/client";

// 27-sep-2026: reglas para cuando una corrección deja de corresponder a lo
// que se ve en pantalla — porque se subió otro archivo para la misma entrega
// o porque la IA volvió a corregir. Antes la nota final auditada quedaba
// pegada al Grading y, como las vistas muestran `finalGrade ?? aiGrade`,
// tapaba el resultado nuevo sin que nadie lo notara.

type Tx = Prisma.TransactionClient;

/**
 * Si la corrección vigente tiene una auditoría humana (nota final editada,
 * auditada o publicada), la copia a la última GradingVersion antes de que se
 * borre, para no perder en el historial lo que decidió el profesor. Si la
 * nota se puso a mano sin ninguna corrección de IA (no hay versiones), se
 * crea una versión "humano" para guardarla.
 */
export async function archiveHumanAudit(tx: Tx, gradingId: string, submissionFileUrl: string | null): Promise<void> {
    const grading = await tx.grading.findUnique({
        where: { id: gradingId },
        select: {
            status: true,
            aiTotalScore: true,
            aiGrade: true,
            aiGeneralFeedback: true,
            finalTotalScore: true,
            finalGrade: true,
            finalGeneralFeedback: true,
            auditedById: true,
            gradingDetails: { select: { rubricCriteriaId: true, aiScore: true, aiFeedback: true, finalScore: true, finalFeedback: true } },
        },
    });
    if (!grading) return;

    const wasAudited =
        grading.status === "HUMAN_AUDITED" || grading.status === "PUBLISHED" || grading.finalTotalScore !== null;
    if (!wasAudited) return;

    const audit = {
        auditedTotalScore: grading.finalTotalScore ?? grading.aiTotalScore,
        auditedGrade: grading.finalGrade ?? grading.aiGrade,
        auditedStatus: grading.status,
        auditedById: grading.auditedById,
    };

    const latest = await tx.gradingVersion.findFirst({
        where: { gradingId },
        orderBy: { versionNumber: "desc" },
        select: { id: true },
    });
    // 13-dic-2026: también la revisión de cada pregunta (puntaje y comentario
    // que cambió el profesor), en el desglose de la versión.
    const reviewed = grading.gradingDetails.filter((d) => d.finalScore !== null || d.finalFeedback !== null);
    if (latest) {
        await tx.gradingVersion.update({ where: { id: latest.id }, data: audit });
        for (const d of reviewed) {
            await tx.gradingVersionDetail.updateMany({
                where: { versionId: latest.id, rubricCriteriaId: d.rubricCriteriaId },
                data: { auditedScore: d.finalScore, auditedFeedback: d.finalFeedback },
            });
        }
        return;
    }

    await tx.gradingVersion.create({
        data: {
            gradingId,
            versionNumber: 1,
            modelUsed: "humano",
            submissionFileUrlUsed: submissionFileUrl,
            totalScore: audit.auditedTotalScore,
            grade: audit.auditedGrade,
            generalFeedback: grading.finalGeneralFeedback ?? grading.aiGeneralFeedback,
            ...audit,
            details: {
                create: grading.gradingDetails.map((d) => ({
                    rubricCriteriaId: d.rubricCriteriaId,
                    score: d.finalScore ?? d.aiScore,
                    feedback: d.finalFeedback ?? d.aiFeedback,
                    auditedScore: d.finalScore,
                    auditedFeedback: d.finalFeedback,
                })),
            },
        },
    });
}

/**
 * Se subió otro archivo para una entrega que ya estaba corregida: la
 * corrección anterior ya no corresponde al examen guardado. Se archiva la
 * auditoría, se borra el resultado vigente y la entrega vuelve a PENDING
 * (queda en la cola de "Calificar con IA"). Las GradingVersion anteriores se
 * conservan como historial.
 */
export async function resetGradingForNewFile(tx: Tx, gradingId: string, previousFileUrl: string | null): Promise<void> {
    await archiveHumanAudit(tx, gradingId, previousFileUrl);
    await tx.gradingDetail.deleteMany({ where: { gradingId } });
    await tx.grading.update({
        where: { id: gradingId },
        data: {
            status: "PENDING",
            aiTotalScore: 0,
            aiGrade: null,
            aiGeneralFeedback: "",
            confidenceScore: 0,
            finalTotalScore: null,
            finalGrade: null,
            finalGeneralFeedback: null,
            auditedById: null,
        },
    });
}

