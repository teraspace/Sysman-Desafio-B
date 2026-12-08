export type PaymentIntent = {
  payment_reference: string;
  amount_cop: number;
  currency: string;
};

export type PaymentConfirmation = {
  event_id: string;
  transaction_id: string;
  reference: string;
  amount_cop: number;
  currency: string;
  status: "SUCCEEDED";
  occurred_at: string;
};

export interface PaymentGatewayPort {
  createPaymentConfirmation(intent: PaymentIntent): Promise<PaymentConfirmation>;
}

/** Local fake only. It accepts server-read values and never handles card or bank data. */
export class SandboxPaymentGateway implements PaymentGatewayPort {
  async createPaymentConfirmation(intent: PaymentIntent): Promise<PaymentConfirmation> {
    return {
      event_id: `sandbox-event-${crypto.randomUUID()}`,
      transaction_id: `sandbox-transaction-${crypto.randomUUID()}`,
      reference: intent.payment_reference,
      amount_cop: intent.amount_cop,
      currency: intent.currency,
      status: "SUCCEEDED",
      occurred_at: new Date().toISOString(),
    };
  }
}
