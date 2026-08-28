"use client";
import React from "react";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: "primary" | "secondary" | "outlined" | "ghost";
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
            {icon}
            {props.children}
        </button>
    );
}

interface CardProps {
    children: React.ReactNode;
    className?: string;
    hover?: boolean;
}

export function Card({ children, className = "", hover = true }: CardProps) {
    return (
        <div className={`card app-card ${hover ? "h-100" : ""} ${className}`}>
            <div className="card-body p-4">
                {children}
            </div>
        </div>
    );
}

interface ModalProps {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    children: React.ReactNode;
    footer?: React.ReactNode;
}

export function Modal({ isOpen, onClose, title, children, footer }: ModalProps) {
    if (!isOpen) return null;

    return (
        <>
            <div className="modal fade show d-block" tabIndex={-1} role="dialog" aria-modal="true">
                <div className="modal-dialog modal-dialog-centered modal-lg" role="document">
                    <div className="modal-content border-0 app-card">
                        <div className="modal-header border-bottom-0">
                            <h2 className="modal-title fs-4 fw-bold">{title}</h2>
                            <button
                                type="button"
                                className="btn-close"
                                onClick={onClose}
                                aria-label="Close"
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
