-- UAT-only synthetic profile seed. Create these Auth users in the Supabase
-- dashboard with auto-confirm enabled before running this file.
-- No local fixtures or storage blobs are copied by this seed.
DO $$
DECLARE
  citizen_subject uuid;
  second_subject uuid;
  officer_subject uuid;
  citizen_identity uuid := '10000000-0000-4000-8000-000000000001';
  second_identity uuid := '10000000-0000-4000-8000-000000000002';
  officer_identity uuid := '10000000-0000-4000-8000-000000000003';
  citizen_person uuid := '20000000-0000-4000-8000-000000000001';
  second_person uuid := '20000000-0000-4000-8000-000000000002';
  officer_person uuid := '20000000-0000-4000-8000-000000000003';
  demo_property uuid := '30000000-0000-4000-8000-000000000001';
BEGIN
  SELECT id INTO STRICT citizen_subject FROM auth.users
    WHERE lower(email) = 'sysman.ciudadano@example.com';
  SELECT id INTO STRICT second_subject FROM auth.users
    WHERE lower(email) = 'sysman.segundo@example.com';
  SELECT id INTO STRICT officer_subject FROM auth.users
    WHERE lower(email) = 'sysman.funcionario@example.com';

  INSERT INTO public.auth_identities (id, auth_subject, identity_kind, status)
  VALUES
    (citizen_identity, citizen_subject, 'HUMAN', 'ACTIVE'),
    (second_identity, second_subject, 'HUMAN', 'ACTIVE'),
    (officer_identity, officer_subject, 'HUMAN', 'ACTIVE')
  ON CONFLICT (id) DO UPDATE SET
    auth_subject = EXCLUDED.auth_subject,
    identity_kind = EXCLUDED.identity_kind,
    status = 'ACTIVE';

  INSERT INTO public.persons (id, person_kind, display_name, created_by_auth_subject)
  VALUES
    (citizen_person, 'NATURAL', 'Ciudadano UAT sintético', citizen_subject),
    (second_person, 'NATURAL', 'Segundo ciudadano UAT sintético', second_subject),
    (officer_person, 'NATURAL', 'Funcionario municipal UAT sintético', officer_subject)
  ON CONFLICT (id) DO UPDATE SET
    display_name = EXCLUDED.display_name,
    created_by_auth_subject = EXCLUDED.created_by_auth_subject;

  INSERT INTO public.person_documents (person_id, document_type, normalized_number)
  VALUES
    (citizen_person, 'CC', 'DEMO-DOC-0001'),
    (second_person, 'CC', 'DEMO-DOC-0002'),
    (officer_person, 'OTHER', 'UAT-OFFICER-0001')
  ON CONFLICT (document_type, normalized_number) DO UPDATE SET
    person_id = EXCLUDED.person_id;

  INSERT INTO public.account_person_authorizations (auth_identity_id, person_id, basis, status)
  VALUES
    (citizen_identity, citizen_person, 'SELF', 'ACTIVE'),
    (second_identity, second_person, 'SELF', 'ACTIVE'),
    (officer_identity, officer_person, 'OFFICER_ASSIGNMENT', 'ACTIVE')
  ON CONFLICT (auth_identity_id, person_id) DO UPDATE SET
    basis = EXCLUDED.basis,
    status = 'ACTIVE';

  INSERT INTO public.officer_scope_assignments (auth_identity_id, municipal_scope_code, status)
  VALUES (officer_identity, 'MOSQUERA', 'ACTIVE')
  ON CONFLICT (auth_identity_id, municipal_scope_code) DO UPDATE SET status = 'ACTIVE';

  INSERT INTO public.properties (id, cadastral_code, registry_number, address)
  VALUES (demo_property, '0000000000000000000000001', 'DEMO-MAT-0001', 'Dirección ficticia 1, Mosquera')
  ON CONFLICT (id) DO UPDATE SET
    cadastral_code = EXCLUDED.cadastral_code,
    registry_number = EXCLUDED.registry_number,
    address = EXCLUDED.address;

  INSERT INTO public.property_relationships (property_id, person_id, relationship_type)
  VALUES (demo_property, citizen_person, 'OWNER')
  ON CONFLICT (property_id, person_id, relationship_type) DO NOTHING;
END;
$$;
