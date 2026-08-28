"use client";
import { Bell, Lock, Save, User } from "lucide-react";
import { Card, Button } from "@/components/common";

export default function ConfiguracionPage() {
    return (
        <div className="container-fluid px-0">
            <div className="mb-4">
                <h1 className="h2 fw-bold mb-1">Configuracion</h1>
                <p className="text-secondary mb-0">Preferencias de cuenta, seguridad y comportamiento de evaluacion.</p>
            </div>

            <Card className="border-0 mb-3">
                <h2 className="h5 fw-semibold d-flex align-items-center gap-2 mb-3"><User size={18} /> Perfil</h2>
                <div className="row g-3">
                    <div className="col-md-6">
                        <label className="form-label">Nombre</label>
                        <input className="form-control" placeholder="Nombre del docente" />
                    </div>
                    <div className="col-md-6">
                        <label className="form-label">Email</label>
                        <input type="email" className="form-control" placeholder="correo@universidad.edu" />
                    </div>
                </div>
                <div className="mt-3">
                    <Button><Save size={16} /> Guardar cambios</Button>
                </div>
            </Card>

            <Card className="border-0 mb-3">
                <h2 className="h5 fw-semibold d-flex align-items-center gap-2 mb-3"><Bell size={18} /> Notificaciones</h2>
                <div className="form-check form-switch mb-2">
                    <input className="form-check-input" type="checkbox" role="switch" id="mailAlerts" defaultChecked />
                    <label className="form-check-label" htmlFor="mailAlerts">Avisos por email al finalizar OCR y evaluacion</label>
                </div>
                <div className="form-check form-switch">
                    <input className="form-check-input" type="checkbox" role="switch" id="autoEval" defaultChecked />
                    <label className="form-check-label" htmlFor="autoEval">Evaluacion automatica al cerrar transcripcion</label>
                </div>
            </Card>

            <Card className="border-0 mb-3">
                <h2 className="h5 fw-semibold d-flex align-items-center gap-2 mb-3"><Lock size={18} /> Seguridad</h2>
                <div className="d-grid gap-2 d-md-flex">
                    <button className="btn btn-outline-secondary">Cambiar contrasena</button>
                    <button className="btn btn-outline-secondary">Activar 2FA</button>
                    <button className="btn btn-outline-secondary">Ver sesiones activas</button>
                </div>
            </Card>

            <Card className="border-0">
                <h2 className="h6 text-danger fw-semibold mb-2">Zona de peligro</h2>
                <p className="text-secondary small">Esta accion elimina datos de cuenta y no se puede deshacer.</p>
                <button className="btn btn-outline-danger">Eliminar cuenta</button>
            </Card>
        </div>
    );
}
