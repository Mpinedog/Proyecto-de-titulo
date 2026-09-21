import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import Link from "next/link";
import { GraduationCap, LogOut } from "lucide-react";

export default async function StudentLayout({ children }: { children: React.ReactNode }) {
    const session = await getSession();
    // 10-sep-2026: el ADMIN también puede entrar al portal del estudiante
    // (para probar ese flujo con su propia cuenta), no solo un rol STUDENT.
    if (!session || (session.role !== "STUDENT" && session.role !== "ADMIN")) redirect("/login");

    return (
        <div className="app-shell d-flex flex-column min-vh-100">
            <header className="app-navbar sticky-top">
                <div className="container-fluid px-4 py-3 d-flex justify-content-between align-items-center">
                    <div className="d-flex align-items-center gap-3">
                        <span className="fw-bold fs-4 app-title-gradient">ExamAI</span>
                        <span className="text-secondary small d-none d-md-inline">Portal del Estudiante</span>
                    </div>
                    <div className="d-flex align-items-center gap-3">
                        <div className="d-flex align-items-center gap-2">
                            <div className="rounded-circle bg-primary-subtle text-primary d-inline-flex align-items-center justify-content-center" style={{ width: 30, height: 30 }}>
                                <GraduationCap size={14} />
                            </div>
                            <span className="small fw-medium d-none d-md-inline">{session.name}</span>
                        </div>
                        <form action="/api/auth/logout" method="POST">
                            <button type="submit" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1">
                                <LogOut size={14} /> Salir
                            </button>
                        </form>
                    </div>
                </div>
            </header>

            <main className="flex-grow-1 container py-4">
                {children}
            </main>

            <footer className="py-3 border-top bg-white">
                <div className="container text-center text-secondary small">
                    © 2026 ExamAI. <Link href="/login" className="text-decoration-none text-secondary">Cambiar cuenta</Link>
                </div>
            </footer>
        </div>
    );
}
