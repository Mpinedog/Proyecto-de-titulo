"use client";
import { useState } from "react";
import { Check, X, Pencil, Infinity } from "lucide-react";

interface Props {
    professorId: string;
    initialLimit: number | null;
}

export function ProfessorLimitEditor({ professorId, initialLimit }: Props) {
    const [editing, setEditing] = useState(false);
    const [value, setValue] = useState(initialLimit?.toString() ?? "");
    const [saved, setSaved] = useState(initialLimit);
    const [saving, setSaving] = useState(false);

    async function save() {
        setSaving(true);
        const correctionLimit = value === "" ? null : parseInt(value, 10);
        const res = await fetch(`/api/admin/professors/${professorId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ correctionLimit }),
        });
        if (res.ok) {
            setSaved(correctionLimit);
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
                            <Infinity size={14} /> Sin límite
                        </span>
                    ) : (
                        <span className={saved <= 10 ? "text-warning fw-bold" : ""}>{saved}</span>
                    )}
                </span>
                <button
                    type="button"
                    className="btn btn-link btn-sm p-0 text-secondary"
                    onClick={() => setEditing(true)}
                    title="Editar límite"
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
                min={0}
                className="form-control form-control-sm"
                style={{ width: 80 }}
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
