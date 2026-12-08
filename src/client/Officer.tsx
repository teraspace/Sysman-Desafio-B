import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  FileText,
  LogOut,
  Search,
  ShieldCheck,
} from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button } from "@/client/components/ui/button";
import { apiRequest } from "@/client/lib/api";

export type OfficerSession = {
  role: "OFFICER";
  identity_id: string;
  display_name: string;
  municipal_scope_code: string;
};
type QueueItem = {
  application_id: string;
  local_folio: string;
  administrative_state: string;
  obligation_state: string;
  reconciliation_state: string;
  financial_state: string | null;
  created_at: string;
  submitted_at: string | null;
  review_started_at: string | null;
  review_assigned_identity_id: string | null;
  assigned_officer_name: string | null;
  applicant_name: string;
  applicant_document: string;
  property_address: string;
  cadastral_code: string | null;
  registry_number: string | null;
  modification_type: string;
};
type ReviewResult = "PENDING" | "SATISFACTORY" | "NOT_SATISFACTORY" | "NOT_APPLICABLE";
type Checklist = {
  identity_result: ReviewResult;
  relation_result: ReviewResult;
  representation_result: ReviewResult;
  property_result: ReviewResult;
  intervention_result: ReviewResult;
  evidence_result: ReviewResult;
  manual_property_result: ReviewResult;
  conclusion: string;
  observations: string | null;
  reviewed_at: string;
};
type Action = {
  action: string;
  from_state: string | null;
  to_state: string;
  reason: string | null;
  occurred_at: string;
  actor_name: string | null;
};
type OfficerApplication = {
  application_id: string;
  local_folio: string;
  municipal_scope_code: string;
  administrative_state: string;
  obligation_state: string;
  reconciliation_state: string;
  created_at: string;
  submitted_at: string;
  review_started_at: string | null;
  reviewed_at: string | null;
  resolved_at: string | null;
  applicant_name: string;
  applicant_document_type: string;
  applicant_document: string;
  applicant_kind: string;
  represented_by_name: string | null;
  representation_status: string | null;
  declared_relation: string;
  relation_detail: string | null;
  property_source: string;
  property_address: string;
  cadastral_code: string | null;
  registry_number: string | null;
  other_identifier: string | null;
  property_verification_state: string;
  property_type: string;
  current_use: string;
  modification_type: string;
  intervention_description: string;
  existing_area_m2: number | null;
  intervention_area_m2: number | null;
  affects_structure: boolean;
  changes_built_area: boolean;
  justification: string;
  amount_cop: number | null;
  currency: string | null;
  financial_state: string | null;
  satisfied_at: string | null;
  external_case_id: string | null;
  sync_state: string | null;
  treasury_state: string | null;
  treasury_reference: string | null;
  attachments: Array<{
    id: string;
    file_name: string | null;
    size_bytes: number;
    media_type: string;
    lifecycle_state: string;
    upload_state: string;
  }>;
  actions: Action[];
  checklist: Checklist | null;
  discrepancies: Array<{ kind: string; state: string; created_at: string }>;
};
type Summary = {
  items: { submitted: string; under_review: string; approved: string; rejected: string };
};
type QueueResponse = { items: QueueItem[]; page: number; page_size: number; total: number };
type ReviewInput = Omit<Checklist, "conclusion" | "reviewed_at">;

const stateLabels: Record<string, string> = {
  SUBMITTED: "Radicada",
  UNDER_REVIEW: "En revisión",
  APPROVED: "Aprobada",
  REJECTED: "Rechazada",
};
const actionLabels: Record<string, string> = {
  SUBMIT: "Radicación",
  START_REVIEW: "Inicio de revisión",
  RECORD_REVIEW: "Checklist guardado",
  APPROVE: "Aprobación",
  REJECT: "Rechazo",
};
const resultLabels: Record<ReviewResult, string> = {
  PENDING: "Pendiente",
  SATISFACTORY: "Conforme",
  NOT_SATISFACTORY: "No conforme",
  NOT_APPLICABLE: "No aplica",
};

function date(value: string | null | undefined): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Bogota",
  }).format(new Date(value));
}

function IdempotencyKey(): string {
  return crypto.randomUUID();
}

function Field({ label, value }: { label: string; value: string | number | null | undefined }) {
  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 break-words text-sm text-slate-900">{value ?? "—"}</dd>
    </div>
  );
}

function SelectCheck({
  label,
  value,
  onChange,
  notApplicable = false,
}: {
  label: string;
  value: ReviewResult;
  onChange: (value: ReviewResult) => void;
  notApplicable?: boolean;
}) {
  return (
    <label className="block rounded-xl border border-slate-200 bg-white p-3">
      <span className="text-sm font-medium text-slate-800">{label}</span>
      <select
        aria-label={label}
        className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
        value={notApplicable ? "NOT_APPLICABLE" : value}
        disabled={notApplicable}
        onChange={(event) => onChange(event.target.value as ReviewResult)}
      >
        {(notApplicable ? ["NOT_APPLICABLE"] : ["PENDING", "SATISFACTORY", "NOT_SATISFACTORY"]).map(
          (item) => (
            <option key={item} value={item}>
              {resultLabels[item as ReviewResult]}
            </option>
          ),
        )}
      </select>
    </label>
  );
}

function OfficerDetail({
  supabase,
  applicationId,
  onBack,
  onChanged,
}: {
  supabase: SupabaseClient;
  applicationId: string;
  onBack: () => void;
  onChanged: () => void;
}) {
  const [application, setApplication] = useState<OfficerApplication | null>(null);
  const [review, setReview] = useState<ReviewInput | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [observations, setObservations] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [signedAttachment, setSignedAttachment] = useState<{ id: string; url: string } | null>(
    null,
  );

  const reload = useCallback(
    async (isActive: () => boolean = () => true) => {
      const result = await apiRequest<{ item: OfficerApplication }>(
        supabase,
        `/officer/applications/${applicationId}`,
      );
      if (!isActive()) return;
      setApplication(result.item);
      if (result.item.checklist) {
        const checklist = result.item.checklist;
        setReview({
          identity_result: checklist.identity_result,
          relation_result: checklist.relation_result,
          representation_result: checklist.representation_result,
          property_result: checklist.property_result,
          intervention_result: checklist.intervention_result,
          evidence_result: checklist.evidence_result,
          manual_property_result: checklist.manual_property_result,
          observations: checklist.observations,
        });
        setObservations(checklist.observations ?? "");
      } else {
        setReview({
          identity_result: "PENDING",
          relation_result: "PENDING",
          representation_result:
            result.item.applicant_kind === "LEGAL" ? "PENDING" : "NOT_APPLICABLE",
          property_result: "PENDING",
          intervention_result: "PENDING",
          evidence_result: "PENDING",
          manual_property_result:
            result.item.property_source === "MANUAL" ? "PENDING" : "NOT_APPLICABLE",
          observations: null,
        });
      }
    },
    [applicationId, supabase],
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve()
      .then(() => reload(() => active))
      .catch((reason: unknown) => {
        if (active)
          setError(reason instanceof Error ? reason.message : "No se pudo cargar la solicitud.");
      });
    return () => {
      active = false;
    };
  }, [reload]);

  const updateCheck = (field: keyof ReviewInput, value: ReviewResult) => {
    setReview((current) => (current ? { ...current, [field]: value } : current));
  };

  async function runCommand(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiRequest<{ item: unknown }>(supabase, path, {
        method: "POST",
        headers: { "Idempotency-Key": IdempotencyKey() },
        ...(body === undefined ? {} : { body }),
      });
      await reload();
      onChanged();
      return result;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo completar la actuación.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  const allChecksSatisfactory = useMemo(() => {
    if (!review) return false;
    const required = [
      review.identity_result,
      review.relation_result,
      review.property_result,
      review.intervention_result,
      review.evidence_result,
    ];
    if (required.some((value) => value !== "SATISFACTORY")) return false;
    if (application?.applicant_kind === "LEGAL" && review.representation_result !== "SATISFACTORY")
      return false;
    if (
      application?.applicant_kind !== "LEGAL" &&
      review.representation_result !== "NOT_APPLICABLE"
    )
      return false;
    if (
      application?.property_source === "MANUAL" &&
      review.manual_property_result !== "SATISFACTORY"
    )
      return false;
    return (
      application?.property_source === "MANUAL" ||
      review.manual_property_result === "NOT_APPLICABLE"
    );
  }, [application?.applicant_kind, application?.property_source, review]);

  async function prepareAttachmentLink(attachmentId: string) {
    setError(null);
    setSignedAttachment(null);
    try {
      const result = await apiRequest<{ url: string }>(
        supabase,
        `/officer/applications/${applicationId}/attachments/${attachmentId}/download`,
      );
      setSignedAttachment({
        id: attachmentId,
        url: new URL(result.url, window.location.origin).toString(),
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo abrir el anexo.");
    }
  }

  if (!application)
    return <div className="rounded-2xl bg-white p-8 text-sm text-slate-500">Cargando detalle…</div>;

  const isUnderReview = application.administrative_state === "UNDER_REVIEW";
  const isManual = application.property_source === "MANUAL";
  const resolutionAction = application.actions.find((action) =>
    ["APPROVE", "REJECT"].includes(action.action),
  );
  const isResolved = Boolean(resolutionAction);
  const money =
    application.amount_cop == null
      ? "No creada"
      : `${application.currency} ${application.amount_cop.toLocaleString("es-CO")}`;

  return (
    <div className="officer-detail">
      <button onClick={onBack} className="mb-5 text-sm font-medium text-sky-700 hover:text-sky-900">
        ← Volver a la bandeja
      </button>
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Radicado</p>
            <h1 className="mt-1 text-2xl font-semibold text-slate-950">
              {application.local_folio}
            </h1>
          </div>
          <span className="rounded-full bg-sky-50 px-3 py-1.5 text-sm font-semibold text-sky-800">
            {stateLabels[application.administrative_state] ?? application.administrative_state}
          </span>
        </div>
        {error && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
          >
            {error}
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
          >
            {notice}
          </div>
        )}

        <div className="mt-7 grid gap-6 lg:grid-cols-2">
          <section>
            <h2 className="mb-3 text-lg font-semibold">Solicitante y relación</h2>
            <dl className="grid gap-2 sm:grid-cols-2">
              <Field label="Solicitante" value={application.applicant_name} />
              <Field
                label="Tipo de persona"
                value={application.applicant_kind === "LEGAL" ? "Jurídica" : "Natural"}
              />
              <Field
                label="Documento"
                value={`${application.applicant_document_type} ${application.applicant_document}`}
              />
              <Field
                label="Persona representada por"
                value={
                  application.represented_by_name ??
                  (application.applicant_kind === "LEGAL"
                    ? "Sin vínculo sintético activo"
                    : "No aplica")
                }
              />
              <Field
                label="Relación con el predio"
                value={`${application.declared_relation}${application.relation_detail ? ` · ${application.relation_detail}` : ""}`}
              />
            </dl>
          </section>
          <section>
            <h2 className="mb-3 text-lg font-semibold">Snapshot del predio</h2>
            <dl className="grid gap-2 sm:grid-cols-2">
              <Field
                label="Fuente"
                value={
                  isManual ? "Declaración manual · requiere verificación" : "Catálogo sintético"
                }
              />
              <Field label="Dirección" value={application.property_address} />
              <Field label="Ficha catastral" value={application.cadastral_code} />
              <Field label="Matrícula" value={application.registry_number} />
              <Field label="Otro identificador" value={application.other_identifier} />
              <Field
                label="Estado de verificación"
                value={application.property_verification_state}
              />
            </dl>
          </section>
        </div>

        <section className="mt-7">
          <h2 className="mb-3 text-lg font-semibold">Intervención declarada</h2>
          <dl className="grid gap-2 sm:grid-cols-3">
            <Field label="Tipo de modificación" value={application.modification_type} />
            <Field label="Tipo de predio" value={application.property_type} />
            <Field label="Uso actual" value={application.current_use} />
            <Field label="Área existente (m²)" value={application.existing_area_m2} />
            <Field label="Área intervenida (m²)" value={application.intervention_area_m2} />
            <Field
              label="Afecta estructura"
              value={application.affects_structure ? "Declarado sí" : "Declarado no"}
            />
            <Field
              label="Cambia área construida"
              value={application.changes_built_area ? "Declarado sí" : "Declarado no"}
            />
            <Field label="Justificación" value={application.justification} />
          </dl>
          <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            La declaración se muestra para revisión administrativa; no constituye evaluación
            estructural.
          </p>
        </section>

        <section className="mt-7">
          <h2 className="mb-3 text-lg font-semibold">Obligación y estado financiero</h2>
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="Valor demo" value={money} />
            <Field
              label="Pago aplicado"
              value={application.financial_state ?? application.obligation_state}
            />
            <Field label="Conciliación" value={application.reconciliation_state} />
            <Field
              label="Estado Tesorería"
              value={application.treasury_state ?? "Pendiente de envío"}
            />
            <Field label="Referencia de recaudo" value={application.treasury_reference} />
            <Field label="Sincronización municipal" value={application.sync_state} />
            <Field label="Referencia externa" value={application.external_case_id} />
          </div>
          {application.discrepancies.length > 0 && (
            <ul className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              {application.discrepancies.map((item, index) => (
                <li key={`${item.kind}-${index}`}>
                  {item.kind} · {item.state}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-7">
          <h2 className="mb-3 text-lg font-semibold">Anexos</h2>
          {application.attachments.length ? (
            <ul className="space-y-2">
              {application.attachments.map((file) => (
                <li
                  key={file.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3"
                >
                  <span className="flex items-center gap-2 text-sm">
                    <FileText className="h-4 w-4 text-slate-500" />
                    {file.file_name ?? "Anexo"} · {(file.size_bytes / 1024).toFixed(0)} KB
                  </span>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      variant="outline"
                      className="px-3 py-2 text-sm"
                      onClick={() => void prepareAttachmentLink(file.id)}
                    >
                      Generar enlace privado
                    </Button>
                    {signedAttachment?.id === file.id && (
                      <div className="flex flex-col items-start gap-1">
                        <a
                          href={signedAttachment.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-semibold text-sky-800 underline"
                        >
                          Abrir anexo privado
                        </a>
                        <span className="text-xs text-slate-500">
                          Enlace temporal por un minuto.
                        </span>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No hay anexos disponibles.</p>
          )}
        </section>

        <section className="mt-8 rounded-2xl border border-slate-200 p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-sky-700" />
            <h2 className="text-lg font-semibold">Checklist administrativo</h2>
          </div>
          {!isUnderReview ? (
            <p className="mt-3 text-sm text-slate-600">
              El checklist se puede registrar durante la revisión. Abrir el detalle no inicia ni
              modifica el trámite.
            </p>
          ) : (
            review && (
              <>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <SelectCheck
                    label="Identidad"
                    value={review.identity_result}
                    onChange={(value) => updateCheck("identity_result", value)}
                  />
                  <SelectCheck
                    label="Relación declarada"
                    value={review.relation_result}
                    onChange={(value) => updateCheck("relation_result", value)}
                  />
                  <SelectCheck
                    label="Representación"
                    value={review.representation_result}
                    onChange={(value) => updateCheck("representation_result", value)}
                    notApplicable={application.applicant_kind !== "LEGAL"}
                  />
                  <SelectCheck
                    label="Snapshot del predio"
                    value={review.property_result}
                    onChange={(value) => updateCheck("property_result", value)}
                  />
                  <SelectCheck
                    label="Alcance e intervención declarados"
                    value={review.intervention_result}
                    onChange={(value) => updateCheck("intervention_result", value)}
                  />
                  <SelectCheck
                    label="Soportes aportados"
                    value={review.evidence_result}
                    onChange={(value) => updateCheck("evidence_result", value)}
                  />
                  <SelectCheck
                    label="Verificación manual del predio"
                    value={review.manual_property_result}
                    onChange={(value) => updateCheck("manual_property_result", value)}
                    notApplicable={!isManual}
                  />
                </div>
                <label className="mt-4 block text-sm font-medium text-slate-700">
                  Observaciones de revisión
                  <textarea
                    value={observations}
                    onChange={(event) => setObservations(event.target.value)}
                    maxLength={2000}
                    rows={3}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-3 text-sm"
                  />
                </label>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <Button
                    disabled={busy}
                    onClick={() =>
                      void runCommand(`/officer/applications/${applicationId}/property-review`, {
                        ...review,
                        observations: observations.trim() || null,
                      })
                    }
                  >
                    Guardar checklist
                  </Button>
                  <span className="text-xs text-slate-500">
                    Los campos “No aplica” se determinan por el expediente.
                  </span>
                </div>
                {application.checklist && (
                  <p className="mt-3 text-xs text-slate-500">
                    Último checklist guardado: {application.checklist.conclusion} ·{" "}
                    {date(application.checklist.reviewed_at)}
                  </p>
                )}
              </>
            )
          )}
        </section>

        <section className="mt-7 rounded-2xl border border-slate-200 p-4 sm:p-5">
          <h2 className="text-lg font-semibold">Actuación administrativa</h2>
          {application.administrative_state === "SUBMITTED" && (
            <div className="mt-4">
              <p className="text-sm text-slate-600">
                El inicio requiere pago exacto aplicado y ausencia de discrepancias bloqueantes.
              </p>
              <Button
                className="mt-3"
                disabled={busy}
                onClick={() => void runCommand(`/officer/applications/${applicationId}/review`)}
              >
                Iniciar revisión
              </Button>
            </div>
          )}
          {isUnderReview && (
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl bg-emerald-50 p-4">
                <p className="font-medium text-emerald-950">Aprobación</p>
                <p className="mt-1 text-sm text-emerald-900">
                  {allChecksSatisfactory
                    ? "Checklist conforme; el servidor revalidará pago y controles."
                    : "Completa y guarda todos los controles aplicables para habilitar aprobación."}
                </p>
                <Button
                  className="mt-3"
                  disabled={
                    busy ||
                    !allChecksSatisfactory ||
                    application.checklist?.conclusion !== "SUFFICIENT"
                  }
                  onClick={() =>
                    void runCommand(`/officer/applications/${applicationId}/approve`, {
                      observations: observations.trim() || null,
                    })
                  }
                >
                  Aprobar solicitud
                </Button>
              </div>
              <div className="rounded-xl bg-rose-50 p-4">
                <label className="block font-medium text-rose-950">
                  Rechazo con motivo obligatorio
                  <textarea
                    value={rejectReason}
                    onChange={(event) => setRejectReason(event.target.value)}
                    maxLength={2000}
                    rows={3}
                    className="mt-2 w-full rounded-xl border border-rose-200 bg-white px-3 py-2 text-sm"
                  />
                </label>
                <Button
                  className="mt-3 border-rose-300 text-rose-700 hover:bg-rose-100"
                  variant="outline"
                  disabled={busy || !rejectReason.trim()}
                  onClick={() =>
                    void runCommand(`/officer/applications/${applicationId}/reject`, {
                      reason: rejectReason,
                    })
                  }
                >
                  Rechazar solicitud
                </Button>
              </div>
            </div>
          )}
          {application.administrative_state === "APPROVED" ||
          application.administrative_state === "REJECTED" ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-600">
                Estado terminal · resuelta {date(application.resolved_at)}.
              </p>
              <Button className="print:hidden" onClick={() => window.print()}>
                Imprimir / guardar constancia PDF
              </Button>
            </div>
          ) : null}
        </section>

        <section className="mt-7">
          <h2 className="text-lg font-semibold">Historial de actuaciones</h2>
          <ol className="mt-3 space-y-2">
            {application.actions.map((action, index) => (
              <li
                key={`${action.action}-${index}`}
                className="rounded-xl border border-slate-100 p-3"
              >
                <p className="font-medium text-slate-900">
                  {actionLabels[action.action] ?? action.action} ·{" "}
                  {stateLabels[action.to_state] ?? action.to_state}
                </p>
                <p className="mt-1 text-xs text-slate-500">{date(action.occurred_at)}</p>
                {action.actor_name && (
                  <p className="mt-1 text-xs text-slate-500">Funcionario: {action.actor_name}</p>
                )}
                {action.reason && (
                  <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{action.reason}</p>
                )}
              </li>
            ))}
          </ol>
        </section>
      </section>
      {isResolved && resolutionAction && (
        <section className="officer-certificate" data-testid="officer-certificate">
          <p className="text-sm font-semibold uppercase tracking-wide">
            Portal municipal · Demostración
          </p>
          <h1 className="mt-3 text-3xl font-bold">
            Constancia de {resolutionAction.action === "APPROVE" ? "aprobación" : "rechazo"}
          </h1>
          <p className="mt-2 text-lg">Radicado local {application.local_folio}</p>
          <dl className="mt-8 grid grid-cols-2 gap-x-8 gap-y-5">
            <div>
              <dt className="text-sm font-semibold">Solicitante</dt>
              <dd>{application.applicant_name}</dd>
            </div>
            <div>
              <dt className="text-sm font-semibold">Documento</dt>
              <dd>
                {application.applicant_document_type} {application.applicant_document}
              </dd>
            </div>
            <div>
              <dt className="text-sm font-semibold">Predio</dt>
              <dd>{application.property_address}</dd>
            </div>
            <div>
              <dt className="text-sm font-semibold">Ficha catastral</dt>
              <dd>{application.cadastral_code ?? "No registrada"}</dd>
            </div>
            <div>
              <dt className="text-sm font-semibold">Tipo de trámite</dt>
              <dd>{application.modification_type}</dd>
            </div>
            <div>
              <dt className="text-sm font-semibold">Resultado</dt>
              <dd>
                {stateLabels[application.administrative_state] ?? application.administrative_state}
              </dd>
            </div>
            <div>
              <dt className="text-sm font-semibold">Fecha de resolución</dt>
              <dd>{date(application.resolved_at)}</dd>
            </div>
            <div>
              <dt className="text-sm font-semibold">Funcionario responsable</dt>
              <dd>{resolutionAction.actor_name ?? "No identificado en el registro"}</dd>
            </div>
          </dl>
          {(resolutionAction.reason || application.checklist?.observations) && (
            <div className="mt-7">
              <h2 className="text-sm font-semibold">
                {resolutionAction.action === "REJECT" ? "Motivo de rechazo" : "Observaciones"}
              </h2>
              <p className="mt-2 whitespace-pre-wrap">
                {resolutionAction.reason ?? application.checklist?.observations}
              </p>
            </div>
          )}
          <p className="mt-10 border-t border-slate-300 pt-4 text-sm font-semibold">
            Documento de demostración sin validez jurídica. No constituye una licencia ni sustituye
            una decisión oficial.
          </p>
        </section>
      )}
    </div>
  );
}

export function OfficerPortal({
  supabase,
  officer,
  onLogout,
}: {
  supabase: SupabaseClient;
  officer: OfficerSession;
  onLogout: () => void;
}) {
  const [summary, setSummary] = useState<Summary["items"] | null>(null);
  const [queue, setQueue] = useState<QueueResponse>({
    items: [],
    page: 1,
    page_size: 20,
    total: 0,
  });
  const [stateFilter, setStateFilter] = useState("");
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [page, setPage] = useState(1);
  const [selectedApplication, setSelectedApplication] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const reload = useCallback(
    async (isActive: () => boolean = () => true) => {
      if (!isActive()) return;
      setBusy(true);
      setError(null);
      try {
        const params = new URLSearchParams({ page: String(page), page_size: "20" });
        if (stateFilter) params.set("state", stateFilter);
        if (submittedQuery) params.set("q", submittedQuery);
        const [counts, results] = await Promise.all([
          apiRequest<Summary>(supabase, "/officer/summary"),
          apiRequest<QueueResponse>(supabase, `/officer/applications?${params.toString()}`),
        ]);
        if (!isActive()) return;
        setSummary(counts.items);
        setQueue(results);
      } catch (reason) {
        if (isActive())
          setError(reason instanceof Error ? reason.message : "No se pudo cargar la bandeja.");
      } finally {
        if (isActive()) setBusy(false);
      }
    },
    [page, stateFilter, submittedQuery, supabase],
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => reload(() => active));
    return () => {
      active = false;
    };
  }, [reload, refreshKey]);

  function search(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSubmittedQuery(query.trim());
  }

  if (selectedApplication)
    return (
      <div className="officer-page min-h-screen bg-slate-50">
        <OfficerHeader officer={officer} onLogout={onLogout} />
        <main className="mx-auto max-w-7xl px-4 py-8 sm:px-8">
          <OfficerDetail
            supabase={supabase}
            applicationId={selectedApplication}
            onBack={() => {
              setSelectedApplication(null);
              setRefreshKey((value) => value + 1);
            }}
            onChanged={() => setRefreshKey((value) => value + 1)}
          />
        </main>
      </div>
    );

  const pageCount = Math.max(1, Math.ceil(queue.total / queue.page_size));
  return (
    <div className="min-h-screen bg-slate-50">
      <OfficerHeader officer={officer} onLogout={onLogout} />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm text-slate-500">Ámbito {officer.municipal_scope_code}</p>
            <h1 className="mt-1 text-2xl font-semibold text-slate-950">Bandeja de solicitudes</h1>
          </div>
          <Button variant="outline" onClick={() => setRefreshKey((value) => value + 1)}>
            Actualizar
          </Button>
        </div>
        {error && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
          >
            {error}
          </div>
        )}
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Radicadas", summary?.submitted],
            ["En revisión", summary?.under_review],
            ["Aprobadas", summary?.approved],
            ["Rechazadas", summary?.rejected],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-sm text-slate-500">{label}</p>
              <p className="mt-2 text-3xl font-semibold text-slate-950">{value ?? "—"}</p>
            </div>
          ))}
        </div>
        <section className="mt-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <form onSubmit={search} className="grid gap-3 md:grid-cols-[1fr_220px_auto]">
            <label className="relative">
              <span className="sr-only">Buscar por radicado, documento o predio</span>
              <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Radicado, documento o predio"
                className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm"
              />
            </label>
            <label>
              <span className="sr-only">Filtrar por estado</span>
              <select
                value={stateFilter}
                onChange={(event) => {
                  setStateFilter(event.target.value);
                  setPage(1);
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              >
                <option value="">Todos los estados</option>
                <option value="SUBMITTED">Radicada</option>
                <option value="UNDER_REVIEW">En revisión</option>
                <option value="APPROVED">Aprobada</option>
                <option value="REJECTED">Rechazada</option>
              </select>
            </label>
            <Button type="submit">Buscar</Button>
          </form>
          <p className="mt-3 text-xs text-slate-500">
            {queue.total} solicitudes · resultados paginados. Los borradores se excluyen en
            PostgreSQL.
          </p>
          {busy ? (
            <div className="py-12 text-center text-sm text-slate-500">Cargando bandeja…</div>
          ) : queue.items.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              No hay solicitudes que coincidan con estos filtros.
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[920px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    {[
                      "Radicado / fecha",
                      "Solicitante",
                      "Predio",
                      "Modificación",
                      "Estado",
                      "Finanzas",
                      "Responsable",
                    ].map((label) => (
                      <th key={label} className="px-3 py-3 font-semibold">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {queue.items.map((item) => (
                    <tr
                      key={item.application_id}
                      className="border-b border-slate-100 hover:bg-sky-50/50"
                    >
                      <td className="px-3 py-4">
                        <button
                          onClick={() => setSelectedApplication(item.application_id)}
                          className="font-semibold text-sky-800 hover:underline"
                        >
                          {item.local_folio}
                        </button>
                        <p className="mt-1 text-xs text-slate-500">{date(item.submitted_at)}</p>
                      </td>
                      <td className="px-3 py-4">
                        {item.applicant_name}
                        <p className="mt-1 text-xs text-slate-500">{item.applicant_document}</p>
                      </td>
                      <td className="px-3 py-4">
                        {item.property_address}
                        <p className="mt-1 text-xs text-slate-500">
                          {item.cadastral_code ?? item.registry_number ?? "Identificador manual"}
                        </p>
                      </td>
                      <td className="px-3 py-4">{item.modification_type}</td>
                      <td className="px-3 py-4">
                        {stateLabels[item.administrative_state] ?? item.administrative_state}
                      </td>
                      <td className="px-3 py-4">{item.financial_state ?? item.obligation_state}</td>
                      <td className="px-3 py-4">
                        {item.assigned_officer_name ??
                          (item.review_assigned_identity_id
                            ? "Funcionario asignado"
                            : "Sin asignar")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-4 flex items-center justify-between">
            <Button
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage((value) => value - 1)}
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              Anterior
            </Button>
            <span className="text-sm text-slate-600">
              Página {page} de {pageCount}
            </span>
            <Button
              variant="outline"
              disabled={page >= pageCount}
              onClick={() => setPage((value) => value + 1)}
            >
              Siguiente
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
        </section>
      </main>
    </div>
  );
}

function OfficerHeader({ officer, onLogout }: { officer: OfficerSession; onLogout: () => void }) {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-950">Backoffice municipal</p>
            <p className="text-xs text-slate-500">Revisión administrativa · prototipo</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden text-right sm:block">
            <p className="text-sm font-medium text-slate-800">{officer.display_name}</p>
            <p className="text-xs text-slate-500">Funcionario · {officer.municipal_scope_code}</p>
          </div>
          <button
            aria-label="Cerrar sesión"
            onClick={onLogout}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
