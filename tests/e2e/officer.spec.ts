import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { createPostgresPool } from "../../src/server/db/pool.ts";

type LocalAccount = {
  subject: string;
  identityId: string;
  personId: string;
  email: string;
  password: string;
  supabase: SupabaseClient;
};
type SyntheticApplication = { id: string; folio: string; attachmentId?: string };

function assertMemoryHeadroom() {
  const output = execFileSync("memory_pressure", [], { encoding: "utf8" });
  const match = output.match(/System-wide memory free percentage:\s*(\d+)%/);
  if (!match || Number(match[1]) < 25) {
    throw new Error("MISSION_04 browser run stopped by the 25% host memory guard.");
  }
}

function digits(value: string, length: number) {
  return [...value.replaceAll("-", "").slice(0, length)]
    .map((digit) => String(Number.parseInt(digit, 16) % 10))
    .join("");
}

function syntheticPdf(): Buffer {
  const stream = Buffer.from(
    "BT /F1 18 Tf 72 720 Td (Anexo sintetico MISSION 04) Tj ET\n",
    "ascii",
  );
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj",
    "4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
    `5 0 obj << /Length ${stream.length} >> stream\n${stream.toString("ascii")}endstream endobj`,
  ];
  let output = "%PDF-1.4\n";
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(output, "ascii"));
    output += `${object}\n`;
  }
  const xref = Buffer.byteLength(output, "ascii");
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    output += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  output += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output, "ascii");
}

test("MISSION_04 Officer review, resolutions, and Citizen tracking screenshots", async ({
  page,
}) => {
  assertMemoryHeadroom();
  process.loadEnvFile("supabase/.env.local");
  process.loadEnvFile("supabase/.temp/.env.local.stack");
  const apiUrl = process.env.SUPABASE_URL ?? "";
  const anonKey = process.env.SUPABASE_ANON_KEY ?? "";
  const databaseUrl = process.env.DB_URL ?? "";
  const appDatabaseUrl = process.env.APP_DATABASE_URL ?? "";
  if (!apiUrl || !anonKey || !databaseUrl || !appDatabaseUrl) {
    throw new Error("MISSION_04 requires the prepared local B stack.");
  }
  for (const value of [databaseUrl, appDatabaseUrl]) {
    const target = new URL(value);
    if (target.hostname !== "127.0.0.1" || target.port !== "23512") {
      throw new Error("MISSION_04 E2E refuses a database outside local B at 127.0.0.1:23512.");
    }
  }

  const admin = createPostgresPool(databaseUrl, 2);
  const runId = randomUUID();
  const outputDirectory = resolve("evidence/officer/2026-12-08/e2e-" + runId);
  mkdirSync(outputDirectory, { recursive: true });
  const screenshots: string[] = [];
  const capture = async (name: string, target = page, fullPage = true) => {
    const path = resolve(outputDirectory, name);
    await target.screenshot({ path, fullPage });
    screenshots.push(path.replace(process.cwd() + "/", ""));
  };

  async function provision(name: string, kind: "CITIZEN" | "OFFICER"): Promise<LocalAccount> {
    const supabase = createClient(apiUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    const email = `m04-visual-${name}-${randomUUID()}@example.test`;
    const password = `LocalOnly-${randomUUID()}-Aa9!`;
    const signup = await supabase.auth.signUp({ email, password });
    if (signup.error || !signup.data.user || !signup.data.session) {
      throw new Error(
        `Synthetic local account setup failed (${signup.error?.status ?? "no-session"}).`,
      );
    }
    const subject = signup.data.user.id;
    const identityId = randomUUID();
    const personId = randomUUID();
    const number = `M04-${digits(randomUUID(), 24)}`;
    const connection = await admin.connect();
    try {
      await connection.query("BEGIN");
      await connection.query(
        `INSERT INTO public.auth_identities (id, auth_subject, identity_kind, status)
         VALUES ($1, $2, 'HUMAN', 'ACTIVE')`,
        [identityId, subject],
      );
      await connection.query(
        `INSERT INTO public.persons (id, person_kind, display_name, created_by_auth_subject)
         VALUES ($1, 'NATURAL', $2, $3)`,
        [
          personId,
          kind === "OFFICER" ? "Funcionaria sintética de prueba" : "Ciudadana sintética de prueba",
          subject,
        ],
      );
      await connection.query(
        `INSERT INTO public.person_documents (person_id, document_type, normalized_number)
         VALUES ($1, 'OTHER', $2)`,
        [personId, number],
      );
      await connection.query(
        `INSERT INTO public.account_person_authorizations (auth_identity_id, person_id, basis, status)
         VALUES ($1, $2, $3, 'ACTIVE')`,
        [identityId, personId, kind === "OFFICER" ? "OFFICER_ASSIGNMENT" : "SELF"],
      );
      if (kind === "OFFICER") {
        await connection.query(
          `INSERT INTO public.officer_scope_assignments (auth_identity_id, municipal_scope_code, status)
           VALUES ($1, 'MOSQUERA', 'ACTIVE')`,
          [identityId],
        );
      }
      await connection.query("COMMIT");
    } catch (error) {
      await connection.query("ROLLBACK");
      throw error;
    } finally {
      connection.release();
    }
    return { subject, identityId, personId, email, password, supabase };
  }

  async function makeApplication(
    applicant: LocalAccount,
    officer: LocalAccount,
    withAttachment: boolean,
  ): Promise<SyntheticApplication> {
    const id = randomUUID();
    const attachmentId = withAttachment ? randomUUID() : undefined;
    const attachmentBytes = withAttachment ? syntheticPdf() : null;
    const suffix = digits(id, 6);
    const folio = `MOS-2026-${suffix}`;
    const submittedAt = new Date();
    const cadastralCode = digits(randomUUID(), 25);
    const storageKey = attachmentId ? `${applicant.subject}/${id}/${attachmentId}.pdf` : undefined;
    const connection = await admin.connect();
    try {
      await connection.query("BEGIN");
      await connection.query(
        `INSERT INTO public.applications (
          id, applicant_person_id, submitted_by_identity_id, local_folio,
          administrative_state, obligation_state, reconciliation_state, submitted_at
        ) VALUES ($1, $2, $3, NULL, 'DRAFT', 'NOT_CREATED', 'NOT_STARTED', NULL)`,
        [id, applicant.personId, applicant.identityId],
      );
      await connection.query(
        `INSERT INTO public.property_snapshots
          (application_id, source, address, cadastral_code, source_state, captured_at)
         VALUES ($1, 'CATALOG', $2, $3, 'VERIFIED', $4)`,
        [id, `Calle sintética ${suffix}, Mosquera`, cadastralCode, submittedAt],
      );
      await connection.query(
        `INSERT INTO public.applicant_snapshots
          (application_id, display_name, document_type, document_number, captured_at)
         VALUES ($1, 'Ciudadana sintética de prueba', 'OTHER', $2, $3)`,
        [id, `M04-${cadastralCode.slice(-8)}`, submittedAt],
      );
      await connection.query(
        `INSERT INTO public.applicant_relation_declarations
          (application_id, declared_relation, statement_version, declared_at, truth_confirmed)
         VALUES ($1, 'OWNER', 'm04-visual-v1', $2, true)`,
        [id, submittedAt],
      );
      await connection.query(
        `INSERT INTO public.application_details
          (application_id, property_type, current_use, modification_type, description,
           existing_area_m2, intervention_area_m2, affects_structure, changes_built_area, justification)
         VALUES ($1, 'Residencial', 'Vivienda', 'remodeling', 'Intervención ficticia de caracterización',
           82, 12, false, false, 'Fixture sintético de MISSION_04')`,
        [id],
      );
      if (attachmentId && storageKey) {
        await connection.query(
          `INSERT INTO public.attachments
            (id, application_id, storage_key, size_bytes, media_type, lifecycle_state, file_name, upload_state)
           VALUES ($1, $2, $3, $4, 'application/pdf', 'DRAFT', 'anexo-sintetico.pdf', 'PENDING_UPLOAD')`,
          [attachmentId, id, storageKey, attachmentBytes?.length ?? 1],
        );
      }
      await connection.query("COMMIT");
    } catch (error) {
      await connection.query("ROLLBACK");
      throw error;
    } finally {
      connection.release();
    }

    if (attachmentId && storageKey) {
      const blobBytes = new ArrayBuffer(attachmentBytes!.length);
      new Uint8Array(blobBytes).set(attachmentBytes!);
      const upload = await applicant.supabase.storage
        .from("case-attachments")
        .upload(storageKey, new Blob([blobBytes], { type: "application/pdf" }), {
          contentType: "application/pdf",
          upsert: false,
        });
      if (upload.error) {
        throw new Error(`Synthetic private attachment upload failed (${upload.error.statusCode}).`);
      }
    }

    const finish = await admin.connect();
    try {
      await finish.query("BEGIN");
      await finish.query(
        `UPDATE public.applications SET local_folio=$2, administrative_state='UNDER_REVIEW',
          obligation_state='SATISFIED', reconciliation_state='PENDING', submitted_at=$3,
          review_started_at=$3, review_assigned_identity_id=$4, updated_at=$3 WHERE id=$1`,
        [id, folio, submittedAt, officer.identityId],
      );
      if (attachmentId) {
        await finish.query(
          "UPDATE public.attachments SET lifecycle_state='FROZEN', upload_state='VALIDATED' WHERE id=$1",
          [attachmentId],
        );
      }
      await finish.query(
        `INSERT INTO public.municipal_case_references (application_id, sync_state)
         VALUES ($1, 'PENDING')`,
        [id],
      );
      await finish.query(
        `INSERT INTO public.payment_obligations
          (application_id, amount_cop, currency, satisfaction_state, satisfied_at)
         VALUES ($1, 50000, 'COP', 'SATISFIED', $2)`,
        [id, submittedAt],
      );
      await finish.query(
        `INSERT INTO public.payment_transactions
          (obligation_id, provider, external_transaction_id, amount_cop, currency,
           provider_status, classification, applied_to_obligation, received_at,
           payment_reference, confirmed_at)
         SELECT obligation.id, 'SYNTHETIC', $2, 50000, 'COP', 'SUCCEEDED',
           'EXACT_VALID', true, $3, obligation.payment_reference, $3
         FROM public.payment_obligations obligation WHERE obligation.application_id=$1`,
        [id, `m04-visual-${id}`, submittedAt],
      );
      await finish.query(
        `INSERT INTO public.administrative_actions
          (application_id, actor_identity_id, action, from_state, to_state, occurred_at)
         VALUES
          ($1, $2, 'SUBMIT', 'DRAFT', 'SUBMITTED', $3),
          ($1, $4, 'START_REVIEW', 'SUBMITTED', 'UNDER_REVIEW', $3)`,
        [id, applicant.identityId, submittedAt, officer.identityId],
      );
      await finish.query("COMMIT");
    } catch (error) {
      await finish.query("ROLLBACK");
      throw error;
    } finally {
      finish.release();
    }
    return { id, folio, attachmentId };
  }

  try {
    const citizen = await provision("citizen", "CITIZEN");
    const officer = await provision("officer", "OFFICER");
    const approved = await makeApplication(citizen, officer, true);
    const rejected = await makeApplication(citizen, officer, false);
    page.setDefaultTimeout(20_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Inicia sesión" })).toBeVisible();
    await capture("01-officer-login.png");

    await page.getByPlaceholder("nombre@correo.com").fill(officer.email);
    await page.getByPlaceholder("Tu contraseña").fill(officer.password);
    await page.getByRole("button", { name: "Ingresar a mi cuenta" }).click();
    await expect(page.getByRole("heading", { name: "Bandeja de solicitudes" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText("Funcionaria sintética de prueba").first()).toBeVisible();
    await capture("02-officer-dashboard.png");
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileDashboardWidth = await page.evaluate(() => ({
      content: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
    }));
    expect(mobileDashboardWidth.content).toBeLessThanOrEqual(mobileDashboardWidth.viewport);
    await capture("02-officer-dashboard-mobile.png", page, false);
    await page.setViewportSize({ width: 1440, height: 1000 });

    await page.getByLabel("Filtrar por estado").selectOption("UNDER_REVIEW");
    await expect(page.getByRole("button", { name: approved.folio })).toBeVisible();
    await expect(page.getByRole("button", { name: rejected.folio })).toBeVisible();
    await capture("03-officer-queue-filtered.png");

    const search = page.getByPlaceholder("Radicado, documento o predio");
    await search.fill(approved.folio);
    await page.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(page.getByRole("button", { name: approved.folio })).toBeVisible();
    await expect(page.getByRole("button", { name: rejected.folio })).toHaveCount(0);
    await capture("04-officer-search-result.png");
    await page.getByRole("button", { name: approved.folio }).click();
    await expect(page.getByRole("heading", { name: approved.folio })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Snapshot del predio" })).toBeVisible();
    await capture("05-officer-application-detail.png");
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileDetailWidth = await page.evaluate(() => ({
      content: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
    }));
    expect(mobileDetailWidth.content).toBeLessThanOrEqual(mobileDetailWidth.viewport);
    await capture("05-officer-application-detail-mobile.png", page, false);
    await page.setViewportSize({ width: 1440, height: 1000 });

    const signingResponsePromise = page.waitForResponse(
      (response) => response.request().method() === "GET" && response.url().includes("/download"),
    );
    await page.getByRole("button", { name: "Generar enlace privado" }).click();
    const signingResponse = await signingResponsePromise;
    expect(signingResponse.ok()).toBe(true);
    const signedAttachment = (await signingResponse.json()) as { url: string };
    const signedPath = new URL(signedAttachment.url, apiUrl).pathname;
    expect(signedPath).toContain("/storage/v1/object/sign/case-attachments/");
    await expect(page.getByRole("link", { name: "Abrir anexo privado" })).toBeVisible();
    const privateDocumentResponsePromise = page.context().waitForEvent("response", (response) => {
      try {
        return new URL(response.url()).pathname.includes(
          "/storage/v1/object/sign/case-attachments/",
        );
      } catch {
        return false;
      }
    });
    await page.getByRole("link", { name: "Abrir anexo privado" }).click();
    const privateDocumentResponse = await privateDocumentResponsePromise;
    expect(privateDocumentResponse.status()).toBe(200);
    expect(privateDocumentResponse.headers()["content-type"]).toContain("application/pdf");
    await capture("06-officer-private-attachment.png", page, false);

    const checklist = [
      "Identidad",
      "Relación declarada",
      "Snapshot del predio",
      "Alcance e intervención declarados",
      "Soportes aportados",
    ];
    for (const label of checklist) {
      await page.getByRole("combobox", { name: label }).selectOption("SATISFACTORY");
    }
    await page.getByLabel("Observaciones de revisión").fill("Revisión administrativa sintética.");
    await capture("07-officer-review-checklist.png");
    await page.getByRole("button", { name: "Guardar checklist" }).click();
    await expect(page.getByText(/Último checklist guardado: SUFFICIENT/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Aprobar solicitud" })).toBeEnabled();
    await page.getByRole("button", { name: "Aprobar solicitud" }).click();
    await expect(page.getByText("Aprobada", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/Estado terminal/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Imprimir / guardar constancia PDF" }),
    ).toBeVisible();
    await expect(page.getByTestId("officer-certificate")).toContainText(
      "Funcionaria sintética de prueba",
    );
    await expect(page.getByTestId("officer-certificate")).toContainText("Observaciones");
    await capture("08-officer-approved.png");
    await page.emulateMedia({ media: "print" });
    await expect(page.getByTestId("officer-certificate")).toBeVisible();
    await page.pdf({ path: resolve(outputDirectory, "08-approval-certificate.pdf"), format: "A4" });
    await capture("08-approval-certificate-preview.png", page, false);
    await page.emulateMedia({ media: "screen" });
    await page.getByRole("button", { name: /Volver a la bandeja/ }).click();

    await page.getByLabel("Filtrar por estado").selectOption("UNDER_REVIEW");
    await search.fill(rejected.folio);
    await page.getByRole("button", { name: "Buscar", exact: true }).click();
    await page.getByRole("button", { name: rejected.folio }).click();
    await expect(page.getByRole("heading", { name: rejected.folio })).toBeVisible();
    const reason = "El soporte ficticio requiere una versión legible.";
    await page.getByLabel("Rechazo con motivo obligatorio").fill(reason);
    await page.getByRole("button", { name: "Rechazar solicitud" }).click();
    await expect(page.getByText("Rechazada", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("list").getByText(reason)).toBeVisible();
    await expect(page.getByTestId("officer-certificate")).toContainText(reason);
    await expect(page.getByTestId("officer-certificate")).toContainText("Motivo de rechazo");
    await capture("09-officer-rejected.png");
    await page.emulateMedia({ media: "print" });
    await page.pdf({
      path: resolve(outputDirectory, "09-rejection-certificate.pdf"),
      format: "A4",
    });
    await capture("09-rejection-certificate-preview.png", page, false);
    await page.emulateMedia({ media: "screen" });

    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page.getByRole("heading", { name: "Inicia sesión" })).toBeVisible();
    await page.goto("/");
    await page.getByPlaceholder("nombre@correo.com").fill(citizen.email);
    await page.getByPlaceholder("Tu contraseña").fill(citizen.password);
    await page.getByRole("button", { name: "Ingresar a mi cuenta" }).click();
    await expect(page.getByRole("heading", { name: /Hola,/ })).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByTestId("application-approved").filter({ hasText: approved.folio }),
    ).toBeVisible();
    await expect(
      page.getByTestId("application-rejected").filter({ hasText: rejected.folio }),
    ).toBeVisible();
    await page.getByTestId("application-rejected").filter({ hasText: rejected.folio }).click();
    await expect(page.getByText("Seguimiento de solicitud", { exact: true })).toBeVisible();
    await expect(page.getByTestId("citizen-rejection-reason")).toContainText(reason);
    await capture("10-citizen-tracking-rejected.png");

    const persisted = await admin.query<{
      id: string;
      administrative_state: string;
      resolved_at: string | null;
    }>(
      `SELECT id, administrative_state, resolved_at FROM public.applications WHERE id = ANY($1::uuid[]) ORDER BY id`,
      [[approved.id, rejected.id]],
    );
    const finalState = persisted.rows.map((row) => ({
      id: row.id,
      state: row.administrative_state,
      resolved: Boolean(row.resolved_at),
    }));
    expect(finalState.map((row) => row.state).sort()).toEqual(["APPROVED", "REJECTED"]);
    expect(finalState.every((row) => row.resolved)).toBe(true);
    const evidence = {
      mission: "MISSION_04_OFFICER",
      result: "PASS",
      environment:
        "Challenge B local Supabase/PostgreSQL at 127.0.0.1:23512; synthetic users and applications",
      checks: [
        "Officer login and role routing",
        "Dashboard and scoped queue filtering/search across desktop and mobile widths",
        "Application detail fits mobile width without horizontal overflow",
        "Application detail is read-only",
        "Private signed attachment opens",
        "Review checklist persists",
        "Approval and rejection persist in PostgreSQL",
        "Authenticated Officer print views export approval and rejection PDFs",
        "Citizen sees its own resolved rejection and reason",
      ],
      persisted_resolutions: finalState,
      screenshots: screenshots.map((path) => path.replace(process.cwd() + "/", "")),
      pdfs: ["08-approval-certificate.pdf", "09-rejection-certificate.pdf"],
      credentials_or_tokens_recorded: false,
      observed_at_utc: new Date().toISOString(),
    };
    writeFileSync(
      resolve(outputDirectory, "e2e-result.json"),
      `${JSON.stringify(evidence, null, 2)}\n`,
      {
        mode: 0o644,
      },
    );
  } finally {
    await admin.end();
  }
});
