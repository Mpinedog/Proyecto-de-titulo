"use client";
import React from "react";

/* ============================================================================
   Componentes comunes de UI.
   Ver src/app/globals.css para los tokens y las clases .app-* que usan.
   ========================================================================== */

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: "primary" | "secondary" | "outlined" | "ghost" | "danger" | "success";
    size?: "sm" | "md" | "lg";
    icon?: React.ReactNode;
    isLoading?: boolean;
    children: React.ReactNode;
}

export function Button({
    variant = "primary",
    size = "md",
    icon,
    isLoading,
    disabled,
    className = "",
    ...props
}: ButtonProps) {
    const variantMap = {
        primary: "btn-primary",
        secondary: "btn-outline-secondary",
        outlined: "btn-outline-primary",
        ghost: "btn-link text-decoration-none",
        danger: "btn-outline-danger",
        success: "btn-success",
    };

    const sizeMap = {
        sm: "btn-sm",
        md: "",
        lg: "btn-lg",
    };

    return (
        <button
            disabled={disabled || isLoading}
            className={`btn ${variantMap[variant]} ${sizeMap[size]} d-inline-flex align-items-center justify-content-center gap-2 ${className}`}
            {...props}
        >
            {isLoading && (
                <span className="spinner-border spinner-border-sm" aria-hidden="true" />
            )}
            {!isLoading && icon}
            {props.children}
        </button>
    );
}

interface CardProps {
    children: React.ReactNode;
    className?: string;
    hover?: boolean;
    padding?: "none" | "sm" | "md" | "lg";
}

export function Card({ children, className = "", hover = true, padding = "md" }: CardProps) {
    const padMap = { none: "p-0", sm: "p-3", md: "p-4", lg: "p-4 p-xl-5" };
    return (
        <div className={`card app-card ${hover ? "h-100" : ""} ${className}`}>
            <div className={`card-body ${padMap[padding]}`}>
                {children}
            </div>
        </div>
    );
}

/* Panel con encabezado propio: título a la izquierda, acciones a la derecha.
   `flush` deja el cuerpo sin padding, para meterle una tabla de borde a borde. */
interface PanelProps {
    title?: React.ReactNode;
    description?: React.ReactNode;
    actions?: React.ReactNode;
    children: React.ReactNode;
    flush?: boolean;
    className?: string;
}

export function Panel({ title, description, actions, children, flush = false, className = "" }: PanelProps) {
    return (
        <section className={`app-panel ${className}`}>
            {(title || actions) && (
                <div className="app-panel-head">
                    <div className="tw:min-w-0">
                        {title && <h2 className="app-panel-title">{title}</h2>}
                        {description && <p className="mb-0 mt-1 text-secondary small">{description}</p>}
                    </div>
                    {actions && <div className="d-flex align-items-center gap-2 flex-shrink-0">{actions}</div>}
                </div>
            )}
            <div className={flush ? "app-panel-body-flush" : "app-panel-body"}>{children}</div>
        </section>
    );
}

/* Encabezado de pantalla: título, bajada y acciones. */
interface PageHeaderProps {
    title: React.ReactNode;
    subtitle?: React.ReactNode;
    eyebrow?: React.ReactNode;
    actions?: React.ReactNode;
    className?: string;
}

export function PageHeader({ title, subtitle, eyebrow, actions, className = "" }: PageHeaderProps) {
    return (
        <header className={`app-page-head ${className}`}>
            <div className="tw:min-w-0">
                {eyebrow && <div className="app-eyebrow mb-1">{eyebrow}</div>}
                <h1 className="app-page-title">{title}</h1>
                {subtitle && <p className="app-page-subtitle">{subtitle}</p>}
            </div>
            {actions && <div className="d-flex align-items-center gap-2 flex-shrink-0">{actions}</div>}
        </header>
    );
}

/* Título de sección dentro de una pantalla, con acción opcional al costado. */
interface SectionHeaderProps {
    title: React.ReactNode;
    count?: number;
    action?: React.ReactNode;
    icon?: React.ReactNode;
    className?: string;
}

export function SectionHeader({ title, count, action, icon, className = "" }: SectionHeaderProps) {
    return (
        <div className={`d-flex justify-content-between align-items-center gap-3 mb-3 ${className}`}>
            <h2 className="h6 app-section-title mb-0 d-flex align-items-center gap-2">
                {icon}
                {title}
                {typeof count === "number" && count > 0 && (
                    <span className="badge text-bg-secondary">{count}</span>
                )}
            </h2>
            {action}
        </div>
    );
}

/* Tarjeta de métrica para las filas de indicadores. */
interface StatCardProps {
    label: React.ReactNode;
    value: React.ReactNode;
    hint?: React.ReactNode;
    icon?: React.ReactNode;
    tone?: "brand" | "success" | "warning" | "info" | "neutral";
}

export function StatCard({ label, value, hint, icon, tone = "brand" }: StatCardProps) {
    const toneClass = {
        brand: "",
        success: "app-metric-icon-success",
        warning: "app-metric-icon-warning",
        info: "app-metric-icon-info",
        neutral: "app-metric-icon-neutral",
    }[tone];

    return (
        <div className="app-metric">
            {icon && <span className={`app-metric-icon ${toneClass}`}>{icon}</span>}
            <div className="tw:min-w-0">
                <p className="app-metric-label">{label}</p>
                <p className="app-metric-value">{value}</p>
                {hint && <p className="app-metric-hint">{hint}</p>}
            </div>
        </div>
    );
}

/* Estado vacío consistente en toda la app. */
interface EmptyStateProps {
    icon?: React.ReactNode;
    title: React.ReactNode;
    description?: React.ReactNode;
    action?: React.ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
    return (
        <div className="app-empty">
            {icon && <div className="app-empty-icon">{icon}</div>}
            <p className="app-empty-title">{title}</p>
            {description && <p className="app-empty-text">{description}</p>}
            {action}
        </div>
    );
}

/* Píldora de estado con punto de color. */
interface StatusPillProps {
    tone?: "brand" | "success" | "warning" | "danger" | "info" | "neutral";
    children: React.ReactNode;
    dot?: boolean;
    className?: string;
}

export function StatusPill({ tone = "neutral", children, dot = true, className = "" }: StatusPillProps) {
    const toneClass = {
        brand: "bg-primary-subtle text-primary-emphasis",
        success: "bg-success-subtle text-success-emphasis",
        warning: "bg-warning-subtle text-warning-emphasis",
        danger: "bg-danger-subtle text-danger-emphasis",
        info: "bg-info-subtle text-info-emphasis",
        neutral: "bg-secondary-subtle text-secondary-emphasis",
    }[tone];

    return (
        <span className={`app-soft-badge ${toneClass} ${className}`}>
            {dot && <span className="app-dot" aria-hidden="true" />}
            {children}
        </span>
    );
}

/* Iniciales de una persona, para las listas y el pie del sidebar. */
export function Avatar({ name, className = "" }: { name?: string | null; className?: string }) {
    const initials = (name ?? "")
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() ?? "")
        .join("") || "?";
    return <span className={`app-avatar ${className}`} aria-hidden="true">{initials}</span>;
}

interface ModalProps {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    children: React.ReactNode;
    footer?: React.ReactNode;
    size?: "sm" | "md" | "lg" | "xl";
}

export function Modal({ isOpen, onClose, title, children, footer, size = "lg" }: ModalProps) {
    if (!isOpen) return null;

    const sizeClass = { sm: "modal-sm", md: "", lg: "modal-lg", xl: "modal-xl" }[size];

    return (
        <>
            <div className="modal fade show d-block" tabIndex={-1} role="dialog" aria-modal="true">
                <div className={`modal-dialog modal-dialog-centered modal-dialog-scrollable ${sizeClass}`} role="document">
                    <div className="modal-content">
                        <div className="modal-header border-bottom-0">
                            <h2 className="modal-title">{title}</h2>
                            <button
                                type="button"
                                className="btn-close"
                                onClick={onClose}
                                aria-label="Cerrar"
                            />
                        </div>
                        <div className="modal-body">{children}</div>
                        {footer && <div className="modal-footer border-top-0">{footer}</div>}
                    </div>
                </div>
            </div>
            <div className="modal-backdrop fade show" onClick={onClose} />
        </>
    );
}
