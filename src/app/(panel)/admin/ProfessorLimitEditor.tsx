"use client";
import { useState } from "react";
import { Check, X, Pencil, Infinity } from "lucide-react";

interface Props {
    professorId: string;
    field: "correctionLimit" | "maxTokensPerCorrection" | "costLimitUsd";
    initialValue: number | null;
    nullLabel?: string;
    min?: number;
}

function formatValue(field: Props["field"], n: number): string {
    if (field === "maxTokensPerCorrection") {
        return `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}K`;
    }
    if (field === "costLimitUsd") return `US$ ${n.toFixed(2).replace(".", ",")}`;
    return String(n);
}

export function ProfessorLimitEditor({
    professorId,
    field,
    initialValue,
    nullLabel = "Sin límite",
    min = 0,
}: Props) {
    const [editing, setEditing] = useState(false);
    const [value, setValue] = useState(initialValue?.toString() ?? "");
    const [saved, setSaved] = useState(initialValue);
    const [saving, setSaving] = useState(false);

    async function save() {
        setSaving(true);
        // El tope de gasto acepta centavos (y coma decimal); los demás, enteros.
        const parsed = value === ""
            ? null
            : field === "costLimitUsd"
                ? Number(value.replace(",", "."))
                : parseInt(value, 10);
        if (parsed !== null && !Number.isFinite(parsed)) return setSaving(false);
        const res = await fetch(`/api/admin/professors/${professorId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ [field]: parsed }),
        });
        if (res.ok) {
            setSaved(parsed);
            setEditing(false);
        }
        setSaving(false);
    }

    function cancel() {
        setValue(saved?.toString() ?? "");
        setEditing(false);
    }

    if (!editing) {
        return (
            <div className="d-flex align-items-center gap-2">
                <span className="fw-medium">
                    {saved === null ? (
                        <span className="text-secondary d-flex align-items-center gap-1">
                            <Infinity size={14} /> {nullLabel}
                        </span>
                    ) : (
                        <span className={saved <= 10 && field === "correctionLimit" ? "text-warning fw-bold" : ""}>
                            {formatValue(field, saved)}
                        </span>
                    )}
                </span>
                <button
                    type="button"
                    className="btn btn-link btn-sm p-0 text-secondary"
                    onClick={() => setEditing(true)}
                    title="Editar"
                >
                    <Pencil size={13} />
                </button>
            </div>
        );
    }

    return (
        <div className="d-flex align-items-center gap-1">
            <input
                autoFocus
                type="number"
                min={min}
                step={field === "costLimitUsd" ? 0.5 : 1}
                className="form-control form-control-sm limit-editor-input"
                value={value}
                placeholder="∞"
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === "Enter") void save();
                    if (e.key === "Escape") cancel();
                }}
            />
            <button
                type="button"
                className="btn btn-success btn-sm px-2"
                onClick={() => void save()}
                disabled={saving}
                title="Guardar"
            >
                <Check size={13} />
            </button>
            <button
                type="button"
                className="btn btn-outline-secondary btn-sm px-2"
                onClick={cancel}
                title="Cancelar"
            >
                <X size={13} />
            </button>
        </div>
    );
}
