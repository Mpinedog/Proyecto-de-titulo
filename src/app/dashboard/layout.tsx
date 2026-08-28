"use client";
import { Header, Sidebar, Footer } from "@/components/layout";

export default function DashboardLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <div className="app-shell d-flex flex-column">
            <Header />
            <div className="d-flex flex-grow-1">
                <Sidebar />
                <main className="flex-grow-1 p-3 p-md-4">
                    {children}
                </main>
            </div>
            <Footer />
        </div>
    );
}
