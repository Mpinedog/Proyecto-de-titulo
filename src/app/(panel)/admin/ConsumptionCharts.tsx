"use client";
import { useState } from "react";
import {
    AreaChart,
    Area,
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    Legend,
    ResponsiveContainer,
} from "recharts";

export type ChartDataPoint = {
    label: string;
    corrections: number;
    promptTokens: number;
    completionTokens: number;
    costUsd: number;
};

type Period = "weekly" | "monthly" | "annual";

interface Props {
    weekly: ChartDataPoint[];
    monthly: ChartDataPoint[];
    annual: ChartDataPoint[];
}

const PERIODS: { key: Period; label: string }[] = [
    { key: "weekly", label: "Últimos 7 días" },
    { key: "monthly", label: "Últimos 30 días" },
    { key: "annual", label: "Últimos 12 meses" },
];

function fmt(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return String(n);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function CostTooltip({ active, payload, label }: any) {
    if (!active || !payload?.length) return null;
    return (
        <div className="card border-0 shadow-sm p-2" style={{ fontSize: "0.8rem" }}>
            <div className="fw-medium mb-1">{label}</div>
            {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
            {payload.map((p: any) => (
                <div key={p.dataKey} style={{ color: p.color }}>
                    {p.name}: {p.dataKey === "costUsd" ? `$${Number(p.value).toFixed(4)}` : fmt(p.value)}
                </div>
            ))}
        </div>
    );
}

export function ConsumptionCharts({ weekly, monthly, annual }: Props) {
    const [period, setPeriod] = useState<Period>("weekly");

    const data = period === "weekly" ? weekly : period === "monthly" ? monthly : annual;

    const isEmpty = data.length === 0 || data.every((d) => d.corrections === 0);

    return (
        <div>
            {/* Period tabs */}
            <div className="d-flex gap-2 mb-4">
                {PERIODS.map(({ key, label }) => (
                    <button
                        key={key}
                        type="button"
                        onClick={() => setPeriod(key)}
                        className={`btn btn-sm ${period === key ? "btn-primary" : "btn-outline-secondary"}`}
                    >
                        {label}
                    </button>
                ))}
            </div>

            {isEmpty ? (
                <div className="text-center text-secondary py-5">
                    Sin datos de correcciones en este período.
                </div>
            ) : (
                <div className="row g-4">
                    {/* Correcciones */}
                    <div className="col-12 col-lg-6">
                        <div className="mb-2">
                            <span className="fw-semibold">Correcciones IA</span>
                        </div>
                        <ResponsiveContainer width="100%" height={220}>
                            <BarChart data={data} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                                <Tooltip content={<CostTooltip />} />
                                <Bar
                                    dataKey="corrections"
                                    name="Correcciones"
                                    fill="#0d6efd"
                                    radius={[4, 4, 0, 0]}
                                />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>

                    {/* Costo estimado */}
                    <div className="col-12 col-lg-6">
                        <div className="mb-2">
                            <span className="fw-semibold">Costo estimado (USD)</span>
                        </div>
                        <ResponsiveContainer width="100%" height={220}>
                            <AreaChart data={data} margin={{ top: 4, right: 8, left: -4, bottom: 0 }}>
                                <defs>
                                    <linearGradient id="costGradient" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#198754" stopOpacity={0.3} />
                                        <stop offset="95%" stopColor="#198754" stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                                <YAxis
                                    tickFormatter={(v: number) => `$${v.toFixed(3)}`}
                                    tick={{ fontSize: 11 }}
                                />
                                <Tooltip content={<CostTooltip />} />
                                <Area
                                    type="monotone"
                                    dataKey="costUsd"
                                    name="Costo USD"
                                    stroke="#198754"
                                    strokeWidth={2}
                                    fill="url(#costGradient)"
                                />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>

                    {/* Tokens */}
                    <div className="col-12">
                        <div className="mb-2">
                            <span className="fw-semibold">Tokens utilizados</span>
                            <span className="text-secondary small ms-2">(entrada vs salida)</span>
                        </div>
                        <ResponsiveContainer width="100%" height={200}>
                            <BarChart data={data} margin={{ top: 4, right: 8, left: -4, bottom: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                                <YAxis tickFormatter={fmt} tick={{ fontSize: 11 }} />
                                <Tooltip content={<CostTooltip />} />
                                <Legend wrapperStyle={{ fontSize: 12 }} />
                                <Bar
                                    dataKey="promptTokens"
                                    name="Tokens entrada"
                                    stackId="tokens"
                                    fill="#0dcaf0"
                                    radius={[0, 0, 0, 0]}
                                />
                                <Bar
                                    dataKey="completionTokens"
                                    name="Tokens salida"
                                    stackId="tokens"
                                    fill="#6f42c1"
                                    radius={[4, 4, 0, 0]}
                                />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            )}
        </div>
    );
}
