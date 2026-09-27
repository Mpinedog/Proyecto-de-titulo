"use client";
import {
    BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
    ResponsiveContainer, Cell, PieChart, Pie, Legend,
} from "recharts";

type GradingDetail = {
    rubricCriteriaId: string;
    aiScore: string | number;
    finalScore: string | number | null;
};

type Grading = {
    aiGrade: string | number | null;
    finalGrade: string | number | null;
    aiTotalScore: string | number;
    finalTotalScore: string | number | null;
    status: string;
    gradingDetails: GradingDetail[];
};

type Submission = {
    grading: Grading | null;
};

type Criteria = {
    id: string;
    name: string;
    maxScore: string | number;
};

interface Props {
    submissions: Submission[];
    criteria: Criteria[];
    passingPct: number;
}

function n(v: string | number | null | undefined): number {
    return v == null ? 0 : Number(v);
}

function stdDev(arr: number[]): number {
    if (arr.length < 2) return 0;
    const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
    return Math.sqrt(arr.reduce((sum, x) => sum + (x - mean) ** 2, 0) / arr.length);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function CustomTooltip({ active, payload, label }: any) {
    if (!active || !payload?.length) return null;
    return (
        <div className="card border-0 shadow-sm p-2 analytics-chart-tooltip">
            <div className="fw-medium">{label}</div>
            {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
            {payload.map((p: any) => (
                <div key={p.dataKey}>
                    {p.name}: {typeof p.value === "number" && p.name?.includes("%")
                        ? `${p.value.toFixed(1)}%`
                        : p.value}
                </div>
            ))}
        </div>
    );
}

export function AnalyticsTab({ submissions, criteria, passingPct }: Props) {
    const gradedSubs = submissions.filter((s) => s.grading !== null && s.grading.status !== "PENDING");
    const grades = gradedSubs.map((s) => n(s.grading!.finalGrade ?? s.grading!.aiGrade));

    if (gradedSubs.length === 0) {
        return (
            <div className="text-center text-secondary py-5">
                Sin entregas calificadas aún. Califica con IA para ver analítica.
            </div>
        );
    }

    const avg = grades.reduce((a, b) => a + b, 0) / grades.length;
    const min = Math.min(...grades);
    const max = Math.max(...grades);
    const sd = stdDev(grades);
    const passing = grades.filter((g) => g >= 4).length;
    const failing = grades.length - passing;
    const passRate = Math.round((passing / grades.length) * 100);

    // Histogram: buckets [1,2), [2,3), ..., [6,7]
    const BUCKETS = [
        { label: "1 – 2", min: 1, max: 2 },
        { label: "2 – 3", min: 2, max: 3 },
        { label: "3 – 4", min: 3, max: 4 },
        { label: "4 – 5", min: 4, max: 5 },
        { label: "5 – 6", min: 5, max: 6 },
        { label: "6 – 7", min: 6, max: 7.01 },
    ];
    const histData = BUCKETS.map((b) => ({
        label: b.label,
        count: grades.filter((g) => g >= b.min && g < b.max).length,
        passing: b.min >= 4,
    }));

    // Pie data
    const pieData = [
        { name: "Aprobados", value: passing, color: "#198754" },
        { name: "Reprobados", value: failing, color: "#dc3545" },
    ];

    // Per-criterion average % of max
    const criteriaData = criteria.map((c) => {
        const scores = gradedSubs
            .map((s) => {
                const d = s.grading!.gradingDetails.find((x) => x.rubricCriteriaId === c.id);
                return d != null ? n(d.finalScore ?? d.aiScore) : null;
            })
            .filter((x): x is number => x !== null);
        const avgScore = scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
        const maxScore = n(c.maxScore);
        return {
            name: c.name.length > 18 ? `${c.name.slice(0, 16)}…` : c.name,
            fullName: c.name,
            pct: maxScore > 0 ? Math.round((avgScore / maxScore) * 100) : 0,
            avg: Math.round(avgScore * 10) / 10,
            max: maxScore,
        };
    });

    return (
        <div>
            {/* Summary stats */}
            <div className="row g-3 mb-4">
                {[
                    { label: "Promedio", value: avg.toFixed(2), sub: `${passingPct}% aprobación`, color: avg >= 4 ? "text-success" : "text-danger" },
                    { label: "Mínimo", value: min.toFixed(1), sub: min >= 4 ? "Aprobado" : "Reprobado", color: min >= 4 ? "text-success" : "text-danger" },
                    { label: "Máximo", value: max.toFixed(1), sub: "Nota más alta", color: "text-primary" },
                    { label: "Desv. estándar", value: sd.toFixed(2), sub: "Dispersión", color: "text-secondary" },
                    { label: "Aprobados", value: `${passing}/${grades.length}`, sub: `${passRate}%`, color: "text-success" },
                    { label: "Reprobados", value: `${failing}/${grades.length}`, sub: `${100 - passRate}%`, color: failing > 0 ? "text-danger" : "text-secondary" },
                ].map(({ label, value, sub, color }) => (
                    <div key={label} className="col-6 col-md-4 col-xl-2">
                        <div className="card border-0 app-card text-center p-3">
                            <div className="text-secondary small mb-1">{label}</div>
                            <div className={`h4 fw-bold mb-0 ${color}`}>{value}</div>
                            <div className="text-secondary analytics-stat-sub">{sub}</div>
                        </div>
                    </div>
                ))}
            </div>

            <div className="row g-4">
                {/* Grade distribution histogram */}
                <div className="col-12 col-lg-7">
                    <div className="fw-semibold mb-2">Distribución de notas</div>
                    <ResponsiveContainer width="100%" height={240}>
                        <BarChart data={histData} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                            <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                            <Tooltip content={<CustomTooltip />} />
                            <Bar dataKey="count" name="Estudiantes" radius={[4, 4, 0, 0]}>
                                {histData.map((entry, i) => (
                                    <Cell key={i} fill={entry.passing ? "#198754" : "#dc3545"} fillOpacity={0.8} />
                                ))}
                            </Bar>
                        </BarChart>
                    </ResponsiveContainer>
                    <div className="d-flex gap-3 mt-1 justify-content-center">
                        <span className="small d-flex align-items-center gap-1">
                            <span className="rounded-1 d-inline-block analytics-legend-swatch analytics-swatch-success" /> Aprobados
                        </span>
                        <span className="small d-flex align-items-center gap-1">
                            <span className="rounded-1 d-inline-block analytics-legend-swatch analytics-swatch-danger" /> Reprobados
                        </span>
                    </div>
                </div>

                {/* Pass/fail pie */}
                <div className="col-12 col-lg-5">
                    <div className="fw-semibold mb-2">Aprobación</div>
                    <ResponsiveContainer width="100%" height={240}>
                        <PieChart>
                            <Pie
                                data={pieData}
                                dataKey="value"
                                nameKey="name"
                                cx="50%"
                                cy="50%"
                                outerRadius={90}
                                label={({ name, percent }) =>
                                    `${name} ${Math.round((percent as number) * 100)}%`
                                }
                                labelLine={false}
                            >
                                {pieData.map((entry, i) => (
                                    <Cell key={i} fill={entry.color} />
                                ))}
                            </Pie>
                            <Tooltip formatter={(v) => [`${v} estudiantes`]} />
                            <Legend />
                        </PieChart>
                    </ResponsiveContainer>
                </div>

                {/* Per-criterion performance */}
                {criteriaData.length > 0 && (
                    <div className="col-12">
                        <div className="fw-semibold mb-2">
                            Rendimiento por criterio
                            <span className="text-secondary fw-normal small ms-2">(% promedio sobre puntaje máximo)</span>
                        </div>
                        <ResponsiveContainer width="100%" height={Math.max(160, criteriaData.length * 42)}>
                            <BarChart
                                layout="vertical"
                                data={criteriaData}
                                margin={{ top: 4, right: 40, left: 8, bottom: 0 }}
                            >
                                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" horizontal={false} />
                                <XAxis type="number" domain={[0, 100]} tickFormatter={(v: number) => `${v}%`} tick={{ fontSize: 12 }} />
                                <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 12 }} />
                                <Tooltip
                                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                                    formatter={(v: any, _name: any, props: any) =>
                                        [`${v}% (${props.payload.avg}/${props.payload.max} pts)`, "Promedio"]
                                    }
                                    labelFormatter={(label) => criteriaData.find((c) => c.name === label)?.fullName ?? label}
                                />
                                <Bar dataKey="pct" name="% promedio" radius={[0, 4, 4, 0]}>
                                    {criteriaData.map((entry, i) => (
                                        <Cell key={i} fill={entry.pct >= 50 ? "#0d6efd" : "#fd7e14"} fillOpacity={0.85} />
                                    ))}
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                        <div className="d-flex gap-3 mt-1 justify-content-center">
                            <span className="small d-flex align-items-center gap-1">
                                <span className="rounded-1 d-inline-block analytics-legend-swatch analytics-swatch-primary" /> ≥ 50%
                            </span>
                            <span className="small d-flex align-items-center gap-1">
                                <span className="rounded-1 d-inline-block analytics-legend-swatch analytics-swatch-warning" /> &lt; 50%
                            </span>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
