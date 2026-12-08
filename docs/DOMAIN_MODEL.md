# Modelo entidad-relación propuesto — MISSION_01

**Clasificación:** propuesta de arquitectura derivada de requisitos aprobados; no es SQL ni esquema implementado. PostgreSQL/Supabase están propuestos, no desplegados. Identificadores técnicos son UUID salvo claves externas textuales.

```mermaid
erDiagram
  AUTH_IDENTITY ||--o{ ACCOUNT_PERSON_AUTHORIZATION : receives
  PERSON ||--o{ ACCOUNT_PERSON_AUTHORIZATION : authorized_for
  PERSON ||--o{ PERSON_DOCUMENT : has
  PERSON ||--o{ REPRESENTATION : representative
  PERSON ||--o{ REPRESENTATION : represented_entity
  PERSON ||--o{ PROPERTY_RELATIONSHIP : relates_to
  PROPERTY ||--o{ PROPERTY_RELATIONSHIP : has_persons
  PERSON ||--o{ APPLICATION : applicant
  AUTH_IDENTITY ||--o{ APPLICATION : submits
  APPLICATION ||--|| PROPERTY_SNAPSHOT : freezes
  APPLICATION ||--|| APPLICANT_RELATION_DECLARATION : declares
  APPLICATION ||--o{ ATTACHMENT : stores
  APPLICATION ||--o{ PROPERTY_REVIEW : reviewed_for
  AUTH_IDENTITY ||--o{ ADMINISTRATIVE_ACTION : acts
  APPLICATION ||--o{ ADMINISTRATIVE_ACTION : records
  APPLICATION ||--|| PAYMENT_OBLIGATION : owes
  PAYMENT_OBLIGATION o|--o{ PAYMENT_TRANSACTION : receives
  PAYMENT_TRANSACTION ||--o{ PROVIDER_EVENT : evidenced_by
  PROVIDER_EVENT ||--o{ WEBHOOK_DELIVERY : delivered_as
  PAYMENT_OBLIGATION o|--o{ FINANCIAL_DISCREPANCY : has
  PAYMENT_OBLIGATION ||--o{ TREASURY_RECONCILIATION : reconciles
  APPLICATION ||--o| MUNICIPAL_CASE_REFERENCE : syncs
  APPLICATION ||--o{ OUTBOX_EVENT : emits
  OUTBOX_EVENT ||--o{ INTEGRATION_DELIVERY : attempts
  APPLICATION ||--o{ NOTIFICATION : notifies

  AUTH_IDENTITY { uuid id PK; string auth_subject UK }
  PERSON { uuid id PK; string kind; string display_name }
  PERSON_DOCUMENT { uuid id PK; uuid person_id FK; string normalized_type; string normalized_number; string unique_pair }
  ACCOUNT_PERSON_AUTHORIZATION { uuid id PK; uuid auth_identity_id FK; uuid person_id FK; string basis; string status }
  REPRESENTATION { uuid id PK; uuid natural_person_id FK; uuid legal_person_id FK; string status; string evidence_ref }
  PROPERTY { uuid id PK; string cadastral_code; string registry_number; string address }
  PROPERTY_RELATIONSHIP { uuid id PK; uuid property_id FK; uuid person_id FK; string relationship_type }
  APPLICATION { uuid id PK; uuid applicant_person_id FK; uuid submitted_by_identity_id FK; string local_folio UK; string administrative_state; string obligation_state; string reconciliation_state; timestamptz created_at; timestamptz updated_at; timestamptz submitted_at; timestamptz review_started_at; timestamptz reviewed_at; timestamptz resolved_at }
  PROPERTY_SNAPSHOT { uuid application_id PK_FK; string source; string address; string identifiers_json; string cadastral_state_at_filing }
  APPLICANT_RELATION_DECLARATION { uuid application_id PK_FK; string declared_relation; string other_detail; string statement_version }
  ATTACHMENT { uuid id PK; uuid application_id FK; string storage_key UK; string content_hash; int size_bytes; string detected_media_type; string state }
  PROPERTY_REVIEW { uuid id PK; uuid application_id FK; uuid officer_identity_id FK; boolean identity_checked; boolean relation_checked; boolean evidence_checked; boolean manual_property_verified; string conclusion; timestamptz reviewed_at }
  ADMINISTRATIVE_ACTION { uuid id PK; uuid application_id FK; uuid actor_identity_id FK; string action; string from_state; string to_state; string reason; timestamptz occurred_at }
  PAYMENT_OBLIGATION { uuid id PK; uuid application_id FK_UK; int amount_cop; string currency; string satisfaction_state }
  PAYMENT_TRANSACTION { uuid id PK; uuid obligation_id FK_nullable; string provider; string external_transaction_id; int amount_cop; string currency; string provider_status; string classification; boolean applied_to_obligation; string unique_external_key }
  PROVIDER_EVENT { uuid id PK; uuid payment_transaction_id FK; string provider; string external_event_id; string payload_digest; string event_status; string unique_event_key }
  WEBHOOK_DELIVERY { uuid id PK; uuid provider_event_id FK; timestamptz received_at; boolean signature_valid; string delivery_digest; string outcome }
  FINANCIAL_DISCREPANCY { uuid id PK; uuid obligation_id FK_nullable; uuid payment_transaction_id FK; string kind; string state; string resolution_ref }
  TREASURY_RECONCILIATION { uuid id PK; uuid obligation_id FK; string state; string external_reference; timestamptz reconciled_at }
  MUNICIPAL_CASE_REFERENCE { uuid application_id PK_FK; string external_case_id; string sync_state; timestamptz last_synced_at }
  OUTBOX_EVENT { uuid id PK; uuid application_id FK; string event_type; string dedupe_key UK; string state; int attempt_count; timestamptz next_attempt_at }
  INTEGRATION_DELIVERY { uuid id PK; uuid outbox_event_id FK; string adapter; string result; string error_code; timestamptz attempted_at }
  NOTIFICATION { uuid id PK; uuid application_id FK; uuid recipient_identity_id FK; string type; string state; timestamptz created_at }
```

## Restricciones conceptuales

- **Identidad:** `AUTH_IDENTITY` representa un sujeto de Supabase Auth, no contiene roles de dominio ni es la persona. `ACCOUNT_PERSON_AUTHORIZATION` materializa acceso otorgado; la relación explícita se vincula con `REPRESENTATION`. `PERSON_DOCUMENT` usa unicidad `(normalized_type, normalized_number)`.
- **Persona:** `PERSON.kind` distingue natural/jurídica. Una persona natural puede tener varias relaciones `REPRESENTATION`; la entidad puede tener varios representantes. NIT conocido no genera autorización. Los vínculos sintéticos de demo no son comprobación jurídica.
- **Predio:** `PROPERTY_RELATIONSHIP` es muchos-a-muchos. Las búsquedas aplican ámbito antes de devolver datos. Para identificaciones manuales la solicitud conserva `PROPERTY_SNAPSHOT`; no inserta en `PROPERTY`.
- **Relación declarada:** `APPLICANT_RELATION_DECLARATION` registra propietario/copropietario/representante/otra y detalle; anexos constituyen evidencia, no verificación oficial. `PROPERTY_REVIEW` guarda actor y checklist que habilita aprobación. La verificación manual no muta el catálogo.
- **Solicitud:** `APPLICATION` conserva snapshot y estados separados. El folio local propuesto es único; se asigna con contador/sequence transaccional y año Bogota, nunca `MAX(id)+1`.
- **Finanzas:** guardar montos demo como entero en pesos `amount_cop` (COP 50.000 = 50000) y moneda `COP`, sin punto flotante. Separar satisfacción de obligación y conciliación. Transacciones/eventos/deliveries se conservan separados para distinguir replay, nuevo evento del mismo tx y segundo tx real. Tx autenticado sin obligación resoluble puede quedar sin `obligation_id` en cuarentena financiera. Un parcial/sobrepago no satisface obligación. Nunca se borra el evento financiero autenticado.
- **Auditoría:** `ADMINISTRATIVE_ACTION` es append-only para el actor y momento. `PROPERTY_REVIEW` marca explícitamente los tres chequeos obligatorios y, si aplica, verificación manual.
- **Integración:** referencias/estado externo y `OUTBOX_EVENT` no forman parte de la máquina administrativa. Dedupe key estable y reintentos registrados.

Las claves concretas, migraciones, índices, políticas RLS y tamaños de campos se especificarán y probarán en una misión posterior, con la autorización requerida.
