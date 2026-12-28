export const queue = []; // 依序放入每個表單要回傳的 selection 或 formValues
class Form {
  constructor() { return new Proxy(this, { get: (t, k, self) => k === "then" ? undefined : k === "show"
    ? async () => { const a = queue.shift(); return a === undefined ? { canceled: true } : { canceled: false, selection: a, formValues: a }; } : () => self }); }
}
export { Form as ActionFormData, Form as MessageFormData, Form as ModalFormData };
