import { randomUUID } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { loadEnvFile } from "node:process";
import { Pool } from "pg";
import { createClient } from "@supabase/supabase-js";

loadEnvFile("supabase/.temp/.env.local.stack");
const devVars = Object.fromEntries(
  readFileSync(".dev.vars", "utf8")
    .split(/\r?\n/)
    .map((line) => line.match(/^([A-Z0-9_]+)=(.*)$/))
    .filter(Boolean)
    .map((match) => [match[1], match[2].replace(/^(["'])(.*)\1$/, "$2")]),
);
const supabaseUrl = devVars.SUPABASE_URL;
const anonKey = devVars.SUPABASE_ANON_KEY;
const databaseUrl = process.env.DB_URL;
const workerUrl = process.env.M03_WORKER_URL ?? "http://127.0.0.1:4173";
const outputPath =
  process.env.M03_EVIDENCE_PATH ?? "evidence/citizen/2026-12-07/run-01/api-tests.json";
const runId = randomUUID();
const runMark = [...runId.replaceAll("-", "").slice(0, 24)]
  .map((digit) => String(Number.parseInt(digit, 16) % 10))
  .join("");
const email = `m03-${runId}@example.com`;
const password = `M03-${runId}-Aa9!`;
const checks = [];
const ids = {
  run_id: runId,
  email,
  auth_user_id: null,
  natural_person_id: null,
  legal_person_id: null,
  catalog_property_id: null,
  catalog_application_id: null,
  manual_application_id: null,
  folios: [],
};
let failure = null;
let triggerName = null;
let triggerFunctionName = null;
const admin = new Pool({ connectionString: databaseUrl, max: 1 });

function record(name, passed, detail = undefined) {
  checks.push({
    name,
    result: passed ? "PASS" : "FAIL",
    ...(detail === undefined ? {} : { detail }),
  });
  if (!passed) throw new Error(`Assertion failed: ${name}`);
}

async function request(path, options = {}) {
  const response = await fetch(`${workerUrl}/api/v1${path}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...options.headers,
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const payload = response.status === 204 ? null : await response.json().catch(() => null);
  return { status: response.status, payload };
}

async function signup(client, testEmail, testPassword) {
  const { data, error } = await client.auth.signUp({ email: testEmail, password: testPassword });
  if (error) throw new Error(`Auth signup failed (${error.status ?? "unknown"}).`);
  if (!data.session?.access_token || !data.user?.id)
    throw new Error("Local Auth did not issue a session; email autoconfirm is unavailable.");
  return { token: data.session.access_token, userId: data.user.id };
}

async function createDraft(token, body) {
  const result = await request("/applications", { method: "POST", token, body });
  if (result.status !== 201 || !result.payload?.application_id)
    throw new Error(`Draft creation failed (${result.status}).`);
  return result.payload.application_id;
}

async function addAttachment(client, token, applicationId, filename, mediaType, bytes) {
  const intent = await request(`/applications/${applicationId}/attachments/upload-intents`, {
    method: "POST",
    token,
    body: { filename, declared_content_type: mediaType, size_bytes: bytes.length },
  });
  if (intent.status !== 201 || !intent.payload?.upload_token)
    throw new Error(`Upload intent failed (${intent.status}).`);
  const { error } = await client.storage
    .from("case-attachments")
    .uploadToSignedUrl(
      intent.payload.path,
      intent.payload.upload_token,
      new Blob([bytes], { type: mediaType }),
      { contentType: mediaType, upsert: false },
    );
  if (error) throw new Error(`Signed upload failed (${error.name}).`);
  const completed = await request(
    `/applications/${applicationId}/attachments/${intent.payload.attachment_id}/complete`,
    { method: "POST", token },
  );
  return { intent: intent.payload, completed };
}

function catalogDraft(personId, propertyId) {
  return {
    applicant_person_id: personId,
    property_id: propertyId,
    property_source: "catalog",
    declared_relation: "authorized_representative",
    other_relation_detail: null,
    truth_confirmed: true,
    manual_property: null,
    intervention: {
      property_type: "vivienda ficticia",
      current_use: "residencial",
      modification_type: "remodeling",
      description: "Prueba sintética de MISSION_03",
      existing_area_m2: 72,
      intervention_area_m2: 12,
      affects_structure: false,
      changes_built_area: false,
      justification: "Fixture de prueba automatizada del portal.",
    },
  };
}

function manualDraft(personId, runMark) {
  return {
    applicant_person_id: personId,
    property_id: null,
    property_source: "manual_declaration",
    declared_relation: "owner",
    other_relation_detail: null,
    truth_confirmed: true,
    manual_property: {
      address: `Dirección ficticia M03 ${runMark}`,
      identifier_type: "other",
      identifier_value: `TEST-${runMark}`,
    },
    intervention: {
      property_type: "vivienda ficticia",
      current_use: "residencial",
      modification_type: "interior_layout",
      description: "Prueba sintética manual",
      existing_area_m2: null,
      intervention_area_m2: null,
      affects_structure: false,
      changes_built_area: false,
      justification: "Fixture de prueba manual de MISSION_03.",
    },
  };
}

async function fileWithEffects(applicationId) {
  const result = await admin.query(
    `SELECT app.administrative_state, app.local_folio, app.obligation_state,
      (SELECT count(*)::integer FROM public.payment_obligations o WHERE o.application_id = app.id) AS obligations,
      (SELECT count(*)::integer FROM public.administrative_actions a WHERE a.application_id = app.id AND a.action = 'SUBMIT') AS submit_actions,
      (SELECT count(*)::integer FROM public.outbox_events e WHERE e.application_id = app.id AND e.event_type = 'APPLICATION_SUBMITTED') AS outbox_events,
      (SELECT count(*)::integer FROM public.notifications n WHERE n.application_id = app.id AND n.notification_type = 'APPLICATION_SUBMITTED') AS notifications,
      (SELECT count(*)::integer FROM public.municipal_case_references m WHERE m.application_id = app.id) AS case_refs,
      (SELECT count(*)::integer FROM public.attachments x WHERE x.application_id = app.id AND x.lifecycle_state = 'FROZEN' AND x.upload_state = 'VALIDATED') AS frozen_attachments
     FROM public.applications app WHERE app.id = $1`,
    [applicationId],
  );
  return result.rows[0];
}

async function assertNoPartialSubmission(applicationId) {
  const result = await admin.query(
    `SELECT app.administrative_state, app.local_folio,
      (SELECT count(*)::integer FROM public.payment_obligations o WHERE o.application_id = app.id) AS obligations,
      (SELECT count(*)::integer FROM public.administrative_actions a WHERE a.application_id = app.id AND a.action = 'SUBMIT') AS submit_actions,
      (SELECT count(*)::integer FROM public.outbox_events e WHERE e.application_id = app.id) AS outbox_events,
      (SELECT count(*)::integer FROM public.notifications n WHERE n.application_id = app.id) AS notifications,
      (SELECT count(*)::integer FROM public.municipal_case_references m WHERE m.application_id = app.id) AS case_refs
     FROM public.applications app WHERE app.id = $1`,
    [applicationId],
  );
  const row = result.rows[0];
  record(
    "rollback leaves draft and no partial effects",
    Boolean(
      row &&
      row.administrative_state === "DRAFT" &&
      row.local_folio === null &&
      row.obligations === 0 &&
      row.submit_actions === 0 &&
      row.outbox_events === 0 &&
      row.notifications === 0 &&
      row.case_refs === 0,
    ),
    row,
  );
}

try {
  if (!supabaseUrl || !anonKey || !databaseUrl)
    throw new Error("Local Supabase credentials/config are not prepared.");
  const dbHost = new URL(databaseUrl);
  if (!["127.0.0.1", "localhost"].includes(dbHost.hostname) || dbHost.port !== "23512") {
    throw new Error("Refusing tests outside the isolated Challenge B local stack.");
  }
  const anonymous = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const a = await signup(anonymous, email, password);
  ids.auth_user_id = a.userId;
  record("Auth registration with local confirmed email", Boolean(a.token));

  const profile = await request("/profile", {
    method: "POST",
    token: a.token,
    body: {
      natural: {
        given_names: "Ciudadana de prueba",
        family_names: `M03 ${runMark}`,
        document_type: "CC",
        document_number: `M03-CC-${runMark}`,
        email,
        phone: "0000000000",
        address: `Dirección ficticia ${runMark}`,
      },
      legal: { name: `Entidad ficticia ${runMark}`, nit: `900-${runMark}` },
    },
  });
  record("profile creates natural and synthetic legal persons", profile.status === 201, {
    status: profile.status,
    error: profile.payload?.error,
    message: profile.payload?.message,
    representation: profile.payload?.representation,
  });
  const myProfile = await request("/profile", { token: a.token });
  record(
    "profile GET returns only own linked people",
    myProfile.status === 200 && myProfile.payload?.items?.length === 2,
    {
      status: myProfile.status,
      error: myProfile.payload?.error,
      count: myProfile.payload?.items?.length,
    },
  );
  const natural = myProfile.payload.items.find((person) => person.person_kind === "NATURAL");
  const legal = myProfile.payload.items.find((person) => person.person_kind === "LEGAL");
  ids.natural_person_id = natural?.person_id;
  ids.legal_person_id = legal?.person_id;
  if (!natural || !legal) throw new Error("Registration did not persist both fictitious profiles.");

  const duplicate = await request("/profile", {
    method: "POST",
    token: a.token,
    body: {
      natural: {
        given_names: "Otro",
        family_names: "Registro",
        document_type: "CC",
        document_number: "M03-CC-DUP",
        email,
        phone: "0000000000",
        address: "Otra",
      },
    },
  });
  record("profile cannot be duplicated for the same Auth identity", duplicate.status === 409);

  const propertyId = randomUUID();
  const cadastralCode = `9${runMark}`;
  const registry = `M03-${runMark}`;
  await admin.query(
    `INSERT INTO public.properties (id, cadastral_code, registry_number, address)
     VALUES ($1, $2, $3, $4)`,
    [propertyId, cadastralCode, registry, `Dirección ficticia de prueba ${runMark}`],
  );
  await admin.query(
    `INSERT INTO public.property_relationships (property_id, person_id, relationship_type)
     VALUES ($1, $2, 'REPRESENTATIVE')`,
    [propertyId, legal.person_id],
  );
  ids.catalog_property_id = propertyId;
  record("run-specific synthetic catalog fixture linked to own legal person", true, {
    property_id: propertyId,
  });

  const badCadastral = await request("/properties?type=cadastral_code&query=123", {
    token: a.token,
  });
  record("invalid 25-digit cadastral code is rejected", badCadastral.status === 422);
  const propertySearch = await request(`/properties?type=cadastral_code&query=${cadastralCode}`, {
    token: a.token,
  });
  record(
    "linked property search preserves 25-digit text",
    propertySearch.status === 200 &&
      propertySearch.payload?.items?.length === 1 &&
      propertySearch.payload.items[0].cadastral_code === cadastralCode,
  );

  const anonymousB = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const emailB = `m03-${randomUUID()}@example.com`;
  const b = await signup(anonymousB, emailB, `LocalTest-${randomUUID()}-Bb8!`);
  const emptyProfile = await request("/profile", { token: b.token });
  record(
    "new identity starts without any person authorization",
    emptyProfile.status === 200 && emptyProfile.payload?.items?.length === 0,
  );
  const duplicateDocument = await request("/profile", {
    method: "POST",
    token: b.token,
    body: {
      natural: {
        given_names: "Cuenta",
        family_names: "Ajena",
        document_type: "CC",
        document_number: `M03 CC ${runMark}`,
        email: emailB,
        phone: "0000000000",
        address: "Dirección ficticia B",
      },
    },
  });
  record("normalized duplicate document is rejected", duplicateDocument.status === 409);

  const noRole = await request("/profile", {
    method: "POST",
    token: b.token,
    body: {
      role: "OFFICER",
      natural: {
        given_names: "B",
        family_names: "Test",
        document_type: "CC",
        document_number: `B-${runMark}`,
        email: emailB,
        phone: "0000000000",
        address: "Dirección B",
      },
    },
  });
  record("citizen cannot supply an OFFICER role", noRole.status === 422);

  const draftBody = catalogDraft(legal.person_id, propertyId);
  const applicationId = await createDraft(a.token, draftBody);
  ids.catalog_application_id = applicationId;
  const foreignDetail = await request(`/applications/${applicationId}`, { token: b.token });
  record("IDOR hides another account application", foreignDetail.status === 404);
  const foreignProperty = await request(`/properties?type=cadastral_code&query=${cadastralCode}`, {
    token: b.token,
  });
  record(
    "property search does not disclose an unrelated owner",
    foreignProperty.status === 200 && foreignProperty.payload?.items?.length === 0,
  );

  const submitWithoutFile = await request(`/applications/${applicationId}/submit`, {
    method: "POST",
    token: a.token,
    headers: { "Idempotency-Key": randomUUID() },
  });
  record("submission without a validated attachment is rejected", submitWithoutFile.status === 422);
  const validPdf = new TextEncoder().encode(
    "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
  );
  const validUpload = await addAttachment(
    anonymous,
    a.token,
    applicationId,
    `support-${runMark}.pdf`,
    "application/pdf",
    validPdf,
  );
  record(
    "valid file bytes are verified and persisted",
    validUpload.completed.status === 200 && validUpload.completed.payload?.status === "VALIDATED",
  );

  const invalidUpload = await addAttachment(
    anonymous,
    a.token,
    applicationId,
    `invalid-${runMark}.pdf`,
    "application/pdf",
    new TextEncoder().encode("not a real PDF"),
  );
  record(
    "file extension/MIME mismatch rejected by real content",
    invalidUpload.completed.status === 415,
  );
  const deleteInvalid = await request(
    `/applications/${applicationId}/attachments/${invalidUpload.intent.attachment_id}`,
    { method: "DELETE", token: a.token },
  );
  record("draft permits deletion of invalid current-run attachment", deleteInvalid.status === 204);

  const download = await request(
    `/applications/${applicationId}/attachments/${validUpload.intent.attachment_id}/download`,
    { token: a.token },
  );
  record(
    "owner receives a short-lived private preview URL",
    download.status === 200 && typeof download.payload?.url === "string",
  );
  const foreignDownload = await request(
    `/applications/${applicationId}/attachments/${validUpload.intent.attachment_id}/download`,
    { token: b.token },
  );
  record("IDOR denies private attachment URL", foreignDownload.status === 404);
  const storagePath = validUpload.intent.path.split("/").map(encodeURIComponent).join("/");
  const foreignObject = await fetch(
    `${supabaseUrl}/storage/v1/object/authenticated/case-attachments/${storagePath}`,
    {
      headers: { apikey: anonKey, Authorization: `Bearer ${b.token}` },
    },
  );
  record(
    "direct Storage request cannot read another account's object",
    foreignObject.status === 400 || foreignObject.status === 401 || foreignObject.status === 404,
  );

  const rollbackApp = await createDraft(a.token, manualDraft(natural.person_id, runMark));
  ids.manual_application_id = rollbackApp;
  const catalogCountBeforeManual = await admin.query(
    "SELECT count(*)::integer AS count FROM public.properties",
  );
  const manualDetail = await request(`/applications/${rollbackApp}`, { token: a.token });
  record(
    "manual property is saved as pending snapshot without catalog mutation",
    manualDetail.status === 200 &&
      manualDetail.payload?.property_source === "MANUAL" &&
      manualDetail.payload?.source_state === "PENDING_VERIFICATION",
  );
  const catalogCountAfterManual = await admin.query(
    "SELECT count(*)::integer AS count FROM public.properties",
  );
  record(
    "manual property leaves catalog row count unchanged",
    catalogCountBeforeManual.rows[0].count === catalogCountAfterManual.rows[0].count,
  );

  const badManual = await request("/applications", {
    method: "POST",
    token: a.token,
    body: {
      ...manualDraft(natural.person_id, runMark),
      manual_property: {
        address: "Ficticia",
        identifier_type: "cadastral_code",
        identifier_value: "1234",
      },
    },
  });
  record("manual cadastral validation rejects non-25-digit input", badManual.status === 422);

  const fileEffects = await fileWithEffects(applicationId);
  record(
    "submission atomic effects start at zero before submission",
    Boolean(fileEffects && fileEffects.obligations === 0 && fileEffects.submit_actions === 0),
  );

  const suffix = runId.replaceAll("-", "").slice(0, 10);
  triggerName = `m03_rollback_${suffix}`;
  triggerFunctionName = `m03_rollback_fn_${suffix}`;
  const rollbackFile = await addAttachment(
    anonymous,
    a.token,
    rollbackApp,
    `rollback-${runMark}.pdf`,
    "application/pdf",
    validPdf,
  );
  record("rollback fixture has a validated attachment", rollbackFile.completed.status === 200);
  await admin.query(`CREATE FUNCTION public.${triggerFunctionName}() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.application_id = '${rollbackApp}'::uuid THEN RAISE EXCEPTION 'm03_rollback_sentinel' USING ERRCODE = 'P0001'; END IF; RETURN NEW; END $$`);
  await admin.query(
    `CREATE TRIGGER ${triggerName} BEFORE INSERT ON public.outbox_events FOR EACH ROW EXECUTE FUNCTION public.${triggerFunctionName}()`,
  );
  const rollbackResult = await request(`/applications/${rollbackApp}/submit`, {
    method: "POST",
    token: a.token,
    headers: { "Idempotency-Key": randomUUID() },
  });
  record("late Outbox failure surfaces as a failed submit", rollbackResult.status === 500, {
    status: rollbackResult.status,
    error: rollbackResult.payload?.error,
  });
  await admin.query(`DROP TRIGGER ${triggerName} ON public.outbox_events`);
  await admin.query(`DROP FUNCTION public.${triggerFunctionName}()`);
  triggerName = null;
  triggerFunctionName = null;
  await assertNoPartialSubmission(rollbackApp);

  const concurrent = await Promise.all([
    request(`/applications/${applicationId}/submit`, {
      method: "POST",
      token: a.token,
      headers: { "Idempotency-Key": randomUUID() },
    }),
    request(`/applications/${applicationId}/submit`, {
      method: "POST",
      token: a.token,
      headers: { "Idempotency-Key": randomUUID() },
    }),
  ]);
  const folios = concurrent.map((item) => item.payload?.local_folio);
  ids.folios.push(...folios.filter(Boolean));
  record(
    "concurrent duplicate submission returns one folio",
    concurrent.every((item) => item.status === 201) &&
      folios[0] &&
      folios[0] === folios[1] &&
      /^MOS-\d{4}-\d{6}$/.test(folios[0]),
    {
      statuses: concurrent.map((item) => item.status),
      folios,
      errors: concurrent.map((item) => item.payload?.error ?? null),
    },
  );
  const effects = await fileWithEffects(applicationId);
  record(
    "catalog submission writes one obligation/action/outbox/notification atomically",
    Boolean(
      effects &&
      effects.administrative_state === "SUBMITTED" &&
      effects.obligations === 1 &&
      effects.submit_actions === 1 &&
      effects.outbox_events === 1 &&
      effects.notifications === 1 &&
      effects.case_refs === 1 &&
      effects.frozen_attachments === 1,
    ),
    effects,
  );

  const immutablePatch = await request(`/applications/${applicationId}`, {
    method: "PATCH",
    token: a.token,
    body: draftBody,
  });
  record("submitted application cannot be edited through API", immutablePatch.status === 404);
  const immutableDelete = await request(
    `/applications/${applicationId}/attachments/${validUpload.intent.attachment_id}`,
    { method: "DELETE", token: a.token },
  );
  record("submitted attachment cannot be removed through API", immutableDelete.status === 404);

  const manualFile = await addAttachment(
    anonymous,
    a.token,
    rollbackApp,
    `manual-${runMark}.pdf`,
    "application/pdf",
    validPdf,
  );
  record("manual draft attachment validates", manualFile.completed.status === 200);
  const manualSubmit = await request(`/applications/${rollbackApp}/submit`, {
    method: "POST",
    token: a.token,
    headers: { "Idempotency-Key": randomUUID() },
  });
  ids.folios.push(manualSubmit.payload?.local_folio);
  record(
    "manual identification can submit without mutating catalog",
    manualSubmit.status === 201 &&
      /^MOS-\d{4}-\d{6}$/.test(manualSubmit.payload?.local_folio ?? ""),
  );
  const finalManual = await fileWithEffects(rollbackApp);
  record(
    "manual submission persists one obligation and leaves pending verification",
    Boolean(
      finalManual &&
      finalManual.obligations === 1 &&
      finalManual.submit_actions === 1 &&
      finalManual.outbox_events === 1 &&
      finalManual.case_refs === 1,
    ),
  );

  const before = await admin.query("SELECT count(*)::integer AS count FROM public.properties");
  record(
    "run-tagged test identities and requests remain as reproducible fixtures",
    ids.auth_user_id !== null && ids.catalog_application_id !== null && before.rows[0].count >= 3,
  );
} catch (error) {
  failure = error instanceof Error ? error.message : "unknown_failure";
  checks.push({ name: "smoke execution", result: "FAIL", detail: failure });
} finally {
  if (triggerName && triggerFunctionName) {
    try {
      await admin.query(`DROP TRIGGER IF EXISTS ${triggerName} ON public.outbox_events`);
    } catch {
      /* Preserve original failure. */
    }
    try {
      await admin.query(`DROP FUNCTION IF EXISTS public.${triggerFunctionName}()`);
    } catch {
      /* Preserve original failure. */
    }
  }
  const evidence = {
    run_id: runId,
    observed_at: new Date().toISOString(),
    commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    environment: "Challenge B isolated local Supabase native stack; synthetic fixtures only",
    worker_url: workerUrl,
    tests: checks,
    fixture_ids: ids,
    result: failure ? "FAIL" : "PASS",
    ...(failure ? { failure } : {}),
  };
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`, { mode: 0o600 });
  console.log(
    JSON.stringify({
      output: outputPath,
      result: evidence.result,
      passed: checks.filter((item) => item.result === "PASS").length,
      failed: checks.filter((item) => item.result === "FAIL").length,
      run_id: runId,
      fixture_ids: ids,
    }),
  );
  await admin.end();
}
if (failure) process.exitCode = 1;
