"use client";
import { Header, Sidebar, Footer } from "@/components/layout";
import { ImpersonationBanner } from "@/components/layout/ImpersonationBanner";

export default function DashboardLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <div className="app-shell d-flex flex-column">
            <ImpersonationBanner />
            <Header />
            <div className="d-flex flex-grow-1 app-shell-body">
                <Sidebar />
                <main className="flex-grow-1 app-main">
                    {children}
                </main>
            </div>
            <Footer />
        </div>
    );
}
