import { useCallback, useEffect, useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import {
  ArrowLeft,
  Bell,
  Building2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  FileText,
  Home,
  LoaderCircle,
  LogOut,
  Paperclip,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { Button } from "@/client/components/ui/button";
import { ApiFailure, apiRequest } from "@/client/lib/api";
import { OfficerPortal, type OfficerSession } from "@/client/Officer";

type Person = {
  person_id: string;
  person_kind: "NATURAL" | "LEGAL";
  display_name: string;
  basis: string;
  documents: Array<{ type: string; number: string }>;
  contact_email: string | null;
};
type ApplicationSummary = {
  application_id: string;
  local_folio: string | null;
  administrative_state: string;
  obligation_state: string;
  reconciliation_state: string;
  sync_state: string;
  created_at: string;
};
type CitizenNotification = {
  id: string;
  notification_type: string;
  delivery_state: string;
  created_at: string;
  local_folio: string | null;
};
type Attachment = {
  id: string;
  file_name: string | null;
  size_bytes: number;
  media_type: string;
  lifecycle_state: string;
  upload_state: string;
};
type Property = {
  property_id: string;
  address: string;
  cadastral_code: string | null;
  registry_number: string | null;
  source: string;
  verification_state: string;
};
type AppConfig = { supabase_url: string; supabase_anon_key: string };

const loginSchema = z.object({
  email: z.string().trim().email("Escribe un correo válido."),
  password: z.string().min(1, "Escribe tu contraseña."),
});
const registrationSchema = z
  .object({
    given_names: z.string().trim().min(1, "Escribe tus nombres.").max(100),
    family_names: z.string().trim().min(1, "Escribe tus apellidos.").max(100),
    document_type: z.enum(["CC", "PASSPORT", "OTHER"]),
    document_number: z.string().trim().min(1, "Escribe tu número de documento.").max(40),
    email: z.string().trim().email("Escribe un correo válido."),
    password: z.string(),
    password_confirmation: z.string(),
    phone: z.string().trim().min(1, "Escribe tu teléfono.").max(40),
    address: z.string().trim().min(1, "Escribe tu dirección.").max(240),
    create_legal: z.boolean(),
    legal_name: z.string().max(160),
    nit: z.string().max(40),
  })
  .superRefine((value, context) => {
    if (value.create_legal && !value.legal_name.trim()) {
      context.addIssue({
        code: "custom",
        path: ["legal_name"],
        message: "Escribe el nombre de la entidad ficticia.",
      });
    }
    if (value.create_legal && !value.nit.trim()) {
      context.addIssue({ code: "custom", path: ["nit"], message: "Escribe el NIT ficticio." });
    }
    if (value.password && value.password.length < 8) {
      context.addIssue({
        code: "custom",
        path: ["password"],
        message: "Usa al menos 8 caracteres.",
      });
    }
    if (value.password !== value.password_confirmation) {
      context.addIssue({
        code: "custom",
        path: ["password_confirmation"],
        message: "Las contraseñas no coinciden.",
      });
    }
  });
type RegistrationValues = z.infer<typeof registrationSchema>;

const wizardSchema = z
  .object({
    applicant_person_id: z.string().uuid("Elige quién solicita el trámite."),
    property_id: z.string().uuid().nullable(),
    property_source: z.enum(["catalog", "manual_declaration"]),
    declared_relation: z.enum(["owner", "co_owner", "authorized_representative", "other"]),
    other_relation_detail: z.string().max(240).nullable(),
    truth_confirmed: z.boolean(),
    manual_property: z
      .object({
        address: z.string().max(180),
        identifier_type: z.enum(["cadastral_code", "registry_number", "other"]),
        identifier_value: z.string().max(80),
      })
      .nullable(),
    intervention: z.object({
      property_type: z.string().max(80),
      current_use: z.string().max(80),
      modification_type: z.enum([
        "remodeling",
        "interior_layout",
        "facade",
        "structural",
        "extension",
        "other",
      ]),
      description: z.string().max(4000),
      existing_area_m2: z.number().min(0).nullable(),
      intervention_area_m2: z.number().min(0).nullable(),
      affects_structure: z.boolean(),
      changes_built_area: z.boolean(),
      justification: z.string().max(2000),
    }),
  })
  .superRefine((value, context) => {
    if (value.declared_relation === "other" && !value.other_relation_detail?.trim()) {
      context.addIssue({
        code: "custom",
        path: ["other_relation_detail"],
        message: "Describe la relación.",
      });
    }
    if (value.property_source === "catalog" && !value.property_id) {
      context.addIssue({ code: "custom", path: ["property_id"], message: "Selecciona un predio." });
    }
    if (value.property_source === "manual_declaration") {
      const manual = value.manual_property;
      if (!manual || !manual.address.trim() || !manual.identifier_value.trim()) {
        context.addIssue({
          code: "custom",
          path: ["manual_property"],
          message: "Completa dirección e identificador.",
        });
      } else if (
        manual.identifier_type === "cadastral_code" &&
        !/^\d{25}$/.test(manual.identifier_value)
      ) {
        context.addIssue({
          code: "custom",
          path: ["manual_property", "identifier_value"],
          message: "La ficha debe tener 25 dígitos y conservar los ceros iniciales.",
        });
      }
    }
  });
type WizardValues = z.infer<typeof wizardSchema>;

function fieldClass(hasError = false): string {
  return `mt-1.5 w-full rounded-xl border bg-white px-3.5 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-sky-500 focus:ring-4 focus:ring-sky-100 ${hasError ? "border-rose-400" : "border-slate-200"}`;
}

function Label({ children, required = false }: { children: React.ReactNode; required?: boolean }) {
  return (
    <label className="text-sm font-medium text-slate-700">
      {children}
      {required && <span className="ml-1 text-rose-600">*</span>}
    </label>
  );
}

function FieldError({ children }: { children?: React.ReactNode }) {
  return children ? (
    <p role="alert" className="mt-1 text-xs text-rose-700">
      {children}
    </p>
  ) : null;
}

function Notice({
  children,
  tone = "blue",
}: {
  children: React.ReactNode;
  tone?: "blue" | "green" | "amber" | "red";
}) {
  const colors = {
    blue: "border-sky-200 bg-sky-50 text-sky-900",
    green: "border-emerald-200 bg-emerald-50 text-emerald-900",
    amber: "border-amber-200 bg-amber-50 text-amber-900",
    red: "border-rose-200 bg-rose-50 text-rose-900",
  };
  return (
    <div className={`rounded-2xl border px-4 py-3 text-sm leading-6 ${colors[tone]}`}>
      {children}
    </div>
  );
}

function Spinner({ label = "Cargando" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
      {label}
    </span>
  );
}

function AuthPanel({
  supabase,
  session,
  onSignedIn,
}: {
  supabase: SupabaseClient;
  session: Session | null;
  onSignedIn: () => void;
}) {
  const [mode, setMode] = useState<"login" | "register" | "recover">(
    session ? "register" : "login",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const login = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });
  const registration = useForm<RegistrationValues>({
    resolver: zodResolver(registrationSchema),
    defaultValues: {
      given_names: "",
      family_names: "",
      document_type: "CC",
      document_number: "",
      email: session?.user.email ?? "",
      password: "",
      password_confirmation: "",
      phone: "",
      address: "",
      create_legal: false,
      legal_name: "",
      nit: "",
    },
  });
  const createLegal = useWatch({ control: registration.control, name: "create_legal" });

  async function signIn(values: z.infer<typeof loginSchema>) {
    setBusy(true);
    setError(null);
    setSuccess(null);
    const result = await supabase.auth.signInWithPassword({
      email: values.email,
      password: values.password,
    });
    setBusy(false);
    if (result.error) setError("No se pudo iniciar sesión. Revisa el correo y la contraseña.");
    else onSignedIn();
  }

  async function register(values: RegistrationValues) {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      if (!session) {
        const result = await supabase.auth.signUp({
          email: values.email,
          password: values.password,
        });
        if (result.error)
          throw new Error(
            "No se pudo crear la cuenta. Comprueba que el correo no esté registrado.",
          );
        if (!result.data.session) {
          setSuccess(
            "La cuenta quedó creada. Confirma el correo y luego inicia sesión para completar el perfil.",
          );
          setMode("login");
          return;
        }
      }
      const profile = await apiRequest(supabase, "/profile", {
        method: "POST",
        body: {
          natural: {
            given_names: values.given_names,
            family_names: values.family_names,
            document_type: values.document_type,
            document_number: values.document_number,
            email: values.email,
            phone: values.phone,
            address: values.address,
          },
          ...(values.create_legal ? { legal: { name: values.legal_name, nit: values.nit } } : {}),
        },
      });
      void profile;
      onSignedIn();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo crear el perfil.");
    } finally {
      setBusy(false);
    }
  }

  async function recover(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get("email")?.toString().trim() ?? "";
    if (!z.string().email().safeParse(email).success) {
      setError("Escribe un correo válido.");
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    const { error: recoveryError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: location.origin,
    });
    setBusy(false);
    if (recoveryError)
      setError(
        "La recuperación de contraseña no está disponible en este runtime local sin correo de prueba.",
      );
    else setSuccess("Si el envío de correo está configurado, recibirás un enlace de recuperación.");
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-8 sm:py-12">
      <div className="mx-auto grid max-w-6xl overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-xl shadow-slate-200/60 lg:grid-cols-[0.9fr_1.1fr]">
        <aside className="relative flex min-h-72 flex-col justify-between overflow-hidden bg-slate-900 p-8 text-white sm:p-10 lg:min-h-[760px]">
          <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-sky-500/20 blur-3xl" />
          <div className="relative">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10">
                <Building2 className="h-6 w-6" />
              </div>
              <div>
                <p className="text-sm font-semibold tracking-wide">Portal ciudadano</p>
                <p className="text-xs text-slate-300">Trámites y seguimiento</p>
              </div>
            </div>
            <p className="mt-14 text-xs font-semibold uppercase tracking-[0.2em] text-sky-300">
              Prototipo · MISSION_03
            </p>
            <h1 className="mt-4 max-w-md text-3xl font-semibold leading-tight sm:text-4xl">
              Tu trámite, claro desde el primer paso.
            </h1>
            <p className="mt-4 max-w-md text-sm leading-7 text-slate-300">
              Prepara una solicitud de modificación de inmueble y consulta su avance en un solo
              lugar.
            </p>
          </div>
          <div className="relative mt-10 space-y-4">
            <div className="flex gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
              <p className="text-sm leading-6 text-slate-200">
                Tus documentos permanecen privados y asociados a tu cuenta.
              </p>
            </div>
            <div className="flex gap-3">
              <CircleHelp className="mt-0.5 h-5 w-5 shrink-0 text-sky-300" />
              <p className="text-sm leading-6 text-slate-200">
                Esta experiencia usa datos ficticios y no es un servicio municipal oficial.
              </p>
            </div>
          </div>
        </aside>

        <section className="p-6 sm:p-10 lg:p-12">
          <div className="mx-auto max-w-xl">
            {session && (
              <button
                type="button"
                onClick={() => void supabase.auth.signOut()}
                className="mb-6 text-sm font-medium text-slate-500 hover:text-slate-900"
              >
                Salir de esta cuenta
              </button>
            )}
            {mode === "login" && !session && (
              <>
                <p className="text-sm font-semibold text-sky-700">Bienvenido</p>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
                  Inicia sesión
                </h2>
                <p className="mt-2 text-sm text-slate-500">
                  Accede a tus solicitudes y borradores.
                </p>
                <form className="mt-8 space-y-5" onSubmit={login.handleSubmit(signIn)}>
                  <div>
                    <Label required>Correo electrónico</Label>
                    <input
                      autoComplete="email"
                      type="email"
                      {...login.register("email")}
                      className={fieldClass(Boolean(login.formState.errors.email))}
                      placeholder="nombre@correo.com"
                    />
                    <FieldError>{login.formState.errors.email?.message}</FieldError>
                  </div>
                  <div>
                    <Label required>Contraseña</Label>
                    <input
                      autoComplete="current-password"
                      type="password"
                      {...login.register("password")}
                      className={fieldClass(Boolean(login.formState.errors.password))}
                      placeholder="Tu contraseña"
                    />
                    <FieldError>{login.formState.errors.password?.message}</FieldError>
                  </div>
                  {error && <Notice tone="red">{error}</Notice>}
                  {success && <Notice tone="green">{success}</Notice>}
                  <Button className="h-12 w-full rounded-xl text-base" disabled={busy}>
                    {busy ? <Spinner label="Ingresando" /> : "Ingresar a mi cuenta"}
                  </Button>
                </form>
                <div className="mt-6 flex flex-wrap justify-between gap-3 text-sm">
                  <button
                    type="button"
                    className="font-medium text-sky-700 hover:text-sky-900"
                    onClick={() => {
                      setMode("register");
                      setError(null);
                      setSuccess(null);
                    }}
                  >
                    Crear cuenta
                  </button>
                  <button
                    type="button"
                    className="text-slate-500 hover:text-slate-900"
                    onClick={() => {
                      setMode("recover");
                      setError(null);
                      setSuccess(null);
                    }}
                  >
                    Olvidé mi contraseña
                  </button>
                </div>
              </>
            )}

            {mode === "recover" && (
              <>
                <button
                  type="button"
                  onClick={() => setMode("login")}
                  className="mb-8 inline-flex items-center gap-2 text-sm text-slate-500"
                >
                  <ArrowLeft className="h-4 w-4" /> Volver
                </button>
                <h2 className="text-2xl font-semibold text-slate-950">Recuperar contraseña</h2>
                <p className="mt-2 text-sm leading-6 text-slate-500">
                  Solicita un enlace asociado a tu correo.
                </p>
                <form className="mt-8 space-y-5" onSubmit={(event) => void recover(event)}>
                  <div>
                    <Label required>Correo electrónico</Label>
                    <input
                      name="email"
                      type="email"
                      autoComplete="email"
                      className={fieldClass()}
                      placeholder="nombre@correo.com"
                    />
                  </div>
                  {error && <Notice tone="amber">{error}</Notice>}
                  {success && <Notice tone="green">{success}</Notice>}
                  <Button className="h-12 w-full rounded-xl" disabled={busy}>
                    {busy ? <Spinner label="Enviando solicitud" /> : "Enviar enlace"}
                  </Button>
                </form>
              </>
            )}

            {mode === "register" && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (session) void supabase.auth.signOut();
                    else setMode("login");
                  }}
                  className="mb-6 inline-flex items-center gap-2 text-sm text-slate-500"
                >
                  <ArrowLeft className="h-4 w-4" /> Volver
                </button>
                <p className="text-sm font-semibold text-sky-700">Registro ciudadano</p>
                <h2 className="mt-2 text-2xl font-semibold text-slate-950">
                  {session ? "Completa tu perfil" : "Crea tu cuenta"}
                </h2>
                {session && (
                  <p className="mt-2 text-sm text-slate-500">
                    Sesión autenticada como {session.user.email}.
                  </p>
                )}
                <form className="mt-6 space-y-4" onSubmit={registration.handleSubmit(register)}>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <Label required>Nombres</Label>
                      <input
                        {...registration.register("given_names")}
                        className={fieldClass(Boolean(registration.formState.errors.given_names))}
                        autoComplete="given-name"
                      />
                      <FieldError>{registration.formState.errors.given_names?.message}</FieldError>
                    </div>
                    <div>
                      <Label required>Apellidos</Label>
                      <input
                        {...registration.register("family_names")}
                        className={fieldClass(Boolean(registration.formState.errors.family_names))}
                        autoComplete="family-name"
                      />
                      <FieldError>{registration.formState.errors.family_names?.message}</FieldError>
                    </div>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-[0.8fr_1.2fr]">
                    <div>
                      <Label required>Tipo de documento</Label>
                      <select {...registration.register("document_type")} className={fieldClass()}>
                        <option value="CC">Cédula de ciudadanía (CC)</option>
                        <option value="PASSPORT">Pasaporte</option>
                        <option value="OTHER">Otro</option>
                      </select>
                    </div>
                    <div>
                      <Label required>Número de documento</Label>
                      <input
                        aria-label="Número de documento"
                        {...registration.register("document_number")}
                        className={fieldClass(
                          Boolean(registration.formState.errors.document_number),
                        )}
                      />
                      <FieldError>
                        {registration.formState.errors.document_number?.message}
                      </FieldError>
                    </div>
                  </div>
                  <div>
                    <Label required>Correo electrónico</Label>
                    <input
                      {...registration.register("email")}
                      type="email"
                      autoComplete="email"
                      disabled={Boolean(session)}
                      className={fieldClass(Boolean(registration.formState.errors.email))}
                      placeholder="nombre@correo.com"
                    />
                    <FieldError>{registration.formState.errors.email?.message}</FieldError>
                  </div>
                  {!session && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <Label required>Contraseña</Label>
                        <input
                          {...registration.register("password")}
                          type="password"
                          autoComplete="new-password"
                          className={fieldClass(Boolean(registration.formState.errors.password))}
                        />
                        <FieldError>{registration.formState.errors.password?.message}</FieldError>
                      </div>
                      <div>
                        <Label required>Confirmar contraseña</Label>
                        <input
                          {...registration.register("password_confirmation")}
                          type="password"
                          autoComplete="new-password"
                          className={fieldClass(
                            Boolean(registration.formState.errors.password_confirmation),
                          )}
                        />
                        <FieldError>
                          {registration.formState.errors.password_confirmation?.message}
                        </FieldError>
                      </div>
                    </div>
                  )}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <Label required>Teléfono de contacto</Label>
                      <input
                        {...registration.register("phone")}
                        type="tel"
                        className={fieldClass(Boolean(registration.formState.errors.phone))}
                      />
                      <FieldError>{registration.formState.errors.phone?.message}</FieldError>
                    </div>
                    <div>
                      <Label required>Dirección de contacto</Label>
                      <input
                        {...registration.register("address")}
                        autoComplete="street-address"
                        className={fieldClass(Boolean(registration.formState.errors.address))}
                      />
                      <FieldError>{registration.formState.errors.address?.message}</FieldError>
                    </div>
                  </div>
                  <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 p-4">
                    <input
                      type="checkbox"
                      {...registration.register("create_legal")}
                      className="mt-1 h-4 w-4 accent-sky-700"
                    />
                    <span>
                      <span className="block text-sm font-medium text-slate-800">
                        También representaré una entidad jurídica ficticia
                      </span>
                      <span className="mt-1 block text-xs leading-5 text-slate-500">
                        La relación se crea solo para el prototipo. Conocer el NIT no valida
                        representación legal.
                      </span>
                    </span>
                  </label>
                  {createLegal && (
                    <div className="grid gap-4 rounded-2xl bg-slate-50 p-4 sm:grid-cols-2">
                      <div>
                        <Label required>Nombre de la entidad</Label>
                        <input
                          aria-label="Nombre de la entidad"
                          {...registration.register("legal_name")}
                          className={fieldClass(Boolean(registration.formState.errors.legal_name))}
                        />
                        <FieldError>{registration.formState.errors.legal_name?.message}</FieldError>
                      </div>
                      <div>
                        <Label required>NIT ficticio</Label>
                        <input
                          aria-label="NIT ficticio"
                          {...registration.register("nit")}
                          className={fieldClass(Boolean(registration.formState.errors.nit))}
                        />
                        <FieldError>{registration.formState.errors.nit?.message}</FieldError>
                      </div>
                      <p className="text-xs leading-5 text-slate-500 sm:col-span-2">
                        Se generará una representación sintética y una entidad nueva. No se
                        consultan registros externos ni se concede acceso a entidades existentes.
                      </p>
                    </div>
                  )}
                  {error && <Notice tone="red">{error}</Notice>}
                  {success && <Notice tone="amber">{success}</Notice>}
                  <Button className="h-12 w-full rounded-xl" disabled={busy}>
                    {busy ? (
                      <Spinner label="Guardando cuenta" />
                    ) : session ? (
                      "Crear mi perfil"
                    ) : (
                      "Crear cuenta y continuar"
                    )}
                  </Button>
                </form>
              </>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}

function StatusBadge({ value }: { value: string }) {
  const labels: Record<string, string> = {
    DRAFT: "Borrador",
    SUBMITTED: "Radicada",
    UNDER_REVIEW: "En revisión",
    APPROVED: "Aprobada",
    REJECTED: "Rechazada",
    NOT_CREATED: "Pendiente",
    OPEN: "Pendiente",
    SATISFIED: "Satisfecha",
    PENDING: "Pendiente de envío",
    NOT_QUEUED: "Sin enviar",
    RETRYABLE: "Pendiente de reintento",
    DELIVERED: "Enviada",
  };
  const tone =
    value === "APPROVED" || value === "SATISFIED"
      ? "bg-emerald-50 text-emerald-800"
      : value === "REJECTED"
        ? "bg-rose-50 text-rose-800"
        : value === "DRAFT"
          ? "bg-slate-100 text-slate-700"
          : "bg-sky-50 text-sky-800";
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}>
      {labels[value] ?? value}
    </span>
  );
}

function loadCitizenDashboard(supabase: SupabaseClient) {
  return Promise.all([
    apiRequest<{ items: ApplicationSummary[] }>(supabase, "/applications"),
    apiRequest<{ items: CitizenNotification[] }>(supabase, "/notifications"),
  ]);
}

type CitizenTracking = {
  application_id: string;
  local_folio: string | null;
  administrative_state: string;
  obligation_state: string;
  reconciliation_state: string;
  sync_state: string;
  external_case_id: string | null;
  payment_reference: string | null;
  obligation_amount_cop: number | null;
  obligation_currency: string | null;
  financial_state: string | null;
  applicant_name: string | null;
  applicant_document_type: string | null;
  applicant_document_number: string | null;
  address: string | null;
  review_started_at: string | null;
  reviewed_at: string | null;
  resolved_at: string | null;
  actions: Array<{
    action: string;
    to_state: string;
    reason: string | null;
    occurred_at: string;
  }>;
};

function ApplicationTracking({
  supabase,
  applicationId,
  onBack,
  onLogout,
}: {
  supabase: SupabaseClient;
  applicationId: string;
  onBack: () => void;
  onLogout: () => void;
}) {
  const [application, setApplication] = useState<CitizenTracking | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [paymentNotice, setPaymentNotice] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    const result = await apiRequest<CitizenTracking>(supabase, `/applications/${applicationId}`);
    setApplication(result);
    setError(null);
  }, [applicationId, supabase]);

  useEffect(() => {
    let active = true;
    void apiRequest<CitizenTracking>(supabase, `/applications/${applicationId}`)
      .then((result) => {
        if (active) {
          setApplication(result);
          setError(null);
        }
      })
      .catch((reason: unknown) => {
        if (active)
          setError(reason instanceof Error ? reason.message : "No se pudo cargar el seguimiento.");
      });
    return () => {
      active = false;
    };
  }, [applicationId, supabase]);

  const simulatePayment = async () => {
    setPaymentBusy(true);
    setPaymentError(null);
    setPaymentNotice(null);
    try {
      const result = await apiRequest<{
        outcome: "accepted" | "duplicate" | "financial_exception";
        transaction_id: string;
      }>(supabase, `/applications/${applicationId}/payments/simulate`, { method: "POST" });
      setPaymentNotice(
        result.outcome === "accepted"
          ? "Pago simulado confirmado. No se movió dinero."
          : "La confirmación quedó registrada para revisión financiera.",
      );
      await reload();
    } catch (reason) {
      setPaymentError(reason instanceof Error ? reason.message : "No se pudo simular el pago.");
    } finally {
      setPaymentBusy(false);
    }
  };

  const date = (value: string | null) =>
    value
      ? new Intl.DateTimeFormat("es-CO", {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "America/Bogota",
        }).format(new Date(value))
      : "Pendiente";
  const labels: Record<string, string> = {
    SUBMIT: "Solicitud radicada",
    START_REVIEW: "Revisión iniciada",
    APPROVE: "Solicitud aprobada",
    REJECT: "Solicitud rechazada",
  };

  if (error)
    return (
      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-8">
        <Notice tone="red">{error}</Notice>
        <Button className="mt-5 rounded-xl" onClick={onBack}>
          Volver al portal
        </Button>
      </main>
    );
  if (!application)
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        <Spinner label="Cargando el seguimiento de tu solicitud" />
      </main>
    );

  const resolution = application.actions.find(
    (action) => action.action === "APPROVE" || action.action === "REJECT",
  );
  const rejection = application.actions.find((action) => action.action === "REJECT");
  return (
    <div className="citizen-tracking min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-8">
          <div>
            <p className="text-sm font-semibold text-slate-950">Seguimiento de solicitud</p>
            <p className="text-xs text-slate-500">Portal municipal de demostración</p>
          </div>
          <button
            aria-label="Cerrar sesión"
            onClick={onLogout}
            className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
          >
            Cerrar sesión
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-8">
        <button
          onClick={onBack}
          className="mb-5 text-sm font-medium text-sky-700 hover:text-sky-900"
        >
          ← Volver a mis solicitudes
        </button>
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Radicado local
              </p>
              <h1 className="mt-1 text-2xl font-semibold text-slate-950">
                {application.local_folio ?? "Solicitud"}
              </h1>
            </div>
            <StatusBadge value={application.administrative_state} />
          </div>
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs text-slate-500">Estado del trámite</p>
              <p className="mt-1 font-semibold text-slate-900">
                {application.administrative_state}
              </p>
            </div>
            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs text-slate-500">Obligación</p>
              <p className="mt-1 font-semibold text-slate-900">{application.obligation_state}</p>
            </div>
            <div className="rounded-2xl bg-slate-50 p-4">
              <p className="text-xs text-slate-500">Fecha de resolución</p>
              <p className="mt-1 font-semibold text-slate-900">{date(application.resolved_at)}</p>
            </div>
          </div>
          {application.payment_reference && (
            <section className="mt-6 rounded-2xl border border-sky-200 bg-sky-50/60 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-slate-950">Recibo y obligación de pago</h2>
                  <p className="mt-1 text-sm text-slate-600">Tasa de estudio</p>
                </div>
                <StatusBadge value={application.financial_state ?? application.obligation_state} />
              </div>
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-slate-500">Radicado</dt>
                  <dd className="mt-1 font-medium text-slate-900">
                    {application.local_folio ?? "Pendiente"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Referencia de pago</dt>
                  <dd className="mt-1 font-mono font-medium text-slate-900">
                    {application.payment_reference}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Importe</dt>
                  <dd className="mt-1 font-medium text-slate-900">
                    {new Intl.NumberFormat("es-CO", {
                      style: "currency",
                      currency: application.obligation_currency ?? "COP",
                      maximumFractionDigits: 0,
                    }).format(application.obligation_amount_cop ?? 0)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Conciliación</dt>
                  <dd className="mt-1 font-medium text-slate-900">
                    {application.reconciliation_state}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Expediente simulado</dt>
                  <dd className="mt-1 font-medium text-slate-900">
                    {application.external_case_id ?? "Pendiente de sincronización"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Sincronización municipal</dt>
                  <dd className="mt-1 font-medium text-slate-900">{application.sync_state}</dd>
                </div>
              </dl>
              <p className="mt-4 text-xs leading-5 text-slate-600">
                Simulación local: no existe movimiento de dinero. No ingreses tarjetas, cuentas ni
                credenciales financieras.
              </p>
              {application.financial_state === "OPEN" && (
                <Button
                  className="mt-4 rounded-xl"
                  onClick={() => void simulatePayment()}
                  disabled={paymentBusy}
                  data-testid="simulate-payment"
                >
                  {paymentBusy ? "Procesando simulación…" : "Simular pago COP 50.000"}
                </Button>
              )}
              {paymentNotice && (
                <p className="mt-3 text-sm font-medium text-emerald-800" role="status">
                  {paymentNotice}
                </p>
              )}
              {paymentError && (
                <p className="mt-3 text-sm font-medium text-rose-800" role="alert">
                  {paymentError}
                </p>
              )}
            </section>
          )}
          {rejection && (
            <div
              className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 p-5"
              data-testid="citizen-rejection-reason"
            >
              <p className="font-semibold text-rose-950">Motivo informado</p>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-rose-900">
                {rejection.reason}
              </p>
            </div>
          )}
          {application.administrative_state === "APPROVED" && (
            <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
              <p className="font-semibold text-emerald-950">
                La solicitud aparece aprobada en el entorno de demostración.
              </p>
              <p className="mt-1 text-sm text-emerald-900">
                Fecha: {date(application.resolved_at)}. Esta constancia no tiene validez jurídica.
              </p>
              <Button className="print:hidden mt-4 rounded-xl" onClick={() => window.print()}>
                Imprimir / guardar constancia PDF
              </Button>
            </div>
          )}
          {application.administrative_state === "REJECTED" && (
            <div className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 p-5">
              <p className="font-semibold text-rose-950">Resolución de rechazo</p>
              <p className="mt-1 text-sm text-rose-900">
                Fecha: {date(application.resolved_at)}. Esta constancia no tiene validez jurídica.
              </p>
              <Button className="print:hidden mt-4 rounded-xl" onClick={() => window.print()}>
                Imprimir / guardar constancia PDF
              </Button>
            </div>
          )}
          <div className="mt-8">
            <h2 className="text-lg font-semibold text-slate-950">Historial</h2>
            <ol className="mt-4 space-y-4">
              {application.actions.map((action, index) => (
                <li
                  key={`${action.action}-${action.occurred_at}-${index}`}
                  className="flex gap-3 rounded-2xl border border-slate-100 p-4"
                >
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-sky-700" />
                  <div>
                    <p className="font-medium text-slate-900">
                      {labels[action.action] ?? action.to_state}
                    </p>
                    <p className="mt-1 text-sm text-slate-500">{date(action.occurred_at)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <p className="mt-7 text-xs leading-5 text-slate-500">
            La aprobación, el rechazo y el radicado se muestran como resultados del prototipo local
            ficticio; no reemplazan una decisión oficial.
          </p>
        </section>
        {resolution && (
          <section className="citizen-certificate" data-testid="citizen-certificate">
            <p className="text-sm font-semibold uppercase tracking-wide">
              Portal municipal · Demostración
            </p>
            <h1 className="mt-3 text-3xl font-bold">
              Constancia de {resolution.action === "APPROVE" ? "aprobación" : "rechazo"}
            </h1>
            <p className="mt-2 text-lg">Radicado local {application.local_folio}</p>
            <dl className="mt-8 grid grid-cols-2 gap-x-8 gap-y-5">
              <div>
                <dt className="text-sm font-semibold">Solicitante</dt>
                <dd>{application.applicant_name ?? "Ciudadano titular"}</dd>
              </div>
              <div>
                <dt className="text-sm font-semibold">Documento</dt>
                <dd>
                  {application.applicant_document_type} {application.applicant_document_number}
                </dd>
              </div>
              <div>
                <dt className="text-sm font-semibold">Predio</dt>
                <dd>{application.address ?? "No registrado"}</dd>
              </div>
              <div>
                <dt className="text-sm font-semibold">Resultado</dt>
                <dd>{resolution.action === "APPROVE" ? "Aprobada" : "Rechazada"}</dd>
              </div>
              <div>
                <dt className="text-sm font-semibold">Fecha de resolución</dt>
                <dd>{date(application.resolved_at)}</dd>
              </div>
              {resolution.reason && (
                <div className="col-span-2">
                  <dt className="text-sm font-semibold">Motivo de rechazo</dt>
                  <dd className="whitespace-pre-wrap">{resolution.reason}</dd>
                </div>
              )}
            </dl>
            <p className="mt-10 border-t border-slate-300 pt-4 text-xs">
              Documento de demostración generado desde el estado consultado por el ciudadano. No es
              una resolución oficial y no tiene validez jurídica.
            </p>
          </section>
        )}
      </main>
    </div>
  );
}

function CitizenDashboard({
  supabase,
  profile,
  onNew,
  onResume,
  onTrack,
  onLogout,
}: {
  supabase: SupabaseClient;
  profile: Person[];
  onNew: () => void;
  onResume: (applicationId: string) => void;
  onTrack: (applicationId: string) => void;
  onLogout: () => void;
}) {
  const [applications, setApplications] = useState<ApplicationSummary[]>([]);
  const [notifications, setNotifications] = useState<CitizenNotification[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedPerson, setSelectedPerson] = useState(profile[0]?.person_id ?? "");

  async function reload() {
    setBusy(true);
    setError(null);
    try {
      const [appResult, noticeResult] = await loadCitizenDashboard(supabase);
      setApplications(appResult.items);
      setNotifications(noticeResult.items);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudieron cargar tus solicitudes.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let active = true;
    void loadCitizenDashboard(supabase)
      .then(([appResult, noticeResult]) => {
        if (active) {
          setApplications(appResult.items);
          setNotifications(noticeResult.items);
        }
      })
      .catch((reason: unknown) => {
        if (active)
          setError(
            reason instanceof Error ? reason.message : "No se pudieron cargar tus solicitudes.",
          );
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [supabase]);

  const drafts = applications.filter((item) => item.administrative_state === "DRAFT");
  const filed = applications.filter((item) => item.administrative_state !== "DRAFT");
  const accountName =
    profile.find((item) => item.person_id === selectedPerson)?.display_name ??
    profile[0]?.display_name ??
    "Cuenta ciudadana";

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-950">Portal ciudadano</p>
              <p className="text-xs text-slate-500">Trámites y seguimiento</p>
            </div>
          </div>
          <div className="flex items-center gap-2 sm:gap-4">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium text-slate-800">{accountName}</p>
              <p className="text-xs text-slate-500">
                {profile.length > 1 ? `${profile.length} perfiles autorizados` : "Cuenta ciudadana"}
              </p>
            </div>
            <button
              aria-label="Cerrar sesión"
              onClick={onLogout}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-8 sm:py-10">
        <Notice tone="amber">
          <strong>Prototipo con datos ficticios.</strong> No es un servicio oficial de Mosquera y el
          radicado local no tiene validez jurídica.
        </Notice>
        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_320px]">
          <section>
            <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
              <div>
                <p className="text-sm font-semibold text-sky-700">Espacio ciudadano</p>
                <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-950">
                  Hola, {accountName.split(" ")[0]}
                </h1>
                <p className="mt-2 text-sm text-slate-500">
                  Prepara una solicitud o continúa donde la dejaste.
                </p>
              </div>
              {profile.length > 1 && (
                <div className="min-w-56">
                  <Label>Solicitar como</Label>
                  <select
                    value={selectedPerson}
                    onChange={(event) => setSelectedPerson(event.target.value)}
                    className={fieldClass()}
                  >
                    {profile.map((person) => (
                      <option key={person.person_id} value={person.person_id}>
                        {person.display_name}
                        {person.person_kind === "LEGAL" ? " · entidad representada" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <Button className="h-12 shrink-0 rounded-xl px-5" onClick={onNew}>
                <Plus className="mr-2 h-4 w-4" /> Nueva solicitud
              </Button>
            </div>

            {error && (
              <div className="mt-6">
                <Notice tone="red">{error}</Notice>
              </div>
            )}
            <div className="mt-7 grid gap-4 sm:grid-cols-3">
              <StatCard
                label="Solicitudes radicadas"
                value={String(filed.length)}
                icon={<FileText className="h-5 w-5" />}
              />
              <StatCard
                label="Borradores"
                value={String(drafts.length)}
                icon={<Paperclip className="h-5 w-5" />}
              />
              <StatCard
                label="Notificaciones"
                value={String(notifications.length)}
                icon={<Bell className="h-5 w-5" />}
              />
            </div>

            <div className="mt-8 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-950">Mis solicitudes</h2>
              <button
                type="button"
                onClick={() => void reload()}
                className="text-sm font-medium text-sky-700 hover:text-sky-900"
              >
                Actualizar
              </button>
            </div>
            {busy ? (
              <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
                <Spinner label="Cargando solicitudes" />
              </div>
            ) : applications.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-sky-700">
                  <Home className="h-6 w-6" />
                </div>
                <h3 className="mt-4 font-semibold text-slate-900">Aún no tienes solicitudes</h3>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-500">
                  Cuando comiences una solicitud, aparecerá aquí junto con su estado.
                </p>
                <Button className="mt-5 rounded-xl" onClick={onNew}>
                  <Plus className="mr-2 h-4 w-4" /> Empezar solicitud
                </Button>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {applications.map((application) => (
                  <button
                    key={application.application_id}
                    type="button"
                    data-testid={`application-${application.administrative_state.toLowerCase()}`}
                    onClick={() =>
                      application.administrative_state === "DRAFT"
                        ? onResume(application.application_id)
                        : onTrack(application.application_id)
                    }
                    className="flex w-full flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-sky-300 hover:shadow-md sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-4">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                        {application.local_folio ? (
                          <FileText className="h-5 w-5" />
                        ) : (
                          <Paperclip className="h-5 w-5" />
                        )}
                      </div>
                      <div>
                        <p className="font-semibold text-slate-950">
                          {application.local_folio ?? "Solicitud en borrador"}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Creada el{" "}
                          {new Intl.DateTimeFormat("es-CO", { dateStyle: "medium" }).format(
                            new Date(application.created_at),
                          )}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <StatusBadge value={application.administrative_state} />
                          {application.administrative_state !== "DRAFT" && (
                            <StatusBadge value={application.obligation_state} />
                          )}
                        </div>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-2 text-sm font-medium text-sky-700">
                      {application.administrative_state === "DRAFT"
                        ? "Continuar borrador"
                        : "Ver seguimiento"}
                      <ChevronRight className="h-4 w-4" />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <aside className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
                  <Bell className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-semibold text-slate-950">Notificaciones</h2>
                  <p className="text-xs text-slate-500">Actualizaciones de tus trámites</p>
                </div>
              </div>
              {notifications.length ? (
                <div className="mt-4 space-y-3">
                  {notifications.slice(0, 4).map((notice) => (
                    <div key={notice.id} className="border-t border-slate-100 pt-3">
                      <p className="text-sm text-slate-800">
                        {notice.notification_type === "APPLICATION_SUBMITTED"
                          ? "Tu solicitud fue radicada"
                          : notice.notification_type}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {notice.local_folio ?? "Solicitud"} ·{" "}
                        {new Intl.DateTimeFormat("es-CO", { dateStyle: "medium" }).format(
                          new Date(notice.created_at),
                        )}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-4 text-sm leading-6 text-slate-500">
                  Tus avisos aparecerán cuando haya cambios.
                </p>
              )}
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="font-semibold text-slate-950">¿Necesitas ayuda?</h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Completa los pasos en orden. Puedes guardar un borrador y retomarlo luego.
              </p>
              <div className="mt-4 flex items-center gap-2 text-xs text-slate-500">
                <ShieldCheck className="h-4 w-4 text-emerald-600" /> Los archivos se guardan en un
                espacio privado.
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}

function StatCard({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-sm text-slate-500">{label}</span>
        <span className="text-sky-700">{icon}</span>
      </div>
      <p className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">{value}</p>
    </div>
  );
}

function initialWizard(personId: string): WizardValues {
  return {
    applicant_person_id: personId,
    property_id: null,
    property_source: "catalog",
    declared_relation: "owner",
    other_relation_detail: null,
    truth_confirmed: false,
    manual_property: null,
    intervention: {
      property_type: "",
      current_use: "",
      modification_type: "remodeling",
      description: "",
      existing_area_m2: null,
      intervention_area_m2: null,
      affects_structure: false,
      changes_built_area: false,
      justification: "",
    },
  };
}

function relationLabel(value: string): string {
  return (
    (
      {
        OWNER: "Propietario",
        CO_OWNER: "Copropietario",
        AUTHORIZED_REPRESENTATIVE: "Representante autorizado",
        OTHER: "Otra",
      } as Record<string, string>
    )[value] ?? value
  );
}

function CitizenWizard({
  supabase,
  profile,
  applicationId: initialId,
  onBack,
  onSubmitted,
}: {
  supabase: SupabaseClient;
  profile: Person[];
  applicationId: string | null;
  onBack: () => void;
  onSubmitted: (folio: string) => void;
}) {
  const [step, setStep] = useState(1);
  const [applicationId, setApplicationId] = useState<string | null>(initialId);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [searchType, setSearchType] = useState<
    "cadastral_code" | "registry_number" | "linked_person"
  >("cadastral_code");
  const [searchQuery, setSearchQuery] = useState("");
  const [properties, setProperties] = useState<Property[]>([]);
  const [busy, setBusy] = useState(Boolean(initialId));
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ url: string; type: string } | null>(null);
  const form = useForm<WizardValues>({
    resolver: zodResolver(wizardSchema),
    mode: "onChange",
    defaultValues: initialWizard(profile[0]?.person_id ?? "00000000-0000-4000-8000-000000000000"),
  });
  const values = useWatch({ control: form.control }) as WizardValues;
  const resetForm = form.reset;
  const selectedPerson = profile.find((person) => person.person_id === values.applicant_person_id);
  const selectedProperty = properties.find(
    (property) => property.property_id === values.property_id,
  );

  const loadDetail = useCallback(
    async (id: string) => {
      return apiRequest<Record<string, unknown> & { attachments?: Attachment[] }>(
        supabase,
        `/applications/${id}`,
      );
    },
    [supabase],
  );

  useEffect(() => {
    if (!initialId) return;
    let active = true;
    void loadDetail(initialId)
      .then((data) => {
        if (!active) return;
        setAttachments(data.attachments ?? []);
        const source = data.property_source === "CATALOG" ? "catalog" : "manual_declaration";
        const manualIdentifier = String(
          data.cadastral_code ?? data.registry_number ?? data.other_identifier ?? "",
        );
        const manualType = data.cadastral_code
          ? "cadastral_code"
          : data.registry_number
            ? "registry_number"
            : "other";
        const relation =
          (
            {
              OWNER: "owner",
              CO_OWNER: "co_owner",
              AUTHORIZED_REPRESENTATIVE: "authorized_representative",
              OTHER: "other",
            } as Record<string, WizardValues["declared_relation"]>
          )[String(data.declared_relation)] ?? "owner";
        resetForm({
          applicant_person_id: String(data.applicant_person_id ?? profile[0]?.person_id ?? ""),
          property_id: data.property_id ? String(data.property_id) : null,
          property_source: source,
          declared_relation: relation,
          other_relation_detail: data.other_detail ? String(data.other_detail) : null,
          truth_confirmed: Boolean(data.truth_confirmed),
          manual_property:
            source === "manual_declaration"
              ? {
                  address: String(data.address ?? ""),
                  identifier_type: manualType,
                  identifier_value: manualIdentifier.replace(/^other:/, ""),
                }
              : null,
          intervention: {
            property_type: String(data.property_type ?? ""),
            current_use: String(data.current_use ?? ""),
            modification_type: String(
              data.modification_type ?? "remodeling",
            ) as WizardValues["intervention"]["modification_type"],
            description: String(data.description ?? ""),
            existing_area_m2: data.existing_area_m2 == null ? null : Number(data.existing_area_m2),
            intervention_area_m2:
              data.intervention_area_m2 == null ? null : Number(data.intervention_area_m2),
            affects_structure: Boolean(data.affects_structure),
            changes_built_area: Boolean(data.changes_built_area),
            justification: String(data.justification ?? ""),
          },
        });
      })
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : "No se pudo cargar el borrador."),
      )
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [initialId, loadDetail, profile, resetForm]);

  async function saveDraft(): Promise<string | null> {
    setError(null);
    setNotice(null);
    const parsed = wizardSchema.safeParse(form.getValues());
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".") as keyof WizardValues;
        form.setError(key, { type: "validate", message: issue.message });
      }
      setError(parsed.error.issues[0]?.message ?? "Completa los campos requeridos.");
      return null;
    }
    setBusy(true);
    try {
      const result = await apiRequest<{ application_id: string }>(
        supabase,
        applicationId ? `/applications/${applicationId}` : "/applications",
        {
          method: applicationId ? "PATCH" : "POST",
          body: parsed.data,
        },
      );
      const savedId = applicationId ?? result.application_id;
      setApplicationId(savedId);
      setNotice("Borrador guardado. Puedes retomarlo desde tu espacio ciudadano.");
      return savedId;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo guardar el borrador.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function searchProperties(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearching(true);
    setError(null);
    setProperties([]);
    try {
      const params = new URLSearchParams({ query: searchQuery.trim(), type: searchType });
      const result = await apiRequest<{ items: Property[] }>(supabase, `/properties?${params}`);
      setProperties(result.items);
      if (!result.items.length)
        setNotice(
          "No encontramos una coincidencia vinculada. Puedes continuar con identificación manual pendiente de revisión.",
        );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo buscar el predio.");
    } finally {
      setSearching(false);
    }
  }

  function setPropertySource(source: WizardValues["property_source"]) {
    form.setValue("property_source", source, { shouldDirty: true, shouldValidate: true });
    if (source === "manual_declaration") {
      form.setValue("property_id", null);
      form.setValue("manual_property", {
        address: "",
        identifier_type: "cadastral_code",
        identifier_value: "",
      });
    } else {
      form.setValue("manual_property", null);
    }
  }

  async function advance(next: number) {
    const id = await saveDraft();
    if (id) {
      setStep(next);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  async function uploadFiles(fileList: FileList | null) {
    if (!fileList?.length) return;
    setError(null);
    setNotice(null);
    const id = applicationId ?? (await saveDraft());
    if (!id) return;
    setBusy(true);
    try {
      for (const file of Array.from(fileList)) {
        const currentCount = attachments.length;
        if (currentCount >= 5) throw new Error("Una solicitud admite máximo cinco archivos.");
        if (file.size < 1 || file.size > 5 * 1024 * 1024)
          throw new Error(`${file.name}: el límite es 5 MB por archivo.`);
        if (!["application/pdf", "image/jpeg", "image/png"].includes(file.type))
          throw new Error(`${file.name}: usa un archivo PDF, JPG o PNG válido.`);
        const intent = await apiRequest<{
          attachment_id: string;
          path: string;
          upload_token: string;
        }>(supabase, `/applications/${id}/attachments/upload-intents`, {
          method: "POST",
          body: { filename: file.name, declared_content_type: file.type, size_bytes: file.size },
        });
        const { error: storageError } = await supabase.storage
          .from("case-attachments")
          .uploadToSignedUrl(intent.path, intent.upload_token, file, {
            contentType: file.type,
            upsert: false,
          });
        if (storageError)
          throw new Error(`${file.name}: no se pudo cargar al almacenamiento privado.`);
        await apiRequest(
          supabase,
          `/applications/${id}/attachments/${intent.attachment_id}/complete`,
          { method: "POST" },
        );
        const latest = await loadDetail(id);
        setAttachments(latest.attachments ?? []);
      }
      setNotice("Anexo cargado y validado por contenido.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo validar el archivo.");
      if (id) {
        try {
          const latest = await loadDetail(id);
          setAttachments(latest.attachments ?? []);
        } catch {
          /* Preserve original upload error. */
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function removeAttachment(attachmentId: string) {
    if (!applicationId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(supabase, `/applications/${applicationId}/attachments/${attachmentId}`, {
        method: "DELETE",
      });
      setAttachments((items) => items.filter((item) => item.id !== attachmentId));
      setNotice("Anexo retirado del borrador.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo retirar el anexo.");
    } finally {
      setBusy(false);
    }
  }

  async function openPreview(attachment: Attachment) {
    if (!applicationId) return;
    setError(null);
    try {
      const result = await apiRequest<{ url: string }>(
        supabase,
        `/applications/${applicationId}/attachments/${attachment.id}/download`,
      );
      setPreview({ url: result.url, type: attachment.media_type });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo preparar la vista previa.");
    }
  }

  async function submit() {
    if (!applicationId) {
      setError("Guarda el borrador antes de radicar.");
      return;
    }
    if (!form.getValues("truth_confirmed")) {
      setError("Confirma la declaración de veracidad para continuar.");
      return;
    }
    const id = await saveDraft();
    if (!id) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const key = crypto.randomUUID();
      const result = await apiRequest<{ local_folio: string }>(
        supabase,
        `/applications/${id}/submit`,
        {
          method: "POST",
          headers: { "Idempotency-Key": key },
        },
      );
      onSubmitted(result.local_folio);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudo radicar.");
    } finally {
      setBusy(false);
    }
  }

  const currentStep = [
    "Identificación del predio",
    "Modificación solicitada",
    "Documentos de soporte",
    "Confirmación",
  ][step - 1];
  const filledAttachmentCount = attachments.filter(
    (item) => item.upload_state === "VALIDATED",
  ).length;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-8">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-950"
          >
            <ArrowLeft className="h-4 w-4" /> Guardar y salir
          </button>
          <span className="hidden text-sm font-semibold text-slate-800 sm:block">
            Nueva solicitud
          </span>
          <span className="text-xs text-slate-500">Paso {step} de 4</span>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-8 sm:py-10">
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
          Prototipo con datos ficticios. El radicado local no equivale a una radicación oficial.
        </div>
        <div className="mt-7 grid grid-cols-4 gap-2" aria-label="Progreso de solicitud">
          {[1, 2, 3, 4].map((index) => (
            <div
              key={index}
              className={`h-1.5 rounded-full ${index <= step ? "bg-sky-700" : "bg-slate-200"}`}
            />
          ))}
        </div>
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
          <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
            <p className="text-sm font-semibold text-sky-700">Paso {step}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">
              {currentStep}
            </h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              {step === 1
                ? "Indica para quién y sobre qué inmueble preparas la solicitud."
                : step === 2
                  ? "Describe el trabajo que quieres realizar en el inmueble."
                  : step === 3
                    ? "Adjunta los soportes que quieres aportar para la revisión humana."
                    : "Revisa la información y confirma tu declaración."}
            </p>
            {(error || notice) && (
              <div className="mt-5">
                {error && <Notice tone="red">{error}</Notice>}
                {notice && !error && <Notice tone="green">{notice}</Notice>}
              </div>
            )}

            {step === 1 && (
              <div className="mt-7 space-y-7">
                <div>
                  <Label required>Solicitante</Label>
                  <select
                    {...form.register("applicant_person_id")}
                    className={fieldClass(Boolean(form.formState.errors.applicant_person_id))}
                  >
                    {profile.map((person) => (
                      <option key={person.person_id} value={person.person_id}>
                        {person.display_name}
                        {person.person_kind === "LEGAL" ? " · representación sintética" : ""}
                      </option>
                    ))}
                  </select>
                  <FieldError>{form.formState.errors.applicant_person_id?.message}</FieldError>
                  <p className="mt-2 text-xs text-slate-500">
                    Solo puedes elegir personas y entidades vinculadas expresamente a tu cuenta.
                  </p>
                </div>
                <div className="space-y-4">
                  <div>
                    <Label>Buscar en el catálogo ficticio</Label>
                    <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                      <select
                        value={searchType}
                        onChange={(event) => setSearchType(event.target.value as typeof searchType)}
                        className={`${fieldClass()} sm:w-52`}
                        aria-label="Tipo de búsqueda"
                      >
                        <option value="cadastral_code">Ficha catastral</option>
                        <option value="registry_number">Matrícula inmobiliaria</option>
                        <option value="linked_person">Documento vinculado</option>
                      </select>
                      <form
                        className="flex flex-1 gap-2"
                        onSubmit={(event) => void searchProperties(event)}
                      >
                        <input
                          value={searchQuery}
                          onChange={(event) => setSearchQuery(event.target.value)}
                          className={fieldClass()}
                          placeholder={
                            searchType === "cadastral_code"
                              ? "25 dígitos, incluidos los ceros"
                              : "Número del identificador"
                          }
                        />
                        <Button
                          type="submit"
                          disabled={searching}
                          className="mt-1.5 h-12 shrink-0 rounded-xl px-4"
                        >
                          {searching ? (
                            <Spinner label="" />
                          ) : (
                            <>
                              <Search className="mr-2 h-4 w-4" /> Buscar
                            </>
                          )}
                        </Button>
                      </form>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">
                      Los resultados muestran solo predios vinculados a una persona autorizada. La
                      coincidencia no acredita permiso para intervenir.
                    </p>
                  </div>
                  {properties.length > 0 && (
                    <div className="space-y-2">
                      {properties.map((property) => (
                        <button
                          key={property.property_id}
                          type="button"
                          onClick={() => {
                            form.setValue("property_id", property.property_id, {
                              shouldDirty: true,
                            });
                            form.setValue("property_source", "catalog", { shouldDirty: true });
                            form.setValue("manual_property", null);
                          }}
                          className={`w-full rounded-2xl border p-4 text-left transition ${values.property_id === property.property_id ? "border-sky-600 bg-sky-50 ring-2 ring-sky-100" : "border-slate-200 hover:border-sky-300"}`}
                        >
                          <span className="flex items-start justify-between gap-4">
                            <span>
                              <span className="block text-sm font-semibold text-slate-900">
                                {property.address}
                              </span>
                              <span className="mt-1 block text-xs text-slate-500">
                                Ficha {property.cadastral_code ?? "No disponible"} · Matrícula{" "}
                                {property.registry_number ?? "No disponible"}
                              </span>
                            </span>
                            {values.property_id === property.property_id && (
                              <CheckCircle2 className="h-5 w-5 shrink-0 text-sky-700" />
                            )}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {selectedProperty && (
                    <Notice tone="green">
                      Predio seleccionado del catálogo ficticio. Su relación y los soportes seguirán
                      pendientes de revisión humana.
                    </Notice>
                  )}
                </div>
                <div className="rounded-2xl border border-slate-200 p-4">
                  <label className="flex cursor-pointer items-start gap-3">
                    <input
                      type="radio"
                      name="property_source"
                      checked={values.property_source === "manual_declaration"}
                      onChange={() => setPropertySource("manual_declaration")}
                      className="mt-1 h-4 w-4 accent-sky-700"
                    />
                    <span>
                      <strong className="block text-sm text-slate-900">
                        Identificar el inmueble manualmente
                      </strong>
                      <span className="mt-1 block text-xs leading-5 text-slate-500">
                        Se conservará una declaración pendiente; el catálogo no se modificará.
                      </span>
                    </span>
                  </label>
                  {values.property_source === "manual_declaration" && (
                    <div className="mt-4 grid gap-4 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <Label required>Dirección del inmueble</Label>
                        <input
                          aria-label="Dirección del inmueble"
                          value={values.manual_property?.address ?? ""}
                          onChange={(event) =>
                            form.setValue(
                              "manual_property",
                              {
                                ...(values.manual_property ?? {
                                  identifier_type: "cadastral_code",
                                  identifier_value: "",
                                }),
                                address: event.target.value,
                              },
                              { shouldValidate: true },
                            )
                          }
                          className={fieldClass(Boolean(form.formState.errors.manual_property))}
                          maxLength={180}
                        />
                      </div>
                      <div>
                        <Label required>Tipo de identificador</Label>
                        <select
                          value={values.manual_property?.identifier_type ?? "cadastral_code"}
                          onChange={(event) =>
                            form.setValue(
                              "manual_property",
                              {
                                ...(values.manual_property ?? {
                                  address: "",
                                  identifier_value: "",
                                }),
                                identifier_type: event.target.value as
                                  "cadastral_code" | "registry_number" | "other",
                              },
                              { shouldValidate: true },
                            )
                          }
                          className={fieldClass()}
                        >
                          <option value="cadastral_code">Ficha catastral</option>
                          <option value="registry_number">Matrícula inmobiliaria</option>
                          <option value="other">Otro identificador</option>
                        </select>
                      </div>
                      <div>
                        <Label required>Identificador</Label>
                        <input
                          aria-label="Identificador del inmueble"
                          value={values.manual_property?.identifier_value ?? ""}
                          onChange={(event) =>
                            form.setValue(
                              "manual_property",
                              {
                                ...(values.manual_property ?? {
                                  address: "",
                                  identifier_type: "cadastral_code",
                                }),
                                identifier_value: event.target.value,
                              },
                              { shouldValidate: true },
                            )
                          }
                          className={fieldClass(Boolean(form.formState.errors.manual_property))}
                          maxLength={80}
                          inputMode={
                            values.manual_property?.identifier_type === "cadastral_code"
                              ? "numeric"
                              : "text"
                          }
                        />
                        <FieldError>{form.formState.errors.manual_property?.message}</FieldError>
                      </div>
                    </div>
                  )}
                </div>
                <div>
                  <Label required>Relación con el inmueble</Label>
                  <select {...form.register("declared_relation")} className={fieldClass()}>
                    <option value="owner">Propietario</option>
                    <option value="co_owner">Copropietario</option>
                    <option value="authorized_representative">Representante autorizado</option>
                    <option value="other">Otra</option>
                  </select>
                  <p className="mt-2 text-xs leading-5 text-slate-500">
                    Esta declaración no se valida automáticamente. Un funcionario deberá revisar los
                    soportes en una misión posterior.
                  </p>
                  {values.declared_relation === "other" && (
                    <div className="mt-3">
                      <Label required>Describe la relación</Label>
                      <input
                        {...form.register("other_relation_detail")}
                        className={fieldClass(Boolean(form.formState.errors.other_relation_detail))}
                        maxLength={240}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="mt-7 space-y-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label required>Tipo de inmueble</Label>
                    <input
                      {...form.register("intervention.property_type")}
                      className={fieldClass()}
                      maxLength={80}
                      placeholder="Ej. vivienda, local"
                    />
                  </div>
                  <div>
                    <Label required>Uso actual</Label>
                    <input
                      {...form.register("intervention.current_use")}
                      className={fieldClass()}
                      maxLength={80}
                      placeholder="Ej. residencial, comercial"
                    />
                  </div>
                </div>
                <div>
                  <Label required>Tipo de intervención</Label>
                  <select
                    {...form.register("intervention.modification_type")}
                    className={fieldClass()}
                  >
                    <option value="remodeling">Remodelación</option>
                    <option value="interior_layout">Adecuación interior</option>
                    <option value="facade">Fachada</option>
                    <option value="structural">Intervención estructural</option>
                    <option value="extension">Ampliación</option>
                    <option value="other">Otra</option>
                  </select>
                </div>
                <div>
                  <Label>Descripción</Label>
                  <textarea
                    {...form.register("intervention.description")}
                    className={`${fieldClass()} min-h-28 resize-y`}
                    maxLength={4000}
                    placeholder="Describe los trabajos propuestos."
                  />
                  <p className="mt-1 text-right text-xs text-slate-400">
                    {values.intervention.description.length}/4000
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label>Área existente (m²)</Label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      {...form.register("intervention.existing_area_m2", {
                        setValueAs: (value: string) => (value === "" ? null : Number(value)),
                      })}
                      className={fieldClass()}
                    />
                  </div>
                  <div>
                    <Label>Área a intervenir (m²)</Label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      {...form.register("intervention.intervention_area_m2", {
                        setValueAs: (value: string) => (value === "" ? null : Number(value)),
                      })}
                      className={fieldClass()}
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <label className="flex flex-1 items-start gap-3 rounded-xl border border-slate-200 p-4">
                    <input
                      type="checkbox"
                      {...form.register("intervention.affects_structure")}
                      className="mt-1 h-4 w-4 accent-sky-700"
                    />
                    <span className="text-sm text-slate-700">Afecta elementos estructurales</span>
                  </label>
                  <label className="flex flex-1 items-start gap-3 rounded-xl border border-slate-200 p-4">
                    <input
                      type="checkbox"
                      {...form.register("intervention.changes_built_area")}
                      className="mt-1 h-4 w-4 accent-sky-700"
                    />
                    <span className="text-sm text-slate-700">Modifica el área construida</span>
                  </label>
                </div>
                <div>
                  <Label required>Justificación</Label>
                  <textarea
                    {...form.register("intervention.justification")}
                    className={`${fieldClass()} min-h-24 resize-y`}
                    maxLength={2000}
                    placeholder="Explica el motivo de la intervención."
                  />
                  <FieldError>
                    {form.formState.errors.intervention?.justification?.message}
                  </FieldError>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="mt-7 space-y-5">
                <Notice>
                  Adjunta de 1 a 5 archivos PDF, JPG o PNG de hasta 5 MB cada uno. La validación
                  comprueba el contenido real y no solo el nombre.
                </Notice>
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center transition hover:border-sky-400 hover:bg-sky-50">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-sky-700 shadow-sm">
                    <UploadCloud className="h-6 w-6" />
                  </span>
                  <span className="mt-4 text-sm font-semibold text-slate-900">
                    Seleccionar documentos
                  </span>
                  <span className="mt-1 text-xs text-slate-500">
                    PDF, JPG o PNG · máximo 5 MB por archivo
                  </span>
                  <input
                    type="file"
                    className="sr-only"
                    accept="application/pdf,image/jpeg,image/png"
                    multiple
                    onChange={(event) => {
                      void uploadFiles(event.target.files);
                      event.target.value = "";
                    }}
                  />
                </label>
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-slate-700">Documentos adjuntos</span>
                  <span className="text-slate-500">{filledAttachmentCount} de 5 validados</span>
                </div>
                {attachments.length ? (
                  <div className="space-y-2">
                    {attachments.map((attachment) => (
                      <div
                        key={attachment.id}
                        className="flex items-center gap-3 rounded-2xl border border-slate-200 p-3"
                      >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
                          <FileText className="h-5 w-5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-slate-900">
                            {attachment.file_name ?? "Documento"}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {(attachment.size_bytes / 1024 / 1024).toFixed(2)} MB ·{" "}
                            {attachment.upload_state === "VALIDATED"
                              ? "Validado"
                              : attachment.upload_state === "REJECTED"
                                ? "Rechazado"
                                : "Pendiente"}
                          </p>
                        </div>
                        {attachment.upload_state === "VALIDATED" && (
                          <button
                            type="button"
                            onClick={() => void openPreview(attachment)}
                            className="rounded-lg px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50"
                          >
                            Vista previa
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`Retirar ${attachment.file_name ?? "documento"}`}
                          onClick={() => void removeAttachment(attachment.id)}
                          disabled={busy}
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl bg-slate-50 px-4 py-5 text-center text-sm text-slate-500">
                    Aún no has adjuntado documentos.
                  </div>
                )}
                <p className="text-xs leading-5 text-slate-500">
                  Una carga y el registro de su metadata ocurren en servicios separados. Si una
                  operación queda incompleta, se conserva como pendiente para recuperación y no se
                  considera válida para radicar.
                </p>
              </div>
            )}

            {step === 4 && (
              <div className="mt-7 space-y-5">
                <div className="rounded-2xl border border-slate-200 p-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Solicitante
                  </p>
                  <p className="mt-2 font-semibold text-slate-950">
                    {selectedPerson?.display_name ?? "No seleccionado"}
                  </p>
                  <p className="mt-1 text-sm text-slate-500">
                    {selectedPerson?.documents[0]?.type} · {selectedPerson?.documents[0]?.number}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 p-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Inmueble
                  </p>
                  <p className="mt-2 font-semibold text-slate-950">
                    {values.property_source === "catalog"
                      ? (selectedProperty?.address ?? "Predio del catálogo seleccionado")
                      : values.manual_property?.address}
                  </p>
                  <p className="mt-1 text-sm text-slate-500">
                    {values.property_source === "catalog"
                      ? "Catálogo de demostración"
                      : "Identificación manual · pendiente de revisión"}
                  </p>
                  <p className="mt-2 text-xs text-slate-500">
                    Relación declarada: {relationLabel(values.declared_relation)}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 p-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Intervención
                  </p>
                  <p className="mt-2 font-semibold text-slate-950">
                    {values.intervention.property_type || "Tipo de inmueble pendiente"} ·{" "}
                    {values.intervention.modification_type}
                  </p>
                  <p className="mt-1 text-sm leading-6 text-slate-600">
                    {values.intervention.description || "Sin descripción"}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 p-5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Soportes
                  </p>
                  <p className="mt-2 font-semibold text-slate-950">
                    {filledAttachmentCount} archivo(s) validados
                  </p>
                  <ul className="mt-2 space-y-1 text-sm text-slate-600">
                    {attachments
                      .filter((item) => item.upload_state === "VALIDATED")
                      .map((item) => (
                        <li key={item.id}>{item.file_name}</li>
                      ))}
                  </ul>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-sky-50/60 p-5">
                  <p className="font-semibold text-slate-950">
                    Al radicar, se creará un radicado local de demostración.
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    Se registrará una obligación de COP 50.000 con estado pendiente. No se procesará
                    ni confirmará ningún pago. Las decisiones sobre titularidad y suficiencia
                    documental requieren revisión humana.
                  </p>
                </div>
                <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 p-4">
                  <input
                    type="checkbox"
                    checked={values.truth_confirmed}
                    onChange={(event) =>
                      form.setValue("truth_confirmed", event.target.checked, { shouldDirty: true })
                    }
                    className="mt-1 h-4 w-4 accent-sky-700"
                  />
                  <span className="text-sm leading-6 text-slate-700">
                    Declaro que revisé la información y que corresponde a la solicitud que deseo
                    presentar.
                  </span>
                </label>
              </div>
            )}

            <div className="mt-8 flex flex-col-reverse justify-between gap-3 border-t border-slate-100 pt-5 sm:flex-row">
              <div className="flex gap-2">
                {step > 1 && (
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-xl"
                    onClick={() => setStep(step - 1)}
                    disabled={busy}
                  >
                    <ChevronLeft className="mr-1 h-4 w-4" /> Anterior
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl"
                  onClick={() => void saveDraft()}
                  disabled={busy}
                >
                  {busy ? <Spinner label="Guardando" /> : "Guardar borrador"}
                </Button>
              </div>
              {step < 4 ? (
                <Button
                  type="button"
                  className="rounded-xl px-5"
                  onClick={() => void advance(step + 1)}
                  disabled={busy}
                >
                  {busy ? (
                    <Spinner label="Guardando" />
                  ) : (
                    <>
                      Continuar <ChevronRight className="ml-2 h-4 w-4" />
                    </>
                  )}
                </Button>
              ) : (
                <Button
                  type="button"
                  className="rounded-xl px-5"
                  onClick={() => void submit()}
                  disabled={busy || !values.truth_confirmed}
                >
                  {busy ? (
                    <Spinner label="Radicando" />
                  ) : (
                    <>
                      Radicar solicitud <Check className="ml-2 h-4 w-4" />
                    </>
                  )}
                </Button>
              )}
            </div>
          </section>
          <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Tu progreso
              </p>
              <div className="mt-4 space-y-4">
                {[
                  "Identificación del predio",
                  "Modificación solicitada",
                  "Documentos de soporte",
                  "Confirmación",
                ].map((label, index) => (
                  <div key={label} className="flex items-start gap-3">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${step === index + 1 ? "bg-sky-700 text-white" : step > index + 1 ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-500"}`}
                    >
                      {step > index + 1 ? <Check className="h-4 w-4" /> : index + 1}
                    </span>
                    <div>
                      <p
                        className={`text-sm ${step === index + 1 ? "font-semibold text-slate-950" : "text-slate-600"}`}
                      >
                        {label}
                      </p>
                      {step === index + 1 && (
                        <p className="mt-0.5 text-xs text-slate-400">En curso</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <p className="font-semibold text-slate-950">Datos protegidos</p>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Los soportes se guardan en un bucket privado. El acceso requiere autorización de tu
                sesión.
              </p>
            </div>
          </aside>
        </div>
      </main>
      {preview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Vista previa del anexo"
          className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/70 p-4"
        >
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <p className="font-semibold text-slate-900">Vista previa</p>
              <button
                type="button"
                aria-label="Cerrar vista previa"
                onClick={() => setPreview(null)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-slate-100 p-4">
              {preview.type.startsWith("image/") ? (
                <img
                  src={preview.url}
                  className="mx-auto max-h-[78vh] max-w-full rounded-lg object-contain"
                  alt="Vista previa del anexo"
                />
              ) : (
                <iframe
                  src={preview.url}
                  title="Vista previa PDF"
                  className="h-[78vh] w-full rounded-lg bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SubmittedScreen({ folio, onHome }: { folio: string; onHome: () => void }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-7 text-center shadow-sm sm:p-10">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
          <CheckCircle2 className="h-9 w-9" />
        </div>
        <p className="mt-6 text-sm font-semibold text-emerald-700">Envío recibido</p>
        <h1 className="mt-2 text-2xl font-semibold text-slate-950">Tu solicitud quedó radicada</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          Este es un folio local de demostración. No es una constancia oficial ni tiene validez
          jurídica.
        </p>
        <div className="mt-6 rounded-2xl bg-slate-50 px-5 py-4">
          <p className="text-xs uppercase tracking-wide text-slate-500">Número de radicado</p>
          <p
            className="mt-2 font-mono text-xl font-semibold tracking-wide text-slate-950"
            data-testid="submitted-folio"
          >
            {folio}
          </p>
        </div>
        <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-left">
          <p className="font-semibold text-amber-900">Estado del trámite: Radicada</p>
          <p className="mt-2 text-sm leading-6 text-amber-900">
            Obligación demo: COP 50.000 · pendiente. No se ha realizado ni confirmado un pago. La
            revisión de identidad, relación y soportes está pendiente de validación humana.
          </p>
        </div>
        <Button className="mt-7 h-12 w-full rounded-xl" onClick={onHome}>
          Volver a mis solicitudes
        </Button>
      </div>
    </main>
  );
}

export function App() {
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadedProfileSubject, setLoadedProfileSubject] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [wizardMode, setWizardMode] = useState(false);
  const [resumeId, setResumeId] = useState<string | null>(null);
  const [trackingId, setTrackingId] = useState<string | null>(null);
  const [officerSession, setOfficerSession] = useState<OfficerSession | null>(null);
  const [officerCheckedSubject, setOfficerCheckedSubject] = useState<string | null>(null);
  const [officerLookupError, setOfficerLookupError] = useState<string | null>(null);
  const [submittedFolio, setSubmittedFolio] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/config", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok)
          throw new Error("Inicia el stack local de Supabase y configura el portal.");
        const config = (await response.json()) as AppConfig;
        return createClient(config.supabase_url, config.supabase_anon_key, {
          auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true },
        });
      })
      .then(async (client) => {
        if (!active) return;
        setSupabase(client);
        const { data } = await client.auth.getSession();
        if (active) {
          setSession(data.session);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, current) => {
      setSession(current);
      if (!current) {
        setProfile([]);
        setLoadedProfileSubject(null);
        setOfficerSession(null);
        setOfficerCheckedSubject(null);
        setOfficerLookupError(null);
      }
      setProfileError(null);
    });
    return () => data.subscription.unsubscribe();
  }, [supabase]);

  useEffect(() => {
    if (!supabase || !session) return;
    let active = true;
    void apiRequest<{ items: Person[] }>(supabase, "/profile")
      .then((result) => {
        if (active) {
          setProfile(result.items);
          setLoadedProfileSubject(session.user.id);
        }
      })
      .catch((reason: unknown) => {
        if (active)
          setProfileError(
            reason instanceof Error ? reason.message : "No se pudo cargar el perfil.",
          );
      });
    return () => {
      active = false;
    };
  }, [supabase, session]);

  useEffect(() => {
    if (!supabase || !session || officerCheckedSubject === session.user.id) return;
    let active = true;
    void apiRequest<OfficerSession>(supabase, "/officer/session")
      .then((result) => {
        if (active) {
          setOfficerSession(result);
          setOfficerCheckedSubject(session.user.id);
          setOfficerLookupError(null);
        }
      })
      .catch((reason: unknown) => {
        if (!active) return;
        if (reason instanceof ApiFailure && reason.status === 403) {
          setOfficerSession(null);
          setOfficerCheckedSubject(session.user.id);
          setOfficerLookupError(null);
        } else {
          setOfficerLookupError(
            reason instanceof Error ? reason.message : "No se pudo verificar el acceso.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [officerCheckedSubject, session, supabase]);

  const profileLoading = Boolean(
    session && loadedProfileSubject !== session.user.id && !profileError,
  );
  const officerLoading = Boolean(
    session && officerCheckedSubject !== session.user.id && !officerLookupError,
  );
  const canContinue = useMemo(() => Boolean(supabase && session), [supabase, session]);
  if (loading || (canContinue && (profileLoading || officerLoading)))
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        <Spinner label="Preparando tu espacio ciudadano" />
      </main>
    );
  if (!supabase)
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5">
        <div className="max-w-xl">
          <Notice tone="amber">
            El portal requiere iniciar la instancia local aprobada de Supabase y ejecutar la
            configuración de desarrollo de este repositorio.
          </Notice>
        </div>
      </main>
    );
  if (!session)
    return (
      <AuthPanel
        supabase={supabase}
        session={null}
        onSignedIn={() =>
          void supabase.auth.getSession().then(({ data }) => setSession(data.session))
        }
      />
    );
  if (officerLookupError)
    return (
      <main className="mx-auto max-w-2xl px-5 py-16">
        <Notice tone="red">{officerLookupError}</Notice>
        <Button className="mt-4" onClick={() => void supabase.auth.signOut()}>
          Cerrar sesión
        </Button>
      </main>
    );
  if (officerSession) {
    if (!window.location.pathname.startsWith("/officer"))
      window.history.replaceState({}, "", "/officer");
    return (
      <OfficerPortal
        supabase={supabase}
        officer={officerSession}
        onLogout={() => void supabase.auth.signOut()}
      />
    );
  }
  if (window.location.pathname.startsWith("/officer"))
    return (
      <main className="mx-auto max-w-xl px-5 py-20 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="text-xl font-semibold text-slate-950">Acceso restringido</h1>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            Esta cuenta no tiene una asignación municipal activa de funcionario.
          </p>
          <a
            href="/"
            className="mt-6 inline-flex rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white"
          >
            Volver al portal ciudadano
          </a>
          <button
            onClick={() => void supabase.auth.signOut()}
            className="ml-3 rounded-xl border border-slate-200 px-4 py-2.5 text-sm"
          >
            Cerrar sesión
          </button>
        </div>
      </main>
    );
  if (profileError)
    return (
      <main className="mx-auto max-w-2xl px-5 py-16">
        <Notice tone="red">{profileError}</Notice>
        <Button className="mt-4" onClick={() => void supabase.auth.signOut()}>
          Cerrar sesión
        </Button>
      </main>
    );
  if (profile.length === 0)
    return (
      <AuthPanel
        supabase={supabase}
        session={session}
        onSignedIn={() =>
          void apiRequest<{ items: Person[] }>(supabase, "/profile").then((result) =>
            setProfile(result.items),
          )
        }
      />
    );
  if (trackingId)
    return (
      <ApplicationTracking
        supabase={supabase}
        applicationId={trackingId}
        onBack={() => setTrackingId(null)}
        onLogout={() => void supabase.auth.signOut()}
      />
    );
  if (submittedFolio)
    return (
      <SubmittedScreen
        folio={submittedFolio}
        onHome={() => {
          setSubmittedFolio(null);
          setWizardMode(false);
          setResumeId(null);
        }}
      />
    );
  if (wizardMode)
    return (
      <CitizenWizard
        supabase={supabase}
        profile={profile}
        applicationId={resumeId}
        onBack={() => {
          setWizardMode(false);
          setResumeId(null);
        }}
        onSubmitted={(folio) => setSubmittedFolio(folio)}
      />
    );
  return (
    <CitizenDashboard
      supabase={supabase}
      profile={profile}
      onNew={() => {
        setResumeId(null);
        setWizardMode(true);
      }}
      onResume={(id) => {
        setResumeId(id);
        setWizardMode(true);
      }}
      onTrack={(id) => setTrackingId(id)}
      onLogout={() => void supabase.auth.signOut()}
    />
  );
}
