import { NextRequest, NextResponse } from "next/server";
import { writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { getSession } from "@/lib/auth";

export async function POST(request: NextRequest) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
    }

    try {
        const formData = await request.formData();
        const file = formData.get("file") as File | null;
        const evaluationId = formData.get("evaluationId")?.toString().replace(/[^a-zA-Z0-9\-_]/g, "") || "general";

        if (!file || file.size === 0) {
            return NextResponse.json({ success: false, error: "Archivo vacío o ausente" }, { status: 400 });
        }

        const uploadDir = join(process.cwd(), "public", "uploads", evaluationId);
        await mkdir(uploadDir, { recursive: true });

        // Keep original name but strip characters that are unsafe in paths
        const safeName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, "_");
        const filePath = join(uploadDir, safeName);

        const bytes = await file.arrayBuffer();
        await writeFile(filePath, Buffer.from(bytes));

        return NextResponse.json({ success: true, url: `/uploads/${evaluationId}/${safeName}` });
    } catch (e) {
        console.error("Upload error:", e);
        return NextResponse.json({ success: false, error: "Error al guardar el archivo" }, { status: 500 });
    }
}
