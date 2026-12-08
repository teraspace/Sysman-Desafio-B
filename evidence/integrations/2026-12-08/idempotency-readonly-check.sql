BEGIN READ ONLY;

SELECT app.local_folio,
  (SELECT count(*)::int
   FROM public.webhook_deliveries delivery
   JOIN public.provider_events provider_event ON provider_event.id = delivery.provider_event_id
   JOIN public.payment_transactions transaction ON transaction.id = provider_event.payment_transaction_id
   WHERE transaction.obligation_id = obligation.id) AS webhook_deliveries,
  (SELECT count(*)::int
   FROM public.provider_events provider_event
   JOIN public.payment_transactions transaction ON transaction.id = provider_event.payment_transaction_id
   WHERE transaction.obligation_id = obligation.id) AS provider_events,
  (SELECT count(*)::int FROM public.payment_transactions transaction
   WHERE transaction.obligation_id = obligation.id) AS transactions,
  (SELECT count(*)::int FROM public.payment_transactions transaction
   WHERE transaction.obligation_id = obligation.id AND transaction.applied_to_obligation) AS applied_transactions,
  (SELECT coalesce(sum(transaction.amount_cop), 0)::int FROM public.payment_transactions transaction
   WHERE transaction.obligation_id = obligation.id AND transaction.applied_to_obligation) AS applied_amount_cop,
  (SELECT count(*)::int FROM public.notifications notification
   WHERE notification.application_id = app.id AND notification.notification_type = 'PAYMENT_CONFIRMED') AS payment_notifications,
  (SELECT count(*)::int FROM public.outbox_events event
   WHERE event.application_id = app.id AND event.event_type = 'PAYMENT_APPLIED') AS financial_outbox_events,
  (SELECT count(*)::int FROM integration_sim.treasury_receipts receipt
   WHERE receipt.obligation_id = obligation.id) AS treasury_receipts
FROM public.payment_obligations obligation
JOIN public.applications app ON app.id = obligation.application_id
WHERE (SELECT count(*)
       FROM public.webhook_deliveries delivery
       JOIN public.provider_events provider_event ON provider_event.id = delivery.provider_event_id
       JOIN public.payment_transactions transaction ON transaction.id = provider_event.payment_transaction_id
       WHERE transaction.obligation_id = obligation.id) = 10
ORDER BY app.created_at DESC
LIMIT 5;

ROLLBACK;
