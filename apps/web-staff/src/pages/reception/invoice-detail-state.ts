/**
 * State machine cho màn POS `InvoiceDetail` (thay 12 `useState` rời rạc).
 * Đồng bộ tư duy reducer với `booking-machine.ts` bên `web-customer`.
 */
export interface InvoiceDetailState {
  productId: number | null;
  qty: number;
  method: 'CASH' | 'TRANSFER';
  amount: string;
  reference: string;
  seen: boolean;
  cancelOpen: boolean;
  adjKind: 'DISCOUNT' | 'SURCHARGE';
  adjDesc: string;
  adjAmount: string;
  packageId: number | null;
  voucherCode: string;
  redeemPoints: string;
}

export const INITIAL_INVOICE_DETAIL_STATE: InvoiceDetailState = {
  productId: null,
  qty: 1,
  method: 'CASH',
  amount: '',
  reference: '',
  seen: false,
  cancelOpen: false,
  adjKind: 'DISCOUNT',
  adjDesc: '',
  adjAmount: '',
  packageId: null,
  voucherCode: '',
  redeemPoints: '',
};

export type InvoiceDetailAction =
  | { type: 'SET'; patch: Partial<InvoiceDetailState> }
  | { type: 'RESET_PRODUCT' }
  | { type: 'RESET_PAYMENT' }
  | { type: 'RESET_ADJUSTMENT' }
  | { type: 'RESET_PACKAGE' }
  | { type: 'RESET_VOUCHER' }
  | { type: 'RESET_REDEEM' };

export function invoiceDetailReducer(
  state: InvoiceDetailState,
  action: InvoiceDetailAction,
): InvoiceDetailState {
  switch (action.type) {
    case 'SET':
      return { ...state, ...action.patch };
    case 'RESET_PRODUCT':
      return { ...state, productId: null, qty: 1 };
    case 'RESET_PAYMENT':
      return { ...state, reference: '', seen: false };
    case 'RESET_ADJUSTMENT':
      return { ...state, adjDesc: '', adjAmount: '' };
    case 'RESET_PACKAGE':
      return { ...state, packageId: null };
    case 'RESET_VOUCHER':
      return { ...state, voucherCode: '' };
    case 'RESET_REDEEM':
      return { ...state, redeemPoints: '' };
  }
}
