import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createPostgresPool } from "../../src/server/db/pool.ts";

function assertMemoryHeadroom() {
  const output = execFileSync("memory_pressure", [], { encoding: "utf8" });
  const match = output.match(/System-wide memory free percentage:\s*(\d+)%/);
  if (!match || Number(match[1]) < 25) {
    throw new Error("MISSION_05 E2E stopped by the 25% host memory guard.");
  }
  return Number(match[1]);
}

function digits(value: string, length: number) {
  return [...value.replaceAll("-", "").slice(0, length)]
    .map((digit) => String(Number.parseInt(digit, 16) % 10))
    .join("");
}

async function createSyntheticOfficer(browser: Browser) {
  process.loadEnvFile("supabase/.env.local");
  process.loadEnvFile("supabase/.temp/.env.local.stack");
  const apiUrl = process.env.SUPABASE_URL ?? "";
  const anonKey = process.env.SUPABASE_ANON_KEY ?? "";
  const databaseUrl = process.env.DB_URL ?? "";
  if (!apiUrl || !anonKey || !databaseUrl) {
    throw new Error("MISSION_05 E2E requires the prepared local B stack.");
  }
  const target = new URL(databaseUrl);
  if (target.hostname !== "127.0.0.1" || target.port !== "23512") {
    throw new Error("MISSION_05 E2E refuses a database outside local B at 127.0.0.1:23512.");
  }

  const runId = randomUUID();
  const email = `m05-officer-${runId}@example.test`;
  const password = `LocalOnly-${runId}-Aa9!`;
  const supabase = createClient(apiUrl, anonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
      storageKey: `m05-officer-setup-${runId}`,
    },
  });
  const signup = await supabase.auth.signUp({ email, password });
  if (signup.error || !signup.data.user || !signup.data.session) {
    throw new Error(`Synthetic Officer setup failed (${signup.error?.status ?? "no-session"}).`);
  }

  const identityId = randomUUID();
  const personId = randomUUID();
  const documentNumber = `M05-${digits(runId, 24)}`;
  const admin = createPostgresPool(databaseUrl, 1);
  const connection = await admin.connect();
  try {
    await connection.query("BEGIN");
    await connection.query(
      `INSERT INTO public.auth_identities (id, auth_subject, identity_kind, status)
       VALUES ($1, $2, 'HUMAN', 'ACTIVE')`,
      [identityId, signup.data.user.id],
    );
    await connection.query(
      `INSERT INTO public.persons (id, person_kind, display_name, created_by_auth_subject)
       VALUES ($1, 'NATURAL', 'Funcionario sintético MISSION 05', $2)`,
      [personId, signup.data.user.id],
    );
    await connection.query(
      `INSERT INTO public.person_documents (person_id, document_type, normalized_number)
       VALUES ($1, 'OTHER', $2)`,
      [personId, documentNumber],
    );
    await connection.query(
      `INSERT INTO public.account_person_authorizations (auth_identity_id, person_id, basis, status)
       VALUES ($1, $2, 'OFFICER_ASSIGNMENT', 'ACTIVE')`,
      [identityId, personId],
    );
    await connection.query(
      `INSERT INTO public.officer_scope_assignments (auth_identity_id, municipal_scope_code, status)
       VALUES ($1, 'MOSQUERA', 'ACTIVE')`,
      [identityId],
    );
    await connection.query("COMMIT");
  } catch (error) {
    await connection.query("ROLLBACK");
    throw error;
  } finally {
    connection.release();
    await admin.end();
  }

  return { email, password, browserContext: await browser.newContext() };
}

async function completeCitizenRequest(page: Page, runId: string) {
  const numeric = digits(runId, 24);
  const email = `m05-citizen-${runId}@example.test`;
  const password = `LocalOnly-${runId}-Aa9!`;
  page.setDefaultTimeout(20_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Inicia sesión" })).toBeVisible();

  await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Crea tu cuenta" })).toBeVisible();
  const registration = page.locator("form").last();
  await registration.locator('input[autocomplete="given-name"]').fill("Ciudadana M05");
  await registration.locator('input[autocomplete="family-name"]').fill(`E2E ${numeric}`);
  await registration.getByLabel("Número de documento").fill(`M05-CC-${numeric}`);
  await registration.locator('input[autocomplete="email"]').fill(email);
  await registration.locator('input[type="password"]').nth(0).fill(password);
  await registration.locator('input[type="password"]').nth(1).fill(password);
  await registration.locator('input[type="tel"]').fill("0000000000");
  await registration
    .locator('input[autocomplete="street-address"]')
    .fill(`Dirección ficticia ${numeric}`);
  await registration.locator('input[type="checkbox"]').check();
  await registration.getByLabel("Nombre de la entidad").fill(`Entidad ficticia ${numeric}`);
  await registration.getByLabel("NIT ficticio").fill(`900${numeric.slice(0, 9)}`);
  await registration.getByRole("button", { name: "Crear cuenta y continuar" }).click();
  await expect(page.getByRole("heading", { name: /Hola, Ciudadana/ })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("Aún no tienes solicitudes")).toBeVisible({ timeout: 30_000 });

  await page.getByRole("button", { name: "Nueva solicitud" }).click();
  await expect(page.getByRole("heading", { name: "Identificación del predio" })).toBeVisible();
  await page.getByRole("radio").check();
  await page.getByLabel("Dirección del inmueble").fill(`Predio manual ficticio ${numeric}`);
  await page.getByRole("combobox").nth(2).selectOption("other");
  await page.getByLabel("Identificador del inmueble").fill(`M05-E2E-${numeric}`);

  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Modificación solicitada" })).toBeVisible();
  await page.getByPlaceholder("Ej. vivienda, local").fill("Vivienda ficticia");
  await page.getByPlaceholder("Ej. residencial, comercial").fill("Residencial");
  await page
    .getByPlaceholder("Describe los trabajos propuestos.")
    .fill("Adecuación interior de prueba MISSION 05.");
  await page
    .getByPlaceholder("Explica el motivo de la intervención.")
    .fill("Caracterización municipal sintética.");

  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Documentos de soporte" })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({
    name: `soporte-m05-${numeric}.pdf`,
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"),
  });
  await expect(page.getByText(/Validado/).first()).toBeVisible({ timeout: 30_000 });

  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Confirmación" })).toBeVisible();
  await page.locator('input[type="checkbox"]').check();
  const submitRequest = page.waitForRequest((request) => {
    if (request.method() !== "POST") return false;
    try {
      return /\/api\/v1\/applications\/[0-9a-f-]{36}\/submit$/i.test(
        new URL(request.url()).pathname,
      );
    } catch {
      return false;
    }
  });
  await page.getByRole("button", { name: "Radicar solicitud" }).click();
  const submit = await submitRequest;
  const applicationId = new URL(submit.url()).pathname.match(
    /\/applications\/([0-9a-f-]{36})\/submit$/i,
  )?.[1];
  if (!applicationId) throw new Error("MISSION_05 could not capture the submitted application ID.");
  await expect(page.getByRole("heading", { name: "Tu solicitud quedó radicada" })).toBeVisible({
    timeout: 30_000,
  });
  const folio = await page.getByTestId("submitted-folio").innerText();
  expect(folio).toMatch(/^MOS-\d{4}-\d{6}$/);
  await expect(page.getByText(/Obligación demo: COP 50\.000/)).toBeVisible();
  return { applicationId, folio, email, password };
}

test("MISSION_05 integrates Citizen payment, municipal and Treasury simulators, Officer resolution and certificate", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const memoryBefore = assertMemoryHeadroom();
  process.loadEnvFile("supabase/.env.local");
  process.loadEnvFile("supabase/.temp/.env.local.stack");
  const apiUrl = process.env.SUPABASE_URL ?? "";
  const anonKey = process.env.SUPABASE_ANON_KEY ?? "";
  const databaseUrl = process.env.DB_URL ?? "";
  const appDatabaseUrl = process.env.APP_DATABASE_URL ?? "";
  if (
    !apiUrl ||
    !anonKey ||
    !databaseUrl ||
    !appDatabaseUrl ||
    !process.env.PAYMENT_WEBHOOK_SECRET
  ) {
    throw new Error("MISSION_05 E2E requires the prepared local B stack and local webhook secret.");
  }
  for (const value of [databaseUrl, appDatabaseUrl]) {
    const target = new URL(value);
    if (target.hostname !== "127.0.0.1" || target.port !== "23512") {
      throw new Error("MISSION_05 E2E refuses a database outside local B at 127.0.0.1:23512.");
    }
  }

  const runId = randomUUID();
  const outputDirectory = resolve(`evidence/integrations/2026-12-08/e2e-${runId}`);
  mkdirSync(outputDirectory, { recursive: true });
  const screenshots: string[] = [];
  const capture = async (name: string, target = page, fullPage = true) => {
    const path = resolve(outputDirectory, name);
    await target.screenshot({ path, fullPage });
    screenshots.push(path.replace(`${process.cwd()}/`, ""));
  };
  const timing: Record<string, number> = {};
  const citizen = await completeCitizenRequest(page, runId);
  const applicationId = citizen.applicationId;
  const folio = citizen.folio;
  const fixtureEmail = citizen.email;
  const officer = await createSyntheticOfficer(browser);

  try {
    await capture("01-citizen-submitted.png");
    await page.getByRole("button", { name: "Volver a mis solicitudes" }).click();
    await expect(page.getByTestId("application-submitted")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("application-submitted").filter({ hasText: folio }).click();
    await expect(page.getByText("Seguimiento de solicitud", { exact: true })).toBeVisible();
    await expect(page.getByText("OPEN", { exact: true })).toBeVisible();
    await expect(page.getByTestId("simulate-payment")).toBeVisible();

    const paymentStart = performance.now();
    const paymentResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().includes(`/applications/${applicationId}/payments/simulate`),
    );
    await page.getByTestId("simulate-payment").click();
    const paymentResponse = await paymentResponsePromise;
    timing.citizen_payment_ms = Math.round(performance.now() - paymentStart);
    expect(paymentResponse.status()).toBe(200);
    const paymentResult = (await paymentResponse.json()) as { outcome: string; simulated: boolean };
    expect(paymentResult).toMatchObject({ outcome: "accepted", simulated: true });
    await expect(page.getByRole("status")).toContainText("Pago simulado confirmado");
    await expect(page.getByText("SATISFIED", { exact: true })).toBeVisible();
    await capture("02-citizen-payment-confirmed.png");

    const dispatchStart = performance.now();
    const dispatchOutput = execFileSync(
      "node",
      ["scripts/dispatch-outbox.mjs", "--application-id", applicationId, "--limit", "20"],
      { encoding: "utf8", timeout: 30_000 },
    );
    timing.local_outbox_dispatch_ms = Math.round(performance.now() - dispatchStart);
    const dispatch = JSON.parse(dispatchOutput) as {
      delivered: string[];
      retryable: { id: string; code: string }[];
    };
    expect(dispatch.delivered.length).toBeGreaterThanOrEqual(2);
    expect(dispatch.retryable).toEqual([]);
    await page.reload();
    await expect(page.getByTestId("application-submitted").filter({ hasText: folio })).toBeVisible({
      timeout: 30_000,
    });
    await page.getByTestId("application-submitted").filter({ hasText: folio }).click();
    await expect(page.getByText("Seguimiento de solicitud", { exact: true })).toBeVisible();
    await expect(page.getByText(`MUNI-${folio}`, { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("SYNCED", { exact: true })).toBeVisible();
    await expect(page.getByText("RECONCILED", { exact: true })).toBeVisible();
    await capture("03-citizen-municipal-and-treasury-synced.png");

    const officerPage = await officer.browserContext.newPage();
    officerPage.setDefaultTimeout(20_000);
    await officerPage.goto("/");
    await expect(officerPage.getByRole("heading", { name: "Inicia sesión" })).toBeVisible();
    await officerPage.getByPlaceholder("nombre@correo.com").fill(officer.email);
    await officerPage.getByPlaceholder("Tu contraseña").fill(officer.password);
    await officerPage.getByRole("button", { name: "Ingresar a mi cuenta" }).click();
    await expect(officerPage.getByRole("heading", { name: "Bandeja de solicitudes" })).toBeVisible({
      timeout: 30_000,
    });
    await officerPage.getByLabel("Filtrar por estado").selectOption("SUBMITTED");
    const search = officerPage.getByPlaceholder("Radicado, documento o predio");
    await search.fill(folio);
    await officerPage.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(officerPage.getByRole("button", { name: folio })).toBeVisible();
    await officerPage.getByRole("button", { name: folio }).click();
    await expect(officerPage.getByRole("heading", { name: folio })).toBeVisible();
    await expect(officerPage.getByText("RECONCILED", { exact: true })).toHaveCount(2);
    await expect(officerPage.getByText(`MUNI-${folio}`, { exact: true })).toBeVisible();
    await capture("04-officer-paid-municipal-detail.png", officerPage);

    const startReview = performance.now();
    const reviewResponsePromise = officerPage.waitForResponse(
      (response) => response.request().method() === "POST" && response.url().endsWith("/review"),
    );
    await officerPage.getByRole("button", { name: "Iniciar revisión" }).click();
    expect((await reviewResponsePromise).status()).toBe(200);
    timing.officer_start_review_ms = Math.round(performance.now() - startReview);
    await expect(officerPage.getByLabel("Identidad")).toBeVisible();
    for (const label of [
      "Identidad",
      "Relación declarada",
      "Snapshot del predio",
      "Alcance e intervención declarados",
      "Soportes aportados",
      "Verificación manual del predio",
    ]) {
      await officerPage.getByLabel(label).selectOption("SATISFACTORY");
    }
    await officerPage
      .getByLabel("Observaciones de revisión")
      .fill("Checklist sintético para MISSION_05.");
    const checklistStart = performance.now();
    const checklistResponsePromise = officerPage.waitForResponse(
      (response) =>
        response.request().method() === "POST" && response.url().endsWith("/property-review"),
    );
    await officerPage.getByRole("button", { name: "Guardar checklist" }).click();
    expect((await checklistResponsePromise).status()).toBe(200);
    timing.officer_checklist_ms = Math.round(performance.now() - checklistStart);
    await expect(officerPage.getByText(/Último checklist guardado: SUFFICIENT/)).toBeVisible();
    await expect(officerPage.getByRole("button", { name: "Aprobar solicitud" })).toBeEnabled();
    await capture("05-officer-checklist-ready.png", officerPage);

    const approvalStart = performance.now();
    const approvalResponsePromise = officerPage.waitForResponse(
      (response) => response.request().method() === "POST" && response.url().endsWith("/approve"),
    );
    await officerPage.getByRole("button", { name: "Aprobar solicitud" }).click();
    const approvalResponse = await approvalResponsePromise;
    timing.officer_approval_ms = Math.round(performance.now() - approvalStart);
    expect(approvalResponse.status()).toBe(200);
    await expect(officerPage.getByTestId("officer-certificate")).toContainText("Aprobada");
    await expect(officerPage.getByTestId("officer-certificate")).toContainText(folio);
    await capture("06-officer-approved.png", officerPage);
    await officerPage.emulateMedia({ media: "print" });
    await officerPage.pdf({
      path: resolve(outputDirectory, "06-officer-approval.pdf"),
      format: "A4",
    });
    await officerPage.emulateMedia({ media: "screen" });

    // This block is deliberately read-only: no SQL writes financial or workflow state.
    const evidencePool = createPostgresPool(databaseUrl, 1);
    let finalFacts;
    try {
      const connection = await evidencePool.connect();
      try {
        await connection.query("BEGIN READ ONLY");
        const result = await connection.query(
          `SELECT application.id, application.local_folio, application.administrative_state,
             obligation.satisfaction_state, application.reconciliation_state,
             reference.external_case_id, reference.sync_state,
             (SELECT count(*)::int FROM public.payment_transactions transaction
               WHERE transaction.obligation_id = obligation.id AND transaction.applied_to_obligation) AS applied_transactions,
             (SELECT count(*)::int FROM public.provider_events event
               JOIN public.payment_transactions transaction ON transaction.id = event.payment_transaction_id
               WHERE transaction.obligation_id = obligation.id) AS provider_events,
             (SELECT count(*)::int FROM public.webhook_deliveries delivery
               JOIN public.provider_events event ON event.id = delivery.provider_event_id
               JOIN public.payment_transactions transaction ON transaction.id = event.payment_transaction_id
               WHERE transaction.obligation_id = obligation.id AND delivery.signature_valid) AS signed_deliveries,
             (SELECT count(*)::int FROM public.notifications notification
               WHERE notification.application_id = application.id AND notification.notification_type = 'PAYMENT_CONFIRMED') AS payment_notifications,
             (SELECT count(*)::int FROM public.outbox_events event
               WHERE event.application_id = application.id AND event.state = 'DELIVERED') AS delivered_outbox_events,
             treasury.state AS treasury_state, treasury.external_reference AS treasury_reference
           FROM public.applications application
           JOIN public.payment_obligations obligation ON obligation.application_id = application.id
           LEFT JOIN public.municipal_case_references reference ON reference.application_id = application.id
           LEFT JOIN LATERAL (
             SELECT state, external_reference FROM public.treasury_reconciliations
             WHERE obligation_id = obligation.id ORDER BY created_at DESC LIMIT 1
           ) treasury ON true
           WHERE application.id = $1`,
          [applicationId],
        );
        finalFacts = result.rows[0];
        await connection.query("COMMIT");
      } catch (error) {
        await connection.query("ROLLBACK");
        throw error;
      } finally {
        connection.release();
      }
    } finally {
      await evidencePool.end();
    }
    expect(finalFacts).toMatchObject({
      local_folio: folio,
      administrative_state: "APPROVED",
      satisfaction_state: "SATISFIED",
      reconciliation_state: "RECONCILED",
      external_case_id: `MUNI-${folio}`,
      sync_state: "SYNCED",
      applied_transactions: 1,
      provider_events: 1,
      signed_deliveries: 1,
      payment_notifications: 1,
      delivered_outbox_events: 2,
      treasury_state: "RECONCILED",
    });

    await page.reload();
    await expect(page.getByTestId("application-approved").filter({ hasText: folio })).toBeVisible({
      timeout: 30_000,
    });
    await page.getByTestId("application-approved").filter({ hasText: folio }).click();
    await expect(page.getByText("Seguimiento de solicitud", { exact: true })).toBeVisible();
    await expect(page.getByTestId("citizen-certificate")).toContainText("Constancia de aprobación");
    await expect(page.getByTestId("citizen-certificate")).toContainText(folio);
    await capture("07-citizen-certificate.png");
    await page.emulateMedia({ media: "print" });
    await page.pdf({ path: resolve(outputDirectory, "07-citizen-certificate.pdf"), format: "A4" });
    await page.emulateMedia({ media: "screen" });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);

    const memoryAfter = assertMemoryHeadroom();
    writeFileSync(
      resolve(outputDirectory, "e2e-result.json"),
      `${JSON.stringify(
        {
          mission: "MISSION_05_INTEGRATIONS",
          scenario:
            "Citizen signup → submitted request → simulated payment/webhook → local municipal and Treasury dispatch → Officer review/approval → Citizen certificate",
          result: "PASS",
          environment:
            "Challenge B local Supabase/PostgreSQL at 127.0.0.1:23512; synthetic data only",
          application_id: applicationId,
          folio,
          fixture_email: fixtureEmail,
          payment: { simulated: true, outcome: paymentResult.outcome, no_real_funds: true },
          outbox: dispatch,
          persisted_facts: finalFacts,
          timings_ms: timing,
          memory_free_percent: { before: memoryBefore, after: memoryAfter, guard_minimum: 25 },
          controls: {
            financial_states_changed_by_sql: false,
            officer_identity_fixture_only: true,
            real_gateway_or_external_endpoint: false,
            llm_used: false,
          },
          screenshots: screenshots.map((path) => path.replace(`${process.cwd()}/`, "")),
          certificates: ["06-officer-approval.pdf", "07-citizen-certificate.pdf"],
          credentials_or_tokens_recorded: false,
          observed_at_utc: new Date().toISOString(),
        },
        null,
        2,
      )}\n`,
      { mode: 0o644 },
    );
  } finally {
    await officer.browserContext.close();
  }
});

test("MISSION_05 rejects a paid Citizen request and returns its reason and certificate", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const memoryBefore = assertMemoryHeadroom();
  process.loadEnvFile("supabase/.env.local");
  process.loadEnvFile("supabase/.temp/.env.local.stack");
  const databaseUrl = process.env.DB_URL ?? "";
  const appDatabaseUrl = process.env.APP_DATABASE_URL ?? "";
  if (!databaseUrl || !appDatabaseUrl || !process.env.PAYMENT_WEBHOOK_SECRET) {
    throw new Error("MISSION_05 E2E requires the prepared local B stack and local webhook secret.");
  }
  for (const value of [databaseUrl, appDatabaseUrl]) {
    const target = new URL(value);
    if (target.hostname !== "127.0.0.1" || target.port !== "23512") {
      throw new Error("MISSION_05 E2E refuses a database outside local B at 127.0.0.1:23512.");
    }
  }

  const runId = randomUUID();
  const outputDirectory = resolve(`evidence/integrations/2026-12-08/e2e-${runId}`);
  mkdirSync(outputDirectory, { recursive: true });
  const screenshots: string[] = [];
  const capture = async (name: string, target = page) => {
    const path = resolve(outputDirectory, name);
    await target.screenshot({ path, fullPage: true });
    screenshots.push(path.replace(`${process.cwd()}/`, ""));
  };
  const timing: Record<string, number> = {};
  const citizen = await completeCitizenRequest(page, runId);
  const { applicationId, folio } = citizen;
  const officer = await createSyntheticOfficer(browser);

  try {
    await page.getByRole("button", { name: "Volver a mis solicitudes" }).click();
    await expect(
      page.getByTestId("application-submitted").filter({ hasText: folio }),
    ).toBeVisible();
    await page.getByTestId("application-submitted").filter({ hasText: folio }).click();
    await expect(page.getByText("OPEN", { exact: true })).toBeVisible();
    const paymentStart = performance.now();
    const paymentResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().includes(`/applications/${applicationId}/payments/simulate`),
    );
    await page.getByTestId("simulate-payment").click();
    const paymentResponse = await paymentResponsePromise;
    timing.citizen_payment_ms = Math.round(performance.now() - paymentStart);
    expect(paymentResponse.status()).toBe(200);
    await expect(page.getByRole("status")).toContainText("Pago simulado confirmado");
    await expect(page.getByText("SATISFIED", { exact: true })).toBeVisible();

    const dispatchStart = performance.now();
    const paymentDispatch = JSON.parse(
      execFileSync(
        "node",
        ["scripts/dispatch-outbox.mjs", "--application-id", applicationId, "--limit", "20"],
        { encoding: "utf8", timeout: 30_000 },
      ),
    ) as { delivered: string[]; retryable: { id: string; code: string }[] };
    timing.initial_dispatch_ms = Math.round(performance.now() - dispatchStart);
    expect(paymentDispatch.delivered.length).toBeGreaterThanOrEqual(2);
    expect(paymentDispatch.retryable).toEqual([]);

    const officerPage = await officer.browserContext.newPage();
    officerPage.setDefaultTimeout(20_000);
    await officerPage.goto("/");
    await officerPage.getByPlaceholder("nombre@correo.com").fill(officer.email);
    await officerPage.getByPlaceholder("Tu contraseña").fill(officer.password);
    await officerPage.getByRole("button", { name: "Ingresar a mi cuenta" }).click();
    await expect(officerPage.getByRole("heading", { name: "Bandeja de solicitudes" })).toBeVisible({
      timeout: 30_000,
    });
    await officerPage.getByLabel("Filtrar por estado").selectOption("SUBMITTED");
    await officerPage.getByPlaceholder("Radicado, documento o predio").fill(folio);
    await officerPage.getByRole("button", { name: "Buscar", exact: true }).click();
    await officerPage.getByRole("button", { name: folio }).click();
    await expect(officerPage.getByRole("heading", { name: folio })).toBeVisible();
    await expect(officerPage.getByText("RECONCILED", { exact: true })).toHaveCount(2);
    const reviewStart = performance.now();
    const reviewResponse = officerPage.waitForResponse(
      (response) => response.request().method() === "POST" && response.url().endsWith("/review"),
    );
    await officerPage.getByRole("button", { name: "Iniciar revisión" }).click();
    expect((await reviewResponse).status()).toBe(200);
    timing.officer_start_review_ms = Math.round(performance.now() - reviewStart);

    const reason = "El soporte sintético requiere verificación adicional.";
    await officerPage.getByLabel("Rechazo con motivo obligatorio").fill(reason);
    const rejectionStart = performance.now();
    const rejectionResponse = officerPage.waitForResponse(
      (response) => response.request().method() === "POST" && response.url().endsWith("/reject"),
    );
    await officerPage.getByRole("button", { name: "Rechazar solicitud" }).click();
    expect((await rejectionResponse).status()).toBe(200);
    timing.officer_rejection_ms = Math.round(performance.now() - rejectionStart);
    await expect(officerPage.getByTestId("officer-certificate")).toContainText(
      "Constancia de rechazo",
    );
    await expect(officerPage.getByTestId("officer-certificate")).toContainText(reason);
    await capture("01-officer-rejected.png", officerPage);
    await officerPage.emulateMedia({ media: "print" });
    await officerPage.pdf({
      path: resolve(outputDirectory, "01-officer-rejection.pdf"),
      format: "A4",
    });
    await officerPage.emulateMedia({ media: "screen" });

    const finalDispatch = JSON.parse(
      execFileSync(
        "node",
        ["scripts/dispatch-outbox.mjs", "--application-id", applicationId, "--limit", "20"],
        { encoding: "utf8", timeout: 30_000 },
      ),
    ) as { delivered: string[]; retryable: { id: string; code: string }[] };
    expect(finalDispatch.delivered.length).toBeGreaterThanOrEqual(1);
    expect(finalDispatch.retryable).toEqual([]);

    const evidencePool = createPostgresPool(databaseUrl, 1);
    let finalFacts;
    try {
      const connection = await evidencePool.connect();
      try {
        await connection.query("BEGIN READ ONLY");
        const result = await connection.query(
          `SELECT application.administrative_state, application.reconciliation_state,
             reference.sync_state,
             (SELECT count(*)::int FROM public.outbox_events event
              WHERE event.application_id=application.id AND event.state='DELIVERED') AS delivered_outbox_events,
             (SELECT count(*)::int FROM integration_sim.treasury_receipts receipt
              WHERE receipt.obligation_id=obligation.id) AS treasury_receipts
           FROM public.applications application
           JOIN public.payment_obligations obligation ON obligation.application_id=application.id
           LEFT JOIN public.municipal_case_references reference ON reference.application_id=application.id
           WHERE application.id=$1`,
          [applicationId],
        );
        finalFacts = result.rows[0];
        await connection.query("COMMIT");
      } catch (error) {
        await connection.query("ROLLBACK");
        throw error;
      } finally {
        connection.release();
      }
    } finally {
      await evidencePool.end();
    }
    expect(finalFacts).toMatchObject({
      administrative_state: "REJECTED",
      reconciliation_state: "RECONCILED",
      sync_state: "SYNCED",
      delivered_outbox_events: 4,
      treasury_receipts: 1,
    });

    await page.reload();
    await expect(page.getByTestId("application-rejected").filter({ hasText: folio })).toBeVisible({
      timeout: 30_000,
    });
    await page.getByTestId("application-rejected").filter({ hasText: folio }).click();
    await expect(page.getByTestId("citizen-rejection-reason")).toContainText(reason);
    await expect(page.getByTestId("citizen-certificate")).toContainText("Constancia de rechazo");
    await capture("02-citizen-rejection-and-reason.png");
    await page.emulateMedia({ media: "print" });
    await page.pdf({ path: resolve(outputDirectory, "02-citizen-rejection.pdf"), format: "A4" });
    await page.emulateMedia({ media: "screen" });

    const memoryAfter = assertMemoryHeadroom();
    writeFileSync(
      resolve(outputDirectory, "e2e-result.json"),
      `${JSON.stringify(
        {
          mission: "MISSION_05_INTEGRATIONS",
          scenario:
            "Citizen signup → filing → simulated payment → municipal/Treasury sync → Officer review/rejection → Citizen reason and certificate",
          result: "PASS",
          environment:
            "Challenge B local Supabase/PostgreSQL at 127.0.0.1:23512; synthetic data only",
          application_id: applicationId,
          folio,
          persisted_facts: finalFacts,
          timings_ms: timing,
          memory_free_percent: { before: memoryBefore, after: memoryAfter, guard_minimum: 25 },
          controls: {
            financial_or_workflow_states_changed_by_sql: false,
            officer_identity_fixture_only: true,
            real_gateway_or_external_endpoint: false,
            llm_used: false,
          },
          screenshots: screenshots.map((path) => path.replace(`${process.cwd()}/`, "")),
          certificates: ["01-officer-rejection.pdf", "02-citizen-rejection.pdf"],
          credentials_or_tokens_recorded: false,
          observed_at_utc: new Date().toISOString(),
        },
        null,
        2,
      )}\n`,
      { mode: 0o644 },
    );
  } finally {
    await officer.browserContext.close();
  }
});
